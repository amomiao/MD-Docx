using System.Buffers.Binary;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MDSet.Core.Helpers;
using MDSet.Core.Models;

namespace MDSet.Core.Controllers;

/*
 * 零依赖认证加密归档封装格式（*.mdset.zip）:
 * 1. 未设置口令时：直接输出标准 ZIP（媒体 NoCompression，文本 Fastest，自动排除 workspace.local.json / .git）。
 * 2. 设置口令时：对内存 ZIP 字节流施加外层认证加密套壳（MDSE v1）：
 *    [0..4)   Magic: "MDSE" (ASCII)
 *    [4]      Version: 0x01
 *    [5..9)   Iterations: Int32 Little-Endian (PBKDF2-HMAC-SHA256 迭代次数，默认 310000)
 *    [9..25)  Salt: 16 bytes 随机盐
 *    [25..37) Nonce: 12 bytes AES-GCM 随机初始向量
 *    [37..53) Tag: 16 bytes AES-GCM 认证标签
 *    [53..)   Ciphertext: AES-256-GCM 密文（以 Header[0..37) 作为 AAD 绑定，防止头部篡改）
 */

/// <summary> 归档分发包控制器：负责 *.mdset.zip 导出、AES-256-GCM 加解密、Zip Slip 防护与只读临时预览 </summary>
public static class ArchiveController {
    private static readonly byte[] MagicHeader = Encoding.ASCII.GetBytes("MDSE");
    private const byte FormatVersion = 1;
    private const int DefaultPbkdf2Iterations = 310_000;
    private const int SaltSize = 16;
    private const int NonceSize = 12;
    private const int TagSize = 16;
    private const int KeySize = 32;
    private const int HeaderSize = 4 + 1 + 4 + SaltSize + NonceSize + TagSize;

    private static readonly HashSet<string> MediaNoCompressionExtSet = new(StringComparer.OrdinalIgnoreCase) {
        ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".ico",
        ".mp4", ".webm", ".mp3", ".ogg", ".wav", ".pdf", ".zip", ".gz", ".7z", ".woff2"
    };

    /// <summary> 判定目标归档文件是否采用 MDSE 加密套壳 </summary>
    public static bool IsEncryptedArchive(string archivePath) {
        if (!File.Exists(archivePath)) {
            return false;
        }

        using FileStream fs = File.OpenRead(archivePath);
        if (fs.Length < HeaderSize) {
            return false;
        }

        Span<byte> magic = stackalloc byte[4];
        int read = fs.Read(magic);
        return read == 4 && magic.SequenceEqual(MagicHeader);
    }

