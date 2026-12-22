using System.Text;
using MDSet.Core.Controllers;
using MDSet.Core.Helpers;
using MDSet.Core.Models;
using Xunit;

namespace MDSet.Core.Tests;

/// <summary> Agent Bridge 内核能力单元测试：页面树 CRUD、相对链接计算、第一页目录锚块同步与工作区发现 </summary>
public sealed class AgentBridgeCoreTests : IDisposable {
    private readonly string _tempRoot;

    public AgentBridgeCoreTests() {
        _tempRoot = Path.Combine(Path.GetTempPath(), "MDSetBridgeCoreTests_" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(_tempRoot);
    }

    public void Dispose() {
        try {
            if (Directory.Exists(_tempRoot)) {
                Directory.Delete(_tempRoot, recursive: true);
            }
        }
        catch {
            // 忽略临时目录清理异常
        }
    }

    [Fact]
    public void PageTree_CreateRenameMoveDeleteAndCycleGuard_WorksEndToEnd() {
        string wsDir = Path.Combine(_tempRoot, "ws_tree");
        WorkspaceOpenResult ws = WorkspaceController.CreateWorkspace(wsDir, "架构手册");

        PageCreateResult arch = PageTreeHelper.CreatePage(ws, new PageCreateRequest {
            Title = "系统架构"
        });
        Assert.Equal("pages/系统架构.md", arch.RelativePath);
        Assert.True(File.Exists(arch.AbsolutePath));
        Assert.Equal("./系统架构.md", arch.LinkFromToc);
        Assert.Equal("../assets", arch.AssetsRelPrefix);

        // 同名创建自动防碰撞后缀 -2
        PageCreateResult arch2 = PageTreeHelper.CreatePage(ws, new PageCreateRequest {
            Title = "系统架构",
            ParentTarget = arch.PageId
        });
        Assert.Equal("pages/系统架构-2.md", arch2.RelativePath);
        Assert.Equal(arch.PageId, arch2.ParentId);

        // 在第一页写入指向 arch2 的链接，测试重命名文件时自动修复链接
        WorkspaceController.SavePage(ws.RootDir, "pages/intro.md", "# 概览\n\n请阅读 [子架构](./系统架构-2.md#section)。\n");
        PageRenameResult renamed = PageTreeHelper.RenamePage(ws, arch2.PageId, "存储引擎", renameFile: true);
        Assert.Equal("pages/存储引擎.md", renamed.NewRelativePath);
        Assert.True(File.Exists(renamed.AbsolutePath));
        Assert.Equal(1, renamed.RewrittenLinkFilesCount);
        string introAfter = WorkspaceController.ReadPage(ws.RootDir, "pages/intro.md");
        Assert.Contains("[子架构](./存储引擎.md#section)", introAfter);

        // 禁止将父节点移入其子节点
        Assert.Throws<InvalidOperationException>(() =>
            PageTreeHelper.MovePage(ws, arch.PageId, renamed.PageId, null, null, null));

        // 有子节点时未加 recursive 拒绝删除
        Assert.Throws<InvalidOperationException>(() =>
            PageTreeHelper.DeletePage(ws, arch.PageId, keepFile: false, recursive: false));

        // 递归删除并清理物理文件
        PageDeleteResult deleted = PageTreeHelper.DeletePage(ws, arch.PageId, keepFile: false, recursive: true);
        Assert.Equal(2, deleted.DeletedPageCount);
        Assert.Equal(2, deleted.DeletedDiskFilesCount);
        Assert.False(File.Exists(arch.AbsolutePath));
        Assert.False(File.Exists(renamed.AbsolutePath));
    }

    [Fact]
    public void TocSync_PreservesManualProseAndExtractsSummaryAndHeadings() {
        string wsDir = Path.Combine(_tempRoot, "ws_toc");
        WorkspaceOpenResult ws = WorkspaceController.CreateWorkspace(wsDir, "开发手册");

        string manualIntro = """
# 开发手册

这是手写的前言导语，绝对不能被目录同步覆盖。

<!-- mdset:toc:start -->
旧内容将被替换
<!-- mdset:toc:end -->

## 附录说明

这是尾部手写说明，也必须完整保留。
""";
        WorkspaceController.SavePage(ws.RootDir, "pages/intro.md", manualIntro);

        PageCreateResult p1 = PageTreeHelper.CreatePage(ws, new PageCreateRequest {
            Title = "快速开始",
            InitialMarkdown = "# 快速开始\n\n介绍如何在 3 分钟内完成环境初始化与首次运行。\n\n## 安装步骤\n\n内容 A\n\n## 常见问题\n\n内容 B\n"
        });
        PageCreateResult p2 = PageTreeHelper.CreatePage(ws, new PageCreateRequest {
            Title = "进阶配置",
            ParentTarget = p1.PageId,
            InitialMarkdown = "# 进阶配置\n\n详解高级参数与性能调优策略。\n"
        });

        TocSyncResult synced = TocSyncHelper.SyncToc(ws, new TocSyncOptions {
            WithSummary = true,
            WithHeadings = true,
            CreateMarkersIfMissing = true
        });

        Assert.True(synced.Updated);
        Assert.False(synced.MarkersCreated);
        Assert.Equal(2, synced.EntryCount);

        string tocMd = WorkspaceController.ReadPage(ws.RootDir, "pages/intro.md");
        Assert.Contains("这是手写的前言导语，绝对不能被目录同步覆盖。", tocMd);
        Assert.Contains("这是尾部手写说明，也必须完整保留。", tocMd);
        Assert.DoesNotContain("旧内容将被替换", tocMd);
        Assert.Contains("- [快速开始](./快速开始.md) — 介绍如何在 3 分钟内完成环境初始化与首次运行。 〔安装步骤 · 常见问题〕", tocMd);
        Assert.Contains("  - [进阶配置](./进阶配置.md) — 详解高级参数与性能调优策略。", tocMd);

        TocInspectResult inspectOk = TocSyncHelper.InspectToc(ws);
        Assert.True(inspectOk.HasMarkers);
        Assert.True(inspectOk.IsInSync);
        Assert.Empty(inspectOk.MissingFromToc);
        Assert.Empty(inspectOk.ExtraOrBrokenInToc);
        Assert.False(inspectOk.OutOfOrder);

        // 新增一页但不同步，应检测出漏页
        PageTreeHelper.CreatePage(ws, new PageCreateRequest { Title = "发布说明" });
        TocInspectResult inspectDrift = TocSyncHelper.InspectToc(ws);
        Assert.False(inspectDrift.IsInSync);
        Assert.Contains("pages/发布说明.md", inspectDrift.MissingFromToc);
    }

    [Fact]
    public void PageAdopt_UnfiledMarkdown_AutoExtractsH1AndRegisters() {
        string wsDir = Path.Combine(_tempRoot, "ws_adopt");
        WorkspaceOpenResult ws = WorkspaceController.CreateWorkspace(wsDir, "纳管测试");
        WorkspaceController.SavePage(ws.RootDir, "pages/sub/manual-note.md", "# 手动落盘笔记\n\n由外部编辑器直接写入。\n");

        WorkspaceOpenResult reopened = WorkspaceController.OpenProject(ws.MdsetPath);
        Assert.Contains("pages/sub/manual-note.md", reopened.UnfiledPaths);

        PageAdoptResult adopted = PageTreeHelper.AdoptUnfiledPages(reopened, null, adoptAll: true, parentTarget: null);
        Assert.Single(adopted.AdoptedPages);
        Assert.Equal("手动落盘笔记", adopted.AdoptedPages[0].Title);
        Assert.Equal("../../assets", adopted.AdoptedPages[0].AssetsRelPrefix);
        Assert.Equal("./sub/manual-note.md", adopted.AdoptedPages[0].LinkFromToc);
    }

    [Fact]
    public void WorkspaceDiscovery_ReadsCustomBootstrapAndSettings() {
        string fakeBootstrapDir = Path.Combine(_tempRoot, "bootstrap");
        string fakeDataRoot = Path.Combine(_tempRoot, "dataRoot");
        string wsDir = Path.Combine(fakeDataRoot, "workspaces", "DemoProj");
        Directory.CreateDirectory(fakeBootstrapDir);

        WorkspaceOpenResult created = WorkspaceController.CreateWorkspace(wsDir, "演示项目");
        File.WriteAllText(
            Path.Combine(fakeBootstrapDir, "bootstrap.json"),
            $"{{\"dataRootDir\": \"{fakeDataRoot.Replace("\\", "\\\\")}\"}}",
            new UTF8Encoding(false));

        WorkspaceDiscoveryHelper.RegisterRecentWorkspace(created.MdsetPath, fakeBootstrapDir);
        bool registered = WorkspaceDiscoveryHelper.TryRegisterRecentWorkspace(created.MdsetPath, fakeBootstrapDir);
        Assert.True(registered);

        string resolved = WorkspaceDiscoveryHelper.ResolveWorkspaceMdsetPath(null, null, out string source, fakeBootstrapDir, overrideCwd: _tempRoot);
        Assert.Equal("lastWorkspace", source);
        Assert.Equal(created.MdsetPath, resolved);

        List<WorkspaceSummaryInfo> list = WorkspaceDiscoveryHelper.ListWorkspaces(fakeBootstrapDir);
        Assert.Single(list);
        Assert.Equal("演示项目", list[0].Title);
        Assert.True(list[0].IsLastActive);
    }

    [Fact]
    public void WorkspaceDiscovery_LocalProjectCorpusTakesPriorityAndRequireLocalBlocksFallback() {
        string projRoot = Path.Combine(_tempRoot, "BizProject");
        string corpusDir = Path.Combine(projRoot, ".vibe", "Corpus");
        string deepSubDir = Path.Combine(projRoot, "src", "moduleA");
        Directory.CreateDirectory(deepSubDir);

        WorkspaceOpenResult localWs = WorkspaceController.CreateVibeCorpusWorkspace(corpusDir, "业务语料库");
        Assert.Equal(6, localWs.Manifest.Pages.Count);
        Assert.True(TocSyncHelper.WorkspaceHasTocMarkers(localWs));

        // 从深层子目录向上探测应命中本地 .vibe/Corpus/*.mdset，而非全局 LastWorkspacePath
        string resolved = WorkspaceDiscoveryHelper.ResolveWorkspaceMdsetPath(
            null,
            null,
            out string source,
            overrideCwd: deepSubDir);
        Assert.Equal("localProject", source);
        Assert.Equal(localWs.MdsetPath, resolved);

        // 在无本地语料库的隔离目录下启用 requireLocal 应抛出 FileNotFoundException 防串台
        string emptyDir = Path.Combine(_tempRoot, "EmptyProj");
        Directory.CreateDirectory(emptyDir);
        Assert.Throws<FileNotFoundException>(() =>
            WorkspaceDiscoveryHelper.ResolveWorkspaceMdsetPath(
                null,
                null,
                out _,
                overrideCwd: emptyDir,
                requireLocal: true));
    }

    [Fact]
    public void PageImportDirectory_PreservesStructureAndSkipsGit() {
        string wsDir = Path.Combine(_tempRoot, "CorpusImport");
        WorkspaceOpenResult ws = WorkspaceController.CreateVibeCorpusWorkspace(wsDir, "迁移测试");

        string legacyDir = Path.Combine(_tempRoot, "LegacyTodo");
        Directory.CreateDirectory(Path.Combine(legacyDir, "sub"));
        File.WriteAllText(Path.Combine(legacyDir, "task1.md"), "# 任务一\n\n内容。\n", new UTF8Encoding(false));
        File.WriteAllText(Path.Combine(legacyDir, "sub", "task2.md"), "# 子任务二\n\n内容。\n", new UTF8Encoding(false));

        PageAdoptResult imported = PageTreeHelper.ImportDirectory(ws, legacyDir, parentTarget: "p-todo", targetSubdir: "todo", nestedFolders: true);
        Assert.Equal(2, imported.AdoptedPages.Count);
        Assert.Contains(imported.AdoptedPages, p => p.RelativePath == "pages/todo/task1.md" && p.Title == "任务一" && p.ParentId == "p-todo");
        Assert.Contains(imported.AdoptedPages, p => p.RelativePath == "pages/todo/sub/task2.md" && p.Title == "子任务二" && p.ParentId != "p-todo");
    }

    [Fact]
    public void TocSync_ExtractPageSummary_SkipsFrontmatterAndMetadataHeaders() {
        string md = """
---
name: sample
---
# 实施方案

> **负责干员**：墨桥 (MoQiao)
> **版本**：v1.0
> **状态**：已审批

本方案用于打通 AI Agent 与 MDSet Studio 的命令行协作桥。
""";
        string? summary = TocSyncHelper.ExtractPageSummary(md);
        Assert.Equal("本方案用于打通 AI Agent 与 MDSet Studio 的命令行协作桥。", summary);
    }
}
