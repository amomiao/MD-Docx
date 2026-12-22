using System.IO.Compression;
using System.Text;
using MDSet.Core.Agents;
using MDSet.Core.Controllers;
using MDSet.Core.Helpers;
using MDSet.Core.Models;
using Xunit;

namespace MDSet.Core.Tests;

public sealed class CoreEngineTests : IDisposable {
    private readonly string _tempRoot;

    public CoreEngineTests() {
        _tempRoot = Path.Combine(Path.GetTempPath(), "MDSetCoreTests_" + Guid.NewGuid().ToString("N").Substring(0, 10));
        Directory.CreateDirectory(_tempRoot);
    }

    public void Dispose() {
        try {
            if (Directory.Exists(_tempRoot)) {
                Directory.Delete(_tempRoot, recursive: true);
            }
        }
        catch {
            // 忽略测试环境临时文件偶发句柄释放延迟
        }
    }

    [Theory]
    [InlineData(@"C:\Users\demo\intro.md")]
    [InlineData("/etc/passwd")]
    [InlineData("../evil.txt")]
    [InlineData("pages/../../evil.txt")]
    [InlineData(@"\\server\share\a.md")]
    public void PathGuard_RejectsAbsoluteAndTraversalPaths(string badPath) {
        Assert.Throws<UnsafePathException>(() => PathGuardHelper.NormalizeRelativePath(badPath));
    }

    [Fact]
    public void Workspace_BidirectionalReconciliation_DetectsMissingAndUnfiled() {
        string wsDir = Path.Combine(_tempRoot, "ReconcileBook");
        WorkspaceOpenResult created = WorkspaceController.CreateWorkspace(wsDir, "架构手册");

        // 添加一个磁盘不存在的节点到清单
        created.Manifest.Pages.Add(new PageNode {
            Id = "p-ghost",
            Title = "丢失页",
            Path = "pages/ghost.md"
        });
        WorkspaceController.SaveManifest(created.MdsetPath, created.Manifest);

        // 在磁盘 pages/ 下创建一个未登记的 .md 文件
        WorkspaceController.SavePage(wsDir, "pages/unfiled_note.md", "# 未归档笔记\n");

        WorkspaceOpenResult reopened = WorkspaceController.OpenProject(created.MdsetPath);

        PageNode introNode = Assert.Single(reopened.Manifest.Pages, p => p.Id == "p-intro");
        Assert.Equal("ok", introNode.Status);

        PageNode ghostNode = Assert.Single(reopened.Manifest.Pages, p => p.Id == "p-ghost");
        Assert.Equal("missing", ghostNode.Status);

        Assert.Contains("pages/unfiled_note.md", reopened.UnfiledPaths);
    }

    [Fact]
    public void Workspace_SaveAsset_AndSidecarComments_NeverPolluteMarkdown() {
        string wsDir = Path.Combine(_tempRoot, "AssetAndComments");
        WorkspaceOpenResult ws = WorkspaceController.CreateWorkspace(wsDir, "纯净测试");

        byte[] fakePng = Encoding.UTF8.GetBytes("FAKE_PNG_BINARY_PAYLOAD_123456");
        SaveAssetResult asset1 = WorkspaceController.SaveAsset(wsDir, "assets", "My Diagram.png", fakePng);
        SaveAssetResult asset2 = WorkspaceController.SaveAsset(wsDir, "assets", "My Diagram.png", fakePng);

        Assert.Equal(asset1.RelativePath, asset2.RelativePath);
        Assert.StartsWith("assets/", asset1.RelativePath);
        Assert.StartsWith("mdset://assets/", asset1.PreviewUrl);
        Assert.True(File.Exists(asset1.FullPath));

        string originalMd = WorkspaceController.ReadPage(wsDir, "pages/intro.md");

        List<CommentThread> threads = new() {
            new CommentThread {
                Id = "c-1",
                PageId = "p-intro",
                Anchor = new CommentAnchor {
                    Quote = "MDSet Studio",
                    Prefix = "欢迎使用 **",
                    Suffix = "**。每一页",
                    FromOffset = 10,
                    ToOffset = 22
                },
                Resolved = false,
                Items = new List<CommentItem> {
                    new() { Id = "ci-1", Author = "审阅者", Content = "旁路批注不得写入正文", CreatedAt = "2026-12-21T10:00:00Z" }
                }
            }
        };

        WorkspaceController.SaveComments(wsDir, "p-intro", threads);
        List<CommentThread> loaded = WorkspaceController.LoadComments(wsDir, "p-intro");

        Assert.Single(loaded);
        Assert.Equal("MDSet Studio", loaded[0].Anchor.Quote);
        Assert.Equal(originalMd, WorkspaceController.ReadPage(wsDir, "pages/intro.md"));
    }