    /// <summary> 导出本地工作区为 *.mdset.zip（可选剔除孤儿图片、可选 PBKDF2-SHA256 + AES-256-GCM 加密） </summary>
    public static ExportArchiveResult ExportArchive(string rootDir, string mdsetPath, ExportArchiveOptions options) {
        if (string.IsNullOrWhiteSpace(options.TargetZipPath)) {
            throw new ArgumentException("导出目标路径不能为空。", nameof(options));
        }

        string fullRoot = Path.GetFullPath(rootDir);
        WorkspaceOpenResult opened = WorkspaceController.OpenProject(mdsetPath, isReadOnlyPreview: false);

        HashSet<string> orphanSet = new(StringComparer.OrdinalIgnoreCase);
        if (options.ExcludeOrphanAssets) {
            WorkspaceHealthReport health = HealthScannerHelper.Scan(fullRoot, opened.Manifest);
            for (int i = 0; i < health.OrphanAssets.Count; i++) {
                orphanSet.Add(health.OrphanAssets[i]);
            }
        }

        int entryCount = 0;
        int excludedOrphans = 0;

        using MemoryStream zipMem = new();
        using (ZipArchive archive = new(zipMem, ZipArchiveMode.Create, leaveOpen: true)) {
            string[] allFiles = Directory.GetFiles(fullRoot, "*", SearchOption.AllDirectories);
            Array.Sort(allFiles, StringComparer.OrdinalIgnoreCase);

            for (int i = 0; i < allFiles.Length; i++) {
                string fileFull = allFiles[i];
                string rel = PathGuardHelper.ToRelativeSlashPath(fullRoot, fileFull);

                if (ShouldExcludeFromArchive(rel)) {
                    continue;
                }

                if (orphanSet.Contains(rel)) {
                    excludedOrphans++;
                    continue;
                }

                CompressionLevel level = ResolveCompressionLevel(rel);
                ZipArchiveEntry entry = archive.CreateEntry(rel, level);
                using Stream entryStream = entry.Open();
                using FileStream sourceStream = File.OpenRead(fileFull);
                sourceStream.CopyTo(entryStream);
                entryCount++;
            }
        }

        byte[] zipBytes = zipMem.ToArray();
        bool isEncrypted = !string.IsNullOrEmpty(options.Password);
        byte[] finalPayload = isEncrypted ? EncryptPayload(zipBytes, options.Password!) : zipBytes;

        string targetFull = Path.GetFullPath(options.TargetZipPath);
        string? targetDir = Path.GetDirectoryName(targetFull);
        if (!string.IsNullOrEmpty(targetDir)) {
            Directory.CreateDirectory(targetDir);
        }

        string tempOut = targetFull + "." + Guid.NewGuid().ToString("N").Substring(0, 8) + ".tmp";
        try {
            File.WriteAllBytes(tempOut, finalPayload);
            File.Move(tempOut, targetFull, overwrite: true);
        }
        finally {
            if (File.Exists(tempOut)) {
                File.Delete(tempOut);
            }
        }

        return new ExportArchiveResult {
            OutputPath = targetFull,
            TotalBytes = finalPayload.LongLength,
            EntryCount = entryCount,
            ExcludedOrphanCount = excludedOrphans,
            IsEncrypted = isEncrypted
        };
    }

    /// <summary> 解密并安全恢复 *.mdset.zip 至目标目录（执行严格 Zip Slip 校验） </summary>
    public static RestoreArchiveResult RestoreArchive(
        string archivePath,
        string targetParentDir,
        string? password = null,
        bool createSubDirectory = true) {
        if (string.IsNullOrWhiteSpace(archivePath) || !File.Exists(archivePath)) {
            throw new FileNotFoundException("找不到指定的归档文件。", archivePath);
        }

        byte[] rawBytes = File.ReadAllBytes(archivePath);
        byte[] zipBytes = IsEncryptedBuffer(rawBytes)
            ? DecryptPayload(rawBytes, password)
            : rawBytes;

        string parentFull = Path.GetFullPath(targetParentDir);
        string restoreRoot = parentFull;
        if (createSubDirectory) {
            string folderBase = DeriveArchiveFolderName(archivePath);
            restoreRoot = Path.Combine(parentFull, folderBase);
            int seq = 1;
            while (Directory.Exists(restoreRoot) && Directory.EnumerateFileSystemEntries(restoreRoot).Any()) {
                restoreRoot = Path.Combine(parentFull, $"{folderBase}_{seq}");
                seq++;
            }
        }

        bool createdRestoreRoot = !Directory.Exists(restoreRoot);
        Directory.CreateDirectory(restoreRoot);

        int extractedCount = 0;
        try {
            using MemoryStream zipStream = new(zipBytes, writable: false);
            using ZipArchive archive = new(zipStream, ZipArchiveMode.Read);

            // 第一遍先对所有条目执行 Zip Slip 预检，确保发现恶意条目时零文件落盘
            for (int i = 0; i < archive.Entries.Count; i++) {
                string rawEntryName = archive.Entries[i].FullName;
                if (string.IsNullOrEmpty(rawEntryName) || rawEntryName.EndsWith('/') || rawEntryName.EndsWith('\\')) {
                    continue;
                }

                _ = PathGuardHelper.ResolveSafePath(restoreRoot, rawEntryName);
            }

            // 第二遍安全落盘
            for (int i = 0; i < archive.Entries.Count; i++) {
                ZipArchiveEntry entry = archive.Entries[i];
                if (string.IsNullOrEmpty(entry.FullName) || entry.FullName.EndsWith('/') || entry.FullName.EndsWith('\\')) {
                    continue;
                }

                string destFull = PathGuardHelper.ResolveSafePath(restoreRoot, entry.FullName);
                string? destDir = Path.GetDirectoryName(destFull);
                if (!string.IsNullOrEmpty(destDir)) {
                    Directory.CreateDirectory(destDir);
                }

                using Stream inStream = entry.Open();
                using FileStream outStream = File.Create(destFull);
                inStream.CopyTo(outStream);
                extractedCount++;
            }

            string[] mdsets = Directory.GetFiles(restoreRoot, "*.mdset", SearchOption.TopDirectoryOnly);
            if (mdsets.Length == 0) {
                throw new InvalidDataException("归档包根目录缺少 *.mdset 项目清单文件。");
            }

            return new RestoreArchiveResult {
                MdsetPath = mdsets[0],
                RestoredRootDir = restoreRoot,
                ExtractedFiles = extractedCount
            };
        }
        catch {
            if (createdRestoreRoot && Directory.Exists(restoreRoot)) {
                try {
                    Directory.Delete(restoreRoot, recursive: true);
                }
                catch {
                    // 忽略清理异常，保留原始失败堆栈
                }
            }

            throw;
        }
    }

