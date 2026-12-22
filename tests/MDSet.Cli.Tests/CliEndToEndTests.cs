using System.Diagnostics;
using System.Text;
using System.Text.Json;
using MDSet.Cli.Controllers;
using MDSet.Cli.Helpers;
using Xunit;

namespace MDSet.Cli.Tests;

/// <summary> MDSet Agent Bridge CLI 端到端进程级集成测试（验证真实子进程 UTF-8 输出、退出码与 Agent 完整写作流） </summary>
public sealed class CliEndToEndTests : IDisposable {
    private readonly string _tempRoot;
    private readonly string _cliDllPath;

    public CliEndToEndTests() {
        _tempRoot = Path.Combine(Path.GetTempPath(), "MDSetCliE2E_" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(_tempRoot);
        _cliDllPath = Path.Combine(AppContext.BaseDirectory, "mdset.dll");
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
    public void EndToEnd_AgentWorkflow_CreateEditTocAssetCommentHealthAndArchive() {
        Assert.True(File.Exists(_cliDllPath), $"未找到编译产物: {_cliDllPath}");

        string wsDir = Path.Combine(_tempRoot, "AgentBook");

        // 1. 创建带目录锚块的工作区
        CliProcessResult createWs = RunCli("ws", "create", "--dir", wsDir, "--title", "Agent协作文档", "--with-toc");
        Assert.Equal(CliOutputHelper.ExitOk, createWs.ExitCode);
        using JsonDocument wsDoc = JsonDocument.Parse(createWs.StdOut);
        string mdsetPath = wsDoc.RootElement.GetProperty("data").GetProperty("mdsetPath").GetString()!;
        Assert.True(File.Exists(mdsetPath));

        // 2. 创建页面（因工作区第一页已存在目录锚块，应自动静默同步 TOC）
        CliProcessResult createPage1 = RunCli("-w", wsDir, "page", "create", "--title", "核心设计");
        Assert.Equal(CliOutputHelper.ExitOk, createPage1.ExitCode);
        using JsonDocument p1Doc = JsonDocument.Parse(createPage1.StdOut);
        string p1Id = p1Doc.RootElement.GetProperty("data").GetProperty("pageId").GetString()!;
        string p1Abs = p1Doc.RootElement.GetProperty("data").GetProperty("absolutePath").GetString()!;
        Assert.True(p1Doc.RootElement.GetProperty("data").GetProperty("tocSynced").GetBoolean());
        Assert.True(File.Exists(p1Abs));

        // 3. 验证 --path-only 直接输出绝对路径
        CliProcessResult pathOnly = RunCli("-w", wsDir, "page", "path", p1Id, "--path-only");
        Assert.Equal(CliOutputHelper.ExitOk, pathOnly.ExitCode);
        Assert.Equal(p1Abs, pathOnly.StdOut.Trim());

        // 4. 创建子页面并导入本地图片资产，拿到现成 markdownSnippet
        CliProcessResult createChild = RunCli("-w", wsDir, "page", "create", "--title", "接口契约", "--parent", p1Id);
        Assert.Equal(CliOutputHelper.ExitOk, createChild.ExitCode);
        using JsonDocument childDoc = JsonDocument.Parse(createChild.StdOut);
        string childAbs = childDoc.RootElement.GetProperty("data").GetProperty("absolutePath").GetString()!;

        string localImg = Path.Combine(_tempRoot, "arch.png");
        File.WriteAllBytes(localImg, new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4 });
        CliProcessResult assetRes = RunCli("-w", wsDir, "asset", "add", localImg, "--from-page", p1Id, "--alt", "系统架构图");
        Assert.Equal(CliOutputHelper.ExitOk, assetRes.ExitCode);
        using JsonDocument assetDoc = JsonDocument.Parse(assetRes.StdOut);
        string snippet = assetDoc.RootElement.GetProperty("data").GetProperty("markdownSnippet").GetString()!;
        Assert.StartsWith("![系统架构图](../assets/", snippet);

        // 5. 模拟 Agent 直接用原生文件写入编辑 absolutePath 纯净 .md
        File.WriteAllText(
            p1Abs,
            $"# 核心设计\n\n本页阐述桥接层核心设计与纯文本守卫机制。\n\n{snippet}\n\n## 模块边界\n\n详情见 [接口契约](./接口契约.md)。\n",
            new UTF8Encoding(false));
        File.WriteAllText(
            childAbs,
            "# 接口契约\n\n定义 JSON 信封与退出码规范。\n",
            new UTF8Encoding(false));

        // 6. 执行 toc sync --with-summary --with-headings 并校验 toc check 退出码为 0
        CliProcessResult tocSync = RunCli("-w", wsDir, "toc", "sync", "--with-summary", "--with-headings");
        Assert.Equal(CliOutputHelper.ExitOk, tocSync.ExitCode);

        CliProcessResult tocCheck = RunCli("-w", wsDir, "toc", "check");
        Assert.Equal(CliOutputHelper.ExitOk, tocCheck.ExitCode);
        using JsonDocument tocCheckDoc = JsonDocument.Parse(tocCheck.StdOut);
        Assert.True(tocCheckDoc.RootElement.GetProperty("data").GetProperty("isInSync").GetBoolean());

        // 7. 旁路批注新增、回复、解决（验证绝不污染 .md 正文）
        CliProcessResult addComment = RunCli("-w", wsDir, "comment", "add", "--page", p1Id, "--quote", "纯文本守卫机制", "--content", "建议补充路径穿越用例", "--author", "墨桥");
        Assert.Equal(CliOutputHelper.ExitOk, addComment.ExitCode);
        using JsonDocument commentDoc = JsonDocument.Parse(addComment.StdOut);
        Assert.True(commentDoc.RootElement.GetProperty("data").GetProperty("anchorMatched").GetBoolean());
        string threadId = commentDoc.RootElement.GetProperty("data").GetProperty("thread").GetProperty("id").GetString()!;

        CliProcessResult replyRes = RunCli("-w", wsDir, "comment", "reply", "--thread", threadId, "--content", "已在测试中补齐");
        Assert.Equal(CliOutputHelper.ExitOk, replyRes.ExitCode);

        CliProcessResult resolveRes = RunCli("-w", wsDir, "comment", "resolve", "--thread", threadId);
        Assert.Equal(CliOutputHelper.ExitOk, resolveRes.ExitCode);

        string p1DiskAfterComment = File.ReadAllText(p1Abs, Encoding.UTF8);
        Assert.DoesNotContain("建议补充路径穿越用例", p1DiskAfterComment);

        // 8. 严格健康检查全绿
        CliProcessResult health = RunCli("-w", wsDir, "ws", "health", "--strict");
        Assert.Equal(CliOutputHelper.ExitOk, health.ExitCode);

        // 9. 归档导出与恢复
        string zipOut = Path.Combine(_tempRoot, "agent-book.mdset.zip");
        CliProcessResult exported = RunCli("-w", wsDir, "archive", "export", "--out", zipOut);
        Assert.Equal(CliOutputHelper.ExitOk, exported.ExitCode);
        Assert.True(File.Exists(zipOut));

        string restoreDir = Path.Combine(_tempRoot, "restored");
        CliProcessResult restored = RunCli("archive", "restore", "--in", zipOut, "--dir", restoreDir);
        Assert.Equal(CliOutputHelper.ExitOk, restored.ExitCode);
        using JsonDocument restoredDoc = JsonDocument.Parse(restored.StdOut);
        string restoredMdset = restoredDoc.RootElement.GetProperty("data").GetProperty("mdsetPath").GetString()!;
        Assert.True(File.Exists(restoredMdset));
    }

    [Fact]
    public void Cli_UnsafePathAndNotFound_ReturnDeterministicExitCodes() {
        string wsDir = Path.Combine(_tempRoot, "PolicyTest");
        CliProcessResult init = RunCli("ws", "create", "--dir", wsDir, "--title", "安全测试");
        Assert.Equal(CliOutputHelper.ExitOk, init.ExitCode);

        // 路径穿越被安全守卫拦截 -> 退出码 4
        CliProcessResult traversal = RunCli("-w", wsDir, "page", "create", "--title", "越界", "--file", "../escape.md");
        Assert.Equal(CliOutputHelper.ExitPolicyOrValidationFailed, traversal.ExitCode);
        using JsonDocument errDoc = JsonDocument.Parse(traversal.StdErr);
        Assert.Equal("UNSAFE_PATH", errDoc.RootElement.GetProperty("errorCode").GetString());

        // 查找不存在的页面 -> 退出码 3
        CliProcessResult missing = RunCli("-w", wsDir, "page", "path", "p-not-exist");
        Assert.Equal(CliOutputHelper.ExitNotFound, missing.ExitCode);

        // help --for-agent 正常输出速查
        CliProcessResult help = RunCli("help", "--for-agent");
        Assert.Equal(CliOutputHelper.ExitOk, help.ExitCode);
        Assert.Contains("mdset:toc:start", help.StdOut);
    }

    [Fact]
    public void Cli_QuickStartConfigAndExportMd_WorkEndToEnd() {
        string qsDir = Path.Combine(_tempRoot, "QS_Sample");
        CliProcessResult qs = RunCli("ws", "create", "--dir", qsDir, "--quickstart", "--with-toc");
        Assert.Equal(CliOutputHelper.ExitOk, qs.ExitCode);
        using JsonDocument qsDoc = JsonDocument.Parse(qs.StdOut);
        Assert.True(qsDoc.RootElement.GetProperty("data").GetProperty("quickStart").GetBoolean());

        CliProcessResult cfg = RunCli("-w", qsDir, "ws", "config", "--title", "自定义样板", "--theme", "academic", "--layout-width", "wide");
        Assert.Equal(CliOutputHelper.ExitOk, cfg.ExitCode);
        using JsonDocument cfgDoc = JsonDocument.Parse(cfg.StdOut);
        Assert.Equal("academic", cfgDoc.RootElement.GetProperty("data").GetProperty("theme").GetString());
        Assert.Equal("wide", cfgDoc.RootElement.GetProperty("data").GetProperty("layoutWidth").GetString());

        string mergedMd = Path.Combine(_tempRoot, "merged.md");
        CliProcessResult expMd = RunCli("-w", qsDir, "ws", "export-md", "--out", mergedMd);
        Assert.Equal(CliOutputHelper.ExitOk, expMd.ExitCode);
        Assert.True(File.Exists(mergedMd));
        string mergedText = File.ReadAllText(mergedMd, Encoding.UTF8);
        Assert.Contains("# 自定义样板", mergedText);
        Assert.Contains("欢迎使用 MDSet Studio", mergedText);
    }

    [Fact]
    public void Cli_VibeCorpusPreset_ImportDir_AndRequireLocalGuard_Work() {
        string corpusDir = Path.Combine(_tempRoot, "VibeProj", ".vibe", "Corpus");
        CliProcessResult created = RunCli("ws", "create", "--dir", corpusDir, "--title", "项目语料", "--preset", "vibe-corpus");
        Assert.Equal(CliOutputHelper.ExitOk, created.ExitCode);
        using JsonDocument cDoc = JsonDocument.Parse(created.StdOut);
        Assert.Equal("vibe-corpus", cDoc.RootElement.GetProperty("data").GetProperty("preset").GetString());

        string srcDir = Path.Combine(_tempRoot, "OldNotes");
        Directory.CreateDirectory(srcDir);
        File.WriteAllText(Path.Combine(srcDir, "note.md"), "# 历史笔记\n\n迁移测试内容。\n", new UTF8Encoding(false));

        CliProcessResult imp = RunCli("-w", corpusDir, "page", "import-dir", "--from", srcDir, "--parent", "p-exp", "--subdir", "legacy", "--sync-toc");
        Assert.Equal(CliOutputHelper.ExitOk, imp.ExitCode);
        using JsonDocument impDoc = JsonDocument.Parse(imp.StdOut);
        Assert.Equal(1, impDoc.RootElement.GetProperty("data").GetProperty("importedCount").GetInt32());

        // 从无本地语料库的临时目录执行 --require-local 必须拦截并返回退出码 3
        string isolatedDir = Path.Combine(_tempRoot, "NoCorpusDir");
        Directory.CreateDirectory(isolatedDir);
        CliProcessResult blocked = RunCliInDir(isolatedDir, "ws", "current", "--require-local");
        Assert.Equal(CliOutputHelper.ExitNotFound, blocked.ExitCode);
    }

    private CliProcessResult RunCli(params string[] cliArgs) {
        return RunCliInDir(null, cliArgs);
    }

    private CliProcessResult RunCliInDir(string? workingDir, params string[] cliArgs) {
        ProcessStartInfo psi = new() {
            FileName = "dotnet",
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };

        if (!string.IsNullOrWhiteSpace(workingDir)) {
            psi.WorkingDirectory = workingDir;
        }

        psi.ArgumentList.Add(_cliDllPath);
        for (int i = 0; i < cliArgs.Length; i++) {
            psi.ArgumentList.Add(cliArgs[i]);
        }

        using Process proc = Process.Start(psi) ?? throw new InvalidOperationException("无法启动 mdset 进程。");
        string stdout = proc.StandardOutput.ReadToEnd();
        string stderr = proc.StandardError.ReadToEnd();
        proc.WaitForExit(15000);

        return new CliProcessResult {
            ExitCode = proc.ExitCode,
            StdOut = stdout,
            StdErr = stderr
        };
    }

    private sealed class CliProcessResult {
        public int ExitCode { get; set; }
        public string StdOut { get; set; } = string.Empty;
        public string StdErr { get; set; } = string.Empty;
    }
}