    [Fact]
    public void HealthScanner_DetectsBrokenLinksAndOrphanAssets() {
        string wsDir = Path.Combine(_tempRoot, "HealthScan");
        WorkspaceOpenResult ws = WorkspaceController.CreateWorkspace(wsDir, "健康检查");

        SaveAssetResult usedImg = WorkspaceController.SaveAsset(wsDir, "assets", "used.png", new byte[] { 1, 2, 3, 4 });
        SaveAssetResult orphanImg = WorkspaceController.SaveAsset(wsDir, "assets", "orphan.png", new byte[] { 5, 6, 7, 8 });

        string md = $"""
            # 首页
            ![有效图](../{usedImg.RelativePath})
            ![坏图](../assets/missing.png)
            [坏页](./not_exists.md)
            [外链](https://example.com/ok)
            ```markdown
            ![代码块内忽略](../assets/ignored.png)
            ```
            """;
        WorkspaceController.SavePage(wsDir, "pages/intro.md", md);

        WorkspaceHealthReport report = HealthScannerHelper.Scan(wsDir, ws.Manifest);
        Assert.Single(report.OrphanAssets);
        Assert.Equal(orphanImg.RelativePath, report.OrphanAssets[0]);
        Assert.Equal(2, report.BrokenLinks.Count);
        Assert.Contains(report.BrokenLinks, b => b.Kind == "image" && b.Target == "../assets/missing.png");
        Assert.Contains(report.BrokenLinks, b => b.Kind == "link" && b.Target == "./not_exists.md");

        List<WorkspaceAssetInfo> assets = HealthScannerHelper.ListAssets(wsDir, ws.Manifest);
        Assert.Equal(2, assets.Count);
        Assert.Single(assets, a => a.IsOrphan);

        WorkspaceController.SavePage(wsDir, "pages/child.md", "# 子页\n\n参考 [首页](./intro.md)\n");
        List<BacklinkEntry> backlinks = HealthScannerHelper.FindBacklinks(wsDir, ws.Manifest, "pages/intro.md");
        Assert.Single(backlinks);
        Assert.Equal("pages/child.md", backlinks[0].SourceRelativePath);
    }

    [Fact]
    public void Archive_EncryptedExport_WrongPasswordFails_CorrectPasswordRestores_AndExcludesOrphans() {
        string wsDir = Path.Combine(_tempRoot, "ArchiveSrc");
        WorkspaceOpenResult ws = WorkspaceController.CreateWorkspace(wsDir, "加密归档测试");

        SaveAssetResult usedImg = WorkspaceController.SaveAsset(wsDir, "assets", "hero.png", Encoding.UTF8.GetBytes("HERO_IMG"));
        SaveAssetResult orphanImg = WorkspaceController.SaveAsset(wsDir, "assets", "unused.png", Encoding.UTF8.GetBytes("ORPHAN_IMG"));

        WorkspaceController.SavePage(wsDir, "pages/intro.md", $"# 标题\n\n![hero](../{usedImg.RelativePath})\n");
        WorkspaceController.SaveLocalState(wsDir, new WorkspaceLocalState { LastOpenPageId = "p-intro", ZoomPercent = 120 });

        string archivePath = Path.Combine(_tempRoot, "out", "MyBook.mdset.zip");
        ExportArchiveResult exp = ArchiveController.ExportArchive(wsDir, ws.MdsetPath, new ExportArchiveOptions {
            TargetZipPath = archivePath,
            ExcludeOrphanAssets = true,
            Password = "StrongPassword#2026"
        });

        Assert.True(exp.IsEncrypted);
        Assert.Equal(1, exp.ExcludedOrphanCount);
        Assert.True(ArchiveController.IsEncryptedArchive(archivePath));

        string restoreParent = Path.Combine(_tempRoot, "Restored");

        // 1. 缺少口令
        Assert.Throws<ArchivePasswordRequiredException>(() =>
            ArchiveController.RestoreArchive(archivePath, restoreParent, password: null));

        // 2. 错误口令
        Assert.Throws<ArchiveAuthenticationException>(() =>
            ArchiveController.RestoreArchive(archivePath, restoreParent, password: "WrongPassword"));

        // 3. 篡改密文触发认证失败
        string tamperedPath = Path.Combine(_tempRoot, "out", "Tampered.mdset.zip");
        byte[] tamperedBytes = File.ReadAllBytes(archivePath);
        tamperedBytes[^1] ^= 0xFF;
        File.WriteAllBytes(tamperedPath, tamperedBytes);
        Assert.Throws<ArchiveAuthenticationException>(() =>
            ArchiveController.RestoreArchive(tamperedPath, restoreParent, password: "StrongPassword#2026"));

        // 4. 正确口令恢复
        RestoreArchiveResult restored = ArchiveController.RestoreArchive(archivePath, restoreParent, password: "StrongPassword#2026");
        Assert.True(File.Exists(restored.MdsetPath));
        Assert.True(File.Exists(PathGuardHelper.ResolveSafePath(restored.RestoredRootDir, usedImg.RelativePath)));
        Assert.False(File.Exists(PathGuardHelper.ResolveSafePath(restored.RestoredRootDir, orphanImg.RelativePath)));
        Assert.False(File.Exists(PathGuardHelper.ResolveSafePath(restored.RestoredRootDir, "meta/workspace.local.json")));

        // 5. 只读临时预览与安全清理
        WorkspaceOpenResult preview = ArchiveController.OpenArchiveAsReadOnlyPreview(archivePath, "StrongPassword#2026");
        Assert.True(preview.IsReadOnlyPreview);
        Assert.True(Directory.Exists(preview.RootDir));
        ArchiveController.CleanupTempPreviewDir(preview.RootDir);
        Assert.False(Directory.Exists(preview.RootDir));
    }