    /// <summary> 解压至独立预览缓存目录以支持只读预览打开 </summary>
    public static WorkspaceOpenResult OpenArchiveAsReadOnlyPreview(string archivePath, string? password = null, string? previewBaseDir = null) {
        string baseDir = string.IsNullOrWhiteSpace(previewBaseDir)
            ? Path.Combine(Path.GetTempPath(), "MDSetStudio_Preview")
            : Path.GetFullPath(previewBaseDir);
        string tempParent = Path.Combine(baseDir, Guid.NewGuid().ToString("N").Substring(0, 12));
        RestoreArchiveResult restored = RestoreArchive(archivePath, tempParent, password, createSubDirectory: false);
        return WorkspaceController.OpenProject(restored.MdsetPath, isReadOnlyPreview: true, previewSourceArchive: Path.GetFullPath(archivePath));
    }

    /// <summary> 安全清理只读预览临时目录（校验仅允许删除预览缓存基目录的子目录） </summary>
    public static void CleanupTempPreviewDir(string previewRootDir, string? previewBaseDir = null) {
        if (string.IsNullOrWhiteSpace(previewRootDir)) {
            return;
        }

        string allowedBaseRaw = string.IsNullOrWhiteSpace(previewBaseDir)
            ? Path.GetFullPath(Path.Combine(Path.GetTempPath(), "MDSetStudio_Preview"))
            : Path.GetFullPath(previewBaseDir);
        string allowedBaseNoSep = allowedBaseRaw.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        string allowedBaseWithSep = allowedBaseNoSep + Path.DirectorySeparatorChar;
        string fullTarget = Path.GetFullPath(previewRootDir).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);

        // 严禁删除预览基目录自身或同前缀兄弟目录（如 PreviewBase_Other）
        if (fullTarget.Equals(allowedBaseNoSep, StringComparison.OrdinalIgnoreCase)
            || !fullTarget.StartsWith(allowedBaseWithSep, StringComparison.OrdinalIgnoreCase)) {
            return;
        }

