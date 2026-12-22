using System.Security.Cryptography;
using System.Text;
using MDSet.Core.Models;

namespace MDSet.Core.Helpers;

/// <summary> 路径安全守卫与内容哈希工具（强制 '/' 相对路径，阻断盘符路径与 Zip Slip 穿越） </summary>
public static class PathGuardHelper {
    private static readonly char[] InvalidFileNameChars = Path.GetInvalidFileNameChars();

    /// <summary> 规范化并校验项目内相对路径，严禁盘符绝对路径、UNC 与 '..' 穿越 </summary>
    public static string NormalizeRelativePath(string rawPath) {
        if (string.IsNullOrWhiteSpace(rawPath)) {
            throw new UnsafePathException("相对路径不能为空。");
        }

        string trimmed = rawPath.Trim();
        if (Path.IsPathRooted(trimmed) || trimmed.StartsWith("/") || trimmed.StartsWith("\\")) {
            throw new UnsafePathException($"禁止使用绝对路径: {rawPath}");
        }

        if (trimmed.Length >= 2 && char.IsLetter(trimmed[0]) && trimmed[1] == ':') {
            throw new UnsafePathException($"禁止使用带盘符路径: {rawPath}");
        }

        string slashPath = trimmed.Replace('\\', '/');
        string[] rawSegments = slashPath.Split('/', StringSplitOptions.RemoveEmptyEntries);
        List<string> cleanSegments = new();

        for (int i = 0; i < rawSegments.Length; i++) {
            string seg = rawSegments[i];
            if (seg == ".") {
                continue;
            }

            if (seg == "..") {
                throw new UnsafePathException($"检测到非法路径穿越段 '..': {rawPath}");
            }

            if (seg.Contains(':')) {
                throw new UnsafePathException($"路径段包含非法冒号: {rawPath}");
            }

            cleanSegments.Add(seg);
        }

        if (cleanSegments.Count == 0) {
            throw new UnsafePathException($"无效的相对路径: {rawPath}");
        }

        return string.Join('/', cleanSegments);
    }

    /// <summary> 将受控相对路径解析为根目录下的绝对路径，并执行严格目录包含校验 </summary>
    public static string ResolveSafePath(string rootDir, string relativePath) {
        if (string.IsNullOrWhiteSpace(rootDir)) {
            throw new UnsafePathException("工作区根目录不能为空。");
        }

        string normalizedRel = NormalizeRelativePath(relativePath);
        string fullRoot = EnsureTrailingDirectorySeparator(Path.GetFullPath(rootDir));
        string combined = Path.GetFullPath(Path.Combine(fullRoot, normalizedRel.Replace('/', Path.DirectorySeparatorChar)));

        if (!combined.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase)) {
            throw new UnsafePathException($"路径越界根目录: {relativePath}");
        }