    [Fact]
    public void Archive_ZipSlipAttack_IsBlockedWithZeroFilesExtracted() {
        string maliciousZip = Path.Combine(_tempRoot, "evil.mdset.zip");
        using (FileStream fs = File.Create(maliciousZip))
        using (ZipArchive zip = new(fs, ZipArchiveMode.Create)) {
            ZipArchiveEntry safeEntry = zip.CreateEntry("demo.mdset");
            using (StreamWriter sw = new(safeEntry.Open())) {
                sw.Write("{\"title\":\"ok\"}");
            }

            ZipArchiveEntry evilEntry = zip.CreateEntry("../evil.txt");
            using (StreamWriter sw = new(evilEntry.Open())) {
                sw.Write("pwned");
            }
        }

        string targetParent = Path.Combine(_tempRoot, "SafeParent");
        Assert.Throws<UnsafePathException>(() =>
            ArchiveController.RestoreArchive(maliciousZip, targetParent, password: null));

        Assert.False(File.Exists(Path.Combine(targetParent, "evil.txt")));
    }

    [Fact]
    public void Archive_CleanupTempPreviewDir_BlocksBaseDirAndSiblingPrefix() {
        string baseDir = Path.Combine(_tempRoot, "PreviewBase");
        string siblingDir = Path.Combine(_tempRoot, "PreviewBase_Sibling");
        string childDir = Path.Combine(baseDir, "session01");
        Directory.CreateDirectory(childDir);
        Directory.CreateDirectory(siblingDir);

        // 禁止删除预览基目录自身
        ArchiveController.CleanupTempPreviewDir(baseDir, baseDir);
        Assert.True(Directory.Exists(baseDir));

        // 禁止删除同前缀兄弟目录
        ArchiveController.CleanupTempPreviewDir(siblingDir, baseDir);
        Assert.True(Directory.Exists(siblingDir));

        // 正常子目录允许删除
        ArchiveController.CleanupTempPreviewDir(childDir, baseDir);
        Assert.False(Directory.Exists(childDir));
    }

    [Fact]
    public void Archive_RestoreWithoutMdsetManifest_RollsBackCreatedDirectory() {
        string badZip = Path.Combine(_tempRoot, "no_manifest.mdset.zip");
        using (FileStream fs = File.Create(badZip))
        using (ZipArchive zip = new(fs, ZipArchiveMode.Create)) {
            ZipArchiveEntry e = zip.CreateEntry("pages/orphan.md");
            using StreamWriter sw = new(e.Open());
            sw.Write("# orphan");
        }

        string restoreParent = Path.Combine(_tempRoot, "RollbackParent");
        Assert.Throws<InvalidDataException>(() =>
            ArchiveController.RestoreArchive(badZip, restoreParent, password: null, createSubDirectory: true));

        string expectedCreatedDir = Path.Combine(restoreParent, "no_manifest");
        Assert.False(Directory.Exists(expectedCreatedDir));
    }