        if (Directory.Exists(fullTarget)) {
            Directory.Delete(fullTarget, recursive: true);
        }
    }

    private static byte[] EncryptPayload(byte[] plainZipBytes, string password) {
        byte[] salt = RandomNumberGenerator.GetBytes(SaltSize);
        byte[] nonce = RandomNumberGenerator.GetBytes(NonceSize);
        byte[] key = Rfc2898DeriveBytes.Pbkdf2(
            Encoding.UTF8.GetBytes(password),
            salt,
            DefaultPbkdf2Iterations,
            HashAlgorithmName.SHA256,
            KeySize);

        byte[] output = new byte[HeaderSize + plainZipBytes.Length];
        try {
            MagicHeader.CopyTo(output, 0);
            output[4] = FormatVersion;
            BinaryPrimitives.WriteInt32LittleEndian(output.AsSpan(5, 4), DefaultPbkdf2Iterations);
            salt.CopyTo(output, 9);
            nonce.CopyTo(output, 25);

            ReadOnlySpan<byte> aad = output.AsSpan(0, 37);
            Span<byte> tagSpan = output.AsSpan(37, TagSize);
            Span<byte> cipherSpan = output.AsSpan(HeaderSize, plainZipBytes.Length);

            using AesGcm aesGcm = new(key, TagSize);
            aesGcm.Encrypt(nonce, plainZipBytes, cipherSpan, tagSpan, aad);
            return output;
        }
        finally {
            CryptographicOperations.ZeroMemory(key);
        }
    }

    private static byte[] DecryptPayload(byte[] encryptedBytes, string? password) {
        if (string.IsNullOrEmpty(password)) {
            throw new ArchivePasswordRequiredException("该归档包已加密，请输入解密口令。");
        }

        if (encryptedBytes.Length < HeaderSize) {
            throw new ArchiveAuthenticationException("加密归档头长度损坏。");
        }

        byte version = encryptedBytes[4];
        if (version != FormatVersion) {
            throw new ArchiveAuthenticationException($"不支持的加密归档版本: {version}");
        }

        int iterations = BinaryPrimitives.ReadInt32LittleEndian(encryptedBytes.AsSpan(5, 4));
        if (iterations < 10_000 || iterations > 5_000_000) {
            throw new ArchiveAuthenticationException("加密归档迭代参数异常。");
        }

        ReadOnlySpan<byte> salt = encryptedBytes.AsSpan(9, SaltSize);
        ReadOnlySpan<byte> nonce = encryptedBytes.AsSpan(25, NonceSize);
        ReadOnlySpan<byte> tag = encryptedBytes.AsSpan(37, TagSize);
        ReadOnlySpan<byte> aad = encryptedBytes.AsSpan(0, 37);
        ReadOnlySpan<byte> cipher = encryptedBytes.AsSpan(HeaderSize);

        byte[] key = Rfc2898DeriveBytes.Pbkdf2(
            Encoding.UTF8.GetBytes(password),
            salt,
            iterations,
            HashAlgorithmName.SHA256,
            KeySize);

        byte[] plain = new byte[cipher.Length];
        try {
            using AesGcm aesGcm = new(key, TagSize);
            aesGcm.Decrypt(nonce, cipher, tag, plain, aad);
            return plain;
        }
        catch (AuthenticationTagMismatchException ex) {
            throw new ArchiveAuthenticationException("口令错误或归档内容已被篡改，AES-256-GCM 认证失败。", ex);
        }
        catch (CryptographicException ex) {
            throw new ArchiveAuthenticationException("归档解密失败，请核对口令。", ex);
        }
        finally {
            CryptographicOperations.ZeroMemory(key);
        }
    }

    private static bool IsEncryptedBuffer(byte[] bytes) {
        return bytes.Length >= HeaderSize && bytes.AsSpan(0, 4).SequenceEqual(MagicHeader);
    }

    private static bool ShouldExcludeFromArchive(string relSlashPath) {
        if (relSlashPath.Equals("meta/workspace.local.json", StringComparison.OrdinalIgnoreCase)) {
            return true;
        }

        if (relSlashPath.StartsWith(".git/", StringComparison.OrdinalIgnoreCase)
            || relSlashPath.StartsWith(".vibe/", StringComparison.OrdinalIgnoreCase)
            || relSlashPath.EndsWith(".tmp", StringComparison.OrdinalIgnoreCase)) {
            return true;
        }

        return false;
    }

    private static CompressionLevel ResolveCompressionLevel(string relSlashPath) {
        string ext = Path.GetExtension(relSlashPath);
        if (MediaNoCompressionExtSet.Contains(ext)) {
            return CompressionLevel.NoCompression;
        }

        return CompressionLevel.Fastest;
    }

    private static string DeriveArchiveFolderName(string archivePath) {
        string fileName = Path.GetFileName(archivePath);
        if (fileName.EndsWith(".mdset.zip", StringComparison.OrdinalIgnoreCase)) {
            fileName = fileName.Substring(0, fileName.Length - ".mdset.zip".Length);
        }
        else {
            fileName = Path.GetFileNameWithoutExtension(fileName);
        }

        return PathGuardHelper.BuildSafeSlug(fileName, "Restored_MDSet");
    }
}