        return combined;
    }

    /// <summary> 解析来自 Markdown 相对引用（可含 '../assets/xxx.png'）并验证其落在工作区根目录内 </summary>
    public static bool TryResolveRelativeLink(string rootDir, string currentDocRelativePath, string rawTarget, out string resolvedRelativePath) {
        resolvedRelativePath = string.Empty;
        if (string.IsNullOrWhiteSpace(rawTarget)) {
            return false;
        }

        string cleaned = rawTarget.Trim();
        int hashIdx = cleaned.IndexOf('#');
        if (hashIdx >= 0) {
            cleaned = cleaned.Substring(0, hashIdx);
        }

        int queryIdx = cleaned.IndexOf('?');
        if (queryIdx >= 0) {
            cleaned = cleaned.Substring(0, queryIdx);
        }

        cleaned = Uri.UnescapeDataString(cleaned).Trim();
        if (string.IsNullOrEmpty(cleaned)) {
            return false;
        }

        if (cleaned.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
            || cleaned.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
            || cleaned.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase)
            || cleaned.StartsWith("data:", StringComparison.OrdinalIgnoreCase)) {
            return false;
        }

        string fullRoot = EnsureTrailingDirectorySeparator(Path.GetFullPath(rootDir));
        string currentFull = ResolveSafePath(rootDir, currentDocRelativePath);
        string currentDir = Path.GetDirectoryName(currentFull) ?? fullRoot;

        string targetFull;
        if (cleaned.StartsWith("mdset://", StringComparison.OrdinalIgnoreCase)) {
            string stripped = cleaned.Substring("mdset://".Length).TrimStart('/');
            targetFull = Path.GetFullPath(Path.Combine(fullRoot, stripped.Replace('/', Path.DirectorySeparatorChar)));
        }
        else if (Path.IsPathRooted(cleaned)) {
            return false;
        }
        else {
            targetFull = Path.GetFullPath(Path.Combine(currentDir, cleaned.Replace('/', Path.DirectorySeparatorChar)));
        }

        if (!targetFull.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase)) {
            return false;
        }

        string rel = Path.GetRelativePath(fullRoot, targetFull).Replace('\\', '/');
        if (rel.StartsWith("..")) {
            return false;
        }

        resolvedRelativePath = rel;
        return true;
    }

    /// <summary> 将磁盘绝对路径转换为相对于根目录的 '/' 分隔相对路径 </summary>
    public static string ToRelativeSlashPath(string rootDir, string fullPath) {
        string fullRoot = EnsureTrailingDirectorySeparator(Path.GetFullPath(rootDir));
        string normalizedFull = Path.GetFullPath(fullPath);
        if (!normalizedFull.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase)) {
            throw new UnsafePathException($"目标路径不在工作区根目录下: {fullPath}");
        }

        return Path.GetRelativePath(fullRoot, normalizedFull).Replace('\\', '/');
    }

    /// <summary> 计算字节流 SHA-256 前 8 位小写十六进制哈希 </summary>
    public static string ComputeShortSha256(byte[] data) {
        byte[] hash = SHA256.HashData(data);
        return Convert.ToHexString(hash).Substring(0, 8).ToLowerInvariant();
    }

    /// <summary> 清洗文件名中的非法字符并保留扩展名 </summary>
    public static string SanitizeFileName(string fileName, string fallbackBase = "asset") {
        string baseName = Path.GetFileNameWithoutExtension(fileName);
        string ext = Path.GetExtension(fileName);

        StringBuilder sb = new();
        for (int i = 0; i < baseName.Length; i++) {
            char c = baseName[i];
            if (Array.IndexOf(InvalidFileNameChars, c) >= 0 || char.IsWhiteSpace(c)) {
                sb.Append('_');
            }
            else {
                sb.Append(c);
            }
        }

        string safeBase = sb.ToString().Trim('_');
        if (string.IsNullOrEmpty(safeBase)) {
            safeBase = fallbackBase;
        }

        if (safeBase.Length > 48) {
            safeBase = safeBase.Substring(0, 48);
        }

        StringBuilder extSb = new();
        for (int i = 0; i < ext.Length; i++) {
            char c = ext[i];
            if (Array.IndexOf(InvalidFileNameChars, c) < 0 && !char.IsWhiteSpace(c)) {
                extSb.Append(char.ToLowerInvariant(c));
            }
        }

        return safeBase + extSb.ToString();
    }

    /// <summary> 生成用于目录与文件名的高安全 ASCII/UTF-8 别名 </summary>
    public static string BuildSafeSlug(string title, string fallback = "workspace") {
        string cleaned = SanitizeFileName(title, fallback);
        return string.IsNullOrWhiteSpace(cleaned) ? fallback : cleaned;
    }

    private static string EnsureTrailingDirectorySeparator(string path) {
        if (path.EndsWith(Path.DirectorySeparatorChar) || path.EndsWith(Path.AltDirectorySeparatorChar)) {
            return path;
        }

        return path + Path.DirectorySeparatorChar;
    }
}