    [Fact]
    public void QuickNote_SupportsAppendDaily_NewDraft_AndDefaultVaultFallback() {
        string wsDir = Path.Combine(_tempRoot, "QuickNoteWs");
        WorkspaceOpenResult ws = WorkspaceController.CreateWorkspace(wsDir, "主工作区");

        DateTimeOffset t1 = new(2026, 12, 21, 14, 35, 0, TimeSpan.FromHours(8));
        QuickNoteDeliveryResult r1 = WorkspaceController.DeliverQuickNote(ws.RootDir, ws.MdsetPath, new QuickNoteDeliveryRequest {
            Markdown = "第一条速记",
            Strategy = E_QuickNoteStrategy.AppendDaily,
            Timestamp = t1
        });

        DateTimeOffset t2 = new(2026, 12, 21, 15, 10, 0, TimeSpan.FromHours(8));
        QuickNoteDeliveryResult r2 = WorkspaceController.DeliverQuickNote(ws.RootDir, ws.MdsetPath, new QuickNoteDeliveryRequest {
            Markdown = "第二条速记",
            Strategy = E_QuickNoteStrategy.AppendDaily,
            Timestamp = t2
        });

        Assert.Equal("pages/quick-notes/2026-12-21.md", r1.RelativePath);
        Assert.True(r1.CreatedNewFile);
        Assert.False(r2.CreatedNewFile);

        string dailyContent = WorkspaceController.ReadPage(ws.RootDir, r1.RelativePath);
        Assert.Contains("### 14:35", dailyContent);
        Assert.Contains("### 15:10", dailyContent);
        Assert.Contains("第二条速记", dailyContent);

        QuickNoteDeliveryResult draft = WorkspaceController.DeliverQuickNote(ws.RootDir, ws.MdsetPath, new QuickNoteDeliveryRequest {
            Markdown = "# 独立想法",
            Strategy = E_QuickNoteStrategy.NewDraft,
            Timestamp = t2
        });
        Assert.Equal("pages/note_20261221_151000.md", draft.RelativePath);

        WorkspaceOpenResult reopened = WorkspaceController.OpenProject(ws.MdsetPath);
        Assert.Contains(draft.RelativePath, reopened.UnfiledPaths);

        // 无工作区兜底进入默认速记库
        string customVault = Path.Combine(_tempRoot, "DefaultVault");
        QuickNoteDeliveryResult vaultRes = WorkspaceController.DeliverQuickNote(null, null, new QuickNoteDeliveryRequest {
            Markdown = "无主窗口兜底速记",
            Strategy = E_QuickNoteStrategy.AppendDaily,
            Timestamp = t1
        }, overrideDefaultVaultDir: customVault);

        Assert.True(vaultRes.AddedToDefaultVault);
        Assert.True(File.Exists(vaultRes.MdsetPath));
    }

    [Fact]
    public async Task WorkspaceWatcher_SuppressesSelfWrite_AndEmitsExternalChange() {
        string wsDir = Path.Combine(_tempRoot, "WatchWs");
        WorkspaceController.CreateWorkspace(wsDir, "监听测试");

        List<string> events = new();
        using ManualResetEventSlim externalHit = new(false);

        using WorkspaceWatcherAgent watcher = new(debounceMs: 120, defaultSelfWriteTtlMs: 800);
        watcher.ExternalFileChangedEvt += rel => {
            lock (events) {
                events.Add(rel);
            }

            if (rel == "pages/intro.md") {
                externalHit.Set();
            }
        };
        watcher.Start(wsDir);

        // 1. 内部自写注册白名单：不应触发外部冲突事件
        watcher.RegisterInternalWrite("pages/intro.md", TimeSpan.FromMilliseconds(800));
        WorkspaceController.SavePage(wsDir, "pages/intro.md", "# 自写内容\n");
        await Task.Delay(350);

        lock (events) {
            Assert.Empty(events);
        }

        // 2. 等待白名单过期后模拟外部编辑器修改：应触发一次防抖后事件
        await Task.Delay(600);
        WorkspaceController.SavePage(wsDir, "pages/intro.md", "# 外部修改内容\n");

        bool signaled = externalHit.Wait(TimeSpan.FromSeconds(3));
        Assert.True(signaled, "外部修改未在超时内触发 ExternalFileChangedEvt");
    }
}
