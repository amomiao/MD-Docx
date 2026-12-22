using System.Diagnostics;
using System.Text;
using MDSet.Cli.Helpers;
using MDSet.Core.Controllers;
using MDSet.Core.Helpers;
using MDSet.Core.Models;

namespace MDSet.Cli.Controllers;

/// <summary> MDSet Agent Bridge CLI 核心命令路由器（覆盖 ws / page / toc / asset / comment / archive / help） </summary>
public static class CliCommandRouterController {
    public const string CliVersion = "1.0.0";
    private const string EnvWorkspaceVar = "MDSET_WORKSPACE";

    /// <summary> 执行命令行入口并返回确定性退出码 </summary>
    public static int Execute(string[] args) {
        bool pretty = false;
        string commandTag = "mdset";

        try {
            ParsedCliArgs parsed = CliArgParserHelper.Parse(args);
            pretty = parsed.HasFlag("--pretty");
            bool pathOnly = parsed.HasFlag("--path-only");

            if (parsed.HasFlag("-v", "--version")) {
                return CliOutputHelper.WriteSuccess("version", null, new { name = "mdset", version = CliVersion }, pretty);
            }

            if (parsed.Positionals.Count == 0 || parsed.HasFlag("-h", "--help")) {
                return HandleHelp(parsed, pretty);
            }

            string domain = parsed.Positionals[0].ToLowerInvariant();
            if (domain == "help") {
                return HandleHelp(parsed, pretty);
            }

            if (parsed.Positionals.Count < 2) {
                return CliOutputHelper.WriteError(domain, "MISSING_SUBCOMMAND", $"命令域 '{domain}' 缺少子命令。运行 'mdset help --for-agent' 查看用法。", CliOutputHelper.ExitInvalidArgs, pretty);
            }

            string action = parsed.Positionals[1].ToLowerInvariant();
            commandTag = $"{domain}.{action}";

            if (domain == "ws") {
                return HandleWorkspaceCommand(action, parsed, pretty, pathOnly);
            }

            if (domain == "page") {
                return HandlePageCommand(action, parsed, pretty, pathOnly);
            }

            if (domain == "toc") {
                return HandleTocCommand(action, parsed, pretty, pathOnly);
            }

            if (domain == "asset") {
                return HandleAssetCommand(action, parsed, pretty, pathOnly);
            }

            if (domain == "comment") {
                return HandleCommentCommand(action, parsed, pretty);
            }

            if (domain == "archive") {
                return HandleArchiveCommand(action, parsed, pretty, pathOnly);
            }

            return CliOutputHelper.WriteError(commandTag, "UNKNOWN_COMMAND", $"未知命令域: {domain}。支持: ws, page, toc, asset, comment, archive, help。", CliOutputHelper.ExitInvalidArgs, pretty);
        }
        catch (ArgumentException ex) {
            return CliOutputHelper.WriteError(commandTag, "INVALID_ARGS", ex.Message, CliOutputHelper.ExitInvalidArgs, pretty);
        }
        catch (KeyNotFoundException ex) {
            return CliOutputHelper.WriteError(commandTag, "NOT_FOUND", ex.Message, CliOutputHelper.ExitNotFound, pretty);
        }
        catch (FileNotFoundException ex) {
            return CliOutputHelper.WriteError(commandTag, "NOT_FOUND", ex.Message, CliOutputHelper.ExitNotFound, pretty);
        }
        catch (UnsafePathException ex) {
            return CliOutputHelper.WriteError(commandTag, "UNSAFE_PATH", ex.Message, CliOutputHelper.ExitPolicyOrValidationFailed, pretty);
        }
        catch (ArchivePasswordRequiredException ex) {
            return CliOutputHelper.WriteError(commandTag, "PASSWORD_REQUIRED", ex.Message, CliOutputHelper.ExitPolicyOrValidationFailed, pretty);
        }
        catch (ArchiveAuthenticationException ex) {
            return CliOutputHelper.WriteError(commandTag, "AUTH_FAILED", ex.Message, CliOutputHelper.ExitPolicyOrValidationFailed, pretty);
        }
        catch (InvalidOperationException ex) {
            return CliOutputHelper.WriteError(commandTag, "CONFLICT_OR_POLICY", ex.Message, CliOutputHelper.ExitPolicyOrValidationFailed, pretty);
        }
        catch (InvalidDataException ex) {
            return CliOutputHelper.WriteError(commandTag, "INVALID_DATA", ex.Message, CliOutputHelper.ExitPolicyOrValidationFailed, pretty);
        }
        catch (Exception ex) {
            return CliOutputHelper.WriteError(commandTag, "RUNTIME_ERROR", ex.Message, CliOutputHelper.ExitRuntimeError, pretty);
        }
    }

    private static int HandleWorkspaceCommand(string action, ParsedCliArgs parsed, bool pretty, bool pathOnly) {
        if (action == "list") {
            DataRootDiscoveryInfo discovery = WorkspaceDiscoveryHelper.DiscoverDataRoot();
            List<WorkspaceSummaryInfo> list = WorkspaceDiscoveryHelper.ListWorkspaces();
            return CliOutputHelper.WriteSuccess("ws.list", null, new {
                dataRootDir = discovery.DataRootDir,
                workspacesDir = discovery.WorkspacesDir,
                lastWorkspacePath = discovery.LastWorkspacePath,
                workspaces = list
            }, pretty);
        }

        if (action == "current") {
            string mdsetPath = WorkspaceDiscoveryHelper.ResolveWorkspaceMdsetPath(
                parsed.GetOption("--workspace", "-w"),
                Environment.GetEnvironmentVariable(EnvWorkspaceVar),
                out string source,
                requireLocal: parsed.HasFlag("--require-local"));
            string? warn = BuildFallbackWarning(source);
            WorkspaceOpenResult ws = WorkspaceController.OpenProject(mdsetPath);
            return CliOutputHelper.WriteSuccess("ws.current", ws, new {
                resolvedSource = source,
                warning = warn,
                title = ws.Manifest.Title,
                rootDir = ws.RootDir,
                mdsetPath = ws.MdsetPath,
                pageCount = PageTreeHelper.FlattenPages(ws.RootDir, ws.Manifest).Count,
                unfiledCount = ws.UnfiledPaths.Count
            }, pretty, pathOnly, ws.MdsetPath, resolvedSource: source, warning: warn);
        }

        if (action == "create") {
            string? dir = parsed.GetOption("--dir", "-d");
            if (string.IsNullOrWhiteSpace(dir)) {
                throw new ArgumentException("ws create 必须提供 --dir <目标目录>。");
            }

            bool isQuickStart = parsed.HasFlag("--quickstart");
            string? preset = parsed.GetOption("--preset")?.Trim().ToLowerInvariant();
            bool isVibeCorpus = string.Equals(preset, "vibe-corpus", StringComparison.OrdinalIgnoreCase);
            string title = parsed.GetOption("--title", "-t") ?? Path.GetFileName(Path.GetFullPath(dir).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar));

            WorkspaceOpenResult ws;
            if (isQuickStart) {
                ws = WorkspaceController.EnsureQuickStartWorkspace(dir);
            }
            else if (isVibeCorpus) {
                ws = WorkspaceController.CreateVibeCorpusWorkspace(dir, title);
            }
            else if (!string.IsNullOrWhiteSpace(preset)) {
                throw new ArgumentException($"未知预设 --preset {preset}。支持: vibe-corpus。");
            }
            else {
                ws = WorkspaceController.CreateWorkspace(dir, title);
            }

            bool tocInitialized = isVibeCorpus;
            if (parsed.HasFlag("--with-toc")) {
                TocSyncHelper.SyncToc(ws, new TocSyncOptions {
                    CreateMarkersIfMissing = true,
                    IncludeSelf = parsed.HasFlag("--include-self")
                });
                tocInitialized = true;
            }

            bool registeredRecent = false;
            if (parsed.HasFlag("--register-recent")) {
                registeredRecent = WorkspaceDiscoveryHelper.TryRegisterRecentWorkspace(ws.MdsetPath);
            }

            List<PageFlatEntry> pages = PageTreeHelper.FlattenPages(ws.RootDir, ws.Manifest);
            PageFlatEntry? firstPage = pages.Count > 0 ? pages[0] : null;

            return CliOutputHelper.WriteSuccess("ws.create", ws, new {
                title = ws.Manifest.Title,
                rootDir = ws.RootDir,
                mdsetPath = ws.MdsetPath,
                quickStart = isQuickStart,
                preset = isVibeCorpus ? "vibe-corpus" : null,
                tocInitialized,
                registeredRecent,
                firstPage
            }, pretty, pathOnly, ws.MdsetPath, resolvedSource: "created");
        }

        if (action == "register") {
            string? explicitTarget = parsed.Positionals.Count >= 3 ? parsed.Positionals[2] : parsed.GetOption("--workspace", "-w");
            string mdsetPath = WorkspaceDiscoveryHelper.ResolveWorkspaceMdsetPath(
                explicitTarget,
                Environment.GetEnvironmentVariable(EnvWorkspaceVar),
                out _);
            WorkspaceDiscoveryHelper.RegisterRecentWorkspace(mdsetPath);
            WorkspaceOpenResult ws = WorkspaceController.OpenProject(mdsetPath);
            return CliOutputHelper.WriteSuccess("ws.register", ws, new {
                registered = true,
                title = ws.Manifest.Title,
                mdsetPath = ws.MdsetPath
            }, pretty, pathOnly, ws.MdsetPath);
        }

        if (action == "config") {
            WorkspaceOpenResult ws = OpenTargetWorkspace(parsed, out _);
            bool modified = false;

            string? nextTitle = parsed.GetOption("--title", "-t");
            if (!string.IsNullOrWhiteSpace(nextTitle)) {
                ws.Manifest.Title = nextTitle.Trim();
                modified = true;
            }

            string? nextTheme = parsed.GetOption("--theme");
            if (!string.IsNullOrWhiteSpace(nextTheme)) {
                ws.Manifest.Theme = nextTheme.Trim().ToLowerInvariant();
                modified = true;
            }

            string? nextWidth = parsed.GetOption("--layout-width");
            if (!string.IsNullOrWhiteSpace(nextWidth)) {
                ws.Manifest.LayoutWidth = nextWidth.Trim().ToLowerInvariant();
                modified = true;
            }

            string? nextAssets = parsed.GetOption("--assets-dir");
            if (!string.IsNullOrWhiteSpace(nextAssets)) {
                ws.Manifest.AssetsDir = PathGuardHelper.NormalizeRelativePath(nextAssets);
                modified = true;
            }

            if (modified) {
                WorkspaceController.SaveManifest(ws.MdsetPath, ws.Manifest);
            }

            return CliOutputHelper.WriteSuccess("ws.config", ws, new {
                updated = modified,
                title = ws.Manifest.Title,
                theme = ws.Manifest.Theme,
                layoutWidth = ws.Manifest.LayoutWidth,
                assetsDir = ws.Manifest.AssetsDir
            }, pretty);
        }

        if (action == "export-md") {
            WorkspaceOpenResult ws = OpenTargetWorkspace(parsed, out _);
            string? outPath = parsed.GetOption("--out", "-o");
            if (string.IsNullOrWhiteSpace(outPath)) {
                throw new ArgumentException("ws export-md 必须提供 --out <目标.md路径>。");
            }

            bool includeToc = !parsed.HasFlag("--no-toc");
            string? pageSel = parsed.GetOption("--page");
            SingleMarkdownExportResult res = WorkspaceExportHelper.ExportSingleMarkdown(ws, outPath, includeToc, pageSel);
            return CliOutputHelper.WriteSuccess("ws.export-md", ws, res, pretty, pathOnly, res.OutputPath);
        }

        if (action == "open") {
            WorkspaceOpenResult ws = OpenTargetWorkspace(parsed, out _);
            string? exePath = ResolveDesktopExecutablePath();
            if (string.IsNullOrWhiteSpace(exePath) || !File.Exists(exePath)) {
                throw new FileNotFoundException("未找到 MDSetStudio.exe，请设置 MDSET_STUDIO_EXE 环境变量或先发布桌面端。");
            }

            ProcessStartInfo psi = new() {
                FileName = exePath,
                UseShellExecute = true
            };
            psi.ArgumentList.Add(ws.MdsetPath);
            Process.Start(psi);

            return CliOutputHelper.WriteSuccess("ws.open", ws, new {
                launched = true,
                executable = exePath,
                mdsetPath = ws.MdsetPath
            }, pretty, pathOnly, ws.MdsetPath);
        }

        if (action == "info") {
            WorkspaceOpenResult ws = OpenTargetWorkspace(parsed, out string source);
            List<PageFlatEntry> flat = PageTreeHelper.FlattenPages(ws.RootDir, ws.Manifest);
            TocInspectResult? toc = ws.Manifest.Pages.Count > 0 ? TocSyncHelper.InspectToc(ws) : null;

            return CliOutputHelper.WriteSuccess("ws.info", ws, new {
                resolvedSource = source,
                projectId = ws.Manifest.ProjectId,
                title = ws.Manifest.Title,
                theme = ws.Manifest.Theme,
                layoutWidth = ws.Manifest.LayoutWidth,
                assetsDir = ws.Manifest.AssetsDir,
                assetsAbsoluteDir = PathGuardHelper.ResolveSafePath(ws.RootDir, ws.Manifest.AssetsDir),
                pageCount = flat.Count,
                unfiledPaths = ws.UnfiledPaths,
                toc
            }, pretty, pathOnly, ws.RootDir);
        }

        if (action == "health") {
            WorkspaceOpenResult ws = OpenTargetWorkspace(parsed, out _);
            WorkspaceHealthReport report = HealthScannerHelper.Scan(ws.RootDir, ws.Manifest);
            bool hasIssues = report.BrokenLinks.Count > 0 || report.MissingPages > 0 || report.OrphanAssets.Count > 0;
            int exitCode = parsed.HasFlag("--strict") && hasIssues
                ? CliOutputHelper.ExitPolicyOrValidationFailed
                : CliOutputHelper.ExitOk;

            return CliOutputHelper.WriteSuccess("ws.health", ws, new {
                healthy = !hasIssues,
                report
            }, pretty, exitCode: exitCode);
        }

        throw new ArgumentException($"未知 ws 子命令: {action}。支持: list, current, create, register, config, export-md, open, info, health。");
    }

    private static int HandlePageCommand(string action, ParsedCliArgs parsed, bool pretty, bool pathOnly) {
        WorkspaceOpenResult ws = OpenTargetWorkspace(parsed, out _);

        if (action == "list") {
            bool flatMode = parsed.HasFlag("--flat");
            List<object> unfiledDetails = new();
            for (int i = 0; i < ws.UnfiledPaths.Count; i++) {
                string rel = ws.UnfiledPaths[i];
                unfiledDetails.Add(new {
                    relativePath = rel,
                    absolutePath = PathGuardHelper.ResolveSafePath(ws.RootDir, rel)
                });
            }

            if (flatMode) {
                List<PageFlatEntry> flat = PageTreeHelper.FlattenPages(ws.RootDir, ws.Manifest);
                return CliOutputHelper.WriteSuccess("page.list", ws, new {
                    count = flat.Count,
                    pages = flat,
                    unfiled = unfiledDetails
                }, pretty);
            }

            List<PageTreeDetailNode> tree = PageTreeHelper.BuildDetailedTree(ws.RootDir, ws.Manifest);
            return CliOutputHelper.WriteSuccess("page.list", ws, new {
                count = PageTreeHelper.FlattenPages(ws.RootDir, ws.Manifest).Count,
                tree,
                unfiled = unfiledDetails
            }, pretty);
        }

        if (action == "path") {
            string selector = RequireTargetSelector(parsed, 2, "page path <pageId|title|relativePath>");
            PageLocationResult? loc = PageTreeHelper.FindNode(ws.Manifest.Pages, selector);
            if (loc == null) {
                throw new KeyNotFoundException($"未找到页面: {selector}");
            }

            string normPath = PathGuardHelper.NormalizeRelativePath(loc.Node.Path);
            string absPath = PathGuardHelper.ResolveSafePath(ws.RootDir, normPath);
            string tocPath = ws.Manifest.Pages.Count > 0 ? ws.Manifest.Pages[0].Path : normPath;
            bool isToc = ws.Manifest.Pages.Count > 0 && string.Equals(ws.Manifest.Pages[0].Id, loc.Node.Id, StringComparison.OrdinalIgnoreCase);
            List<BacklinkEntry> backlinks = HealthScannerHelper.FindBacklinks(ws.RootDir, ws.Manifest, normPath);

            return CliOutputHelper.WriteSuccess("page.path", ws, new {
                pageId = loc.Node.Id,
                title = loc.Node.Title,
                relativePath = normPath,
                absolutePath = absPath,
                exists = File.Exists(absPath),
                parentId = loc.ParentNode?.Id,
                depth = loc.Depth,
                isTocPage = isToc,
                linkFromToc = PageTreeHelper.ComputeRelativeLink(tocPath, normPath),
                assetsRelPrefix = PageTreeHelper.ComputeAssetsRelPrefix(normPath, ws.Manifest.AssetsDir),
                backlinks
            }, pretty, pathOnly, absPath);
        }

        if (action == "create") {
            string? title = parsed.GetOption("--title", "-t");
            if (string.IsNullOrWhiteSpace(title) && parsed.Positionals.Count >= 3) {
                title = parsed.Positionals[2];
            }

            if (string.IsNullOrWhiteSpace(title)) {
                throw new ArgumentException("page create 必须提供 --title <标题>（或位置参数标题）。");
            }

            string? initialMarkdown = null;
            string? fromFile = parsed.GetOption("--from-file");
            if (!string.IsNullOrWhiteSpace(fromFile)) {
                string fullSrc = Path.GetFullPath(fromFile);
                if (!File.Exists(fullSrc)) {
                    throw new FileNotFoundException($"--from-file 源文件不存在: {fullSrc}", fullSrc);
                }

                initialMarkdown = File.ReadAllText(fullSrc, Encoding.UTF8);
            }

            PageCreateRequest req = new() {
                Title = title,
                ParentTarget = parsed.GetOption("--parent", "-p"),
                AfterTarget = parsed.GetOption("--after"),
                RelativeFilePath = parsed.GetOption("--file", "-f"),
                Template = parsed.GetOption("--template") ?? "heading",
                InitialMarkdown = initialMarkdown
            };

            PageCreateResult created = PageTreeHelper.CreatePage(ws, req);
            bool tocSynced = MaybeSyncTocAfterMutation(ws, parsed);

            return CliOutputHelper.WriteSuccess("page.create", ws, new {
                created.PageId,
                created.Title,
                created.RelativePath,
                created.AbsolutePath,
                created.ParentId,
                created.Index,
                created.LinkFromToc,
                created.AssetsRelPrefix,
                created.CreatedNewFile,
                tocSynced
            }, pretty, pathOnly, created.AbsolutePath);
        }

        if (action == "rename") {
            string selector = RequireTargetSelector(parsed, 2, "page rename <target> --title <新标题>");
            string? newTitle = parsed.GetOption("--title", "-t");
            if (string.IsNullOrWhiteSpace(newTitle)) {
                throw new ArgumentException("page rename 必须提供 --title <新标题>。");
            }

            PageRenameResult renamed = PageTreeHelper.RenamePage(ws, selector, newTitle, parsed.HasFlag("--rename-file"));
            bool tocSynced = MaybeSyncTocAfterMutation(ws, parsed);

            return CliOutputHelper.WriteSuccess("page.rename", ws, new {
                renamed.PageId,
                renamed.OldTitle,
                renamed.NewTitle,
                renamed.OldRelativePath,
                renamed.NewRelativePath,
                renamed.AbsolutePath,
                renamed.RewrittenLinkFilesCount,
                tocSynced
            }, pretty, pathOnly, renamed.AbsolutePath);
        }

        if (action == "move") {
            string selector = RequireTargetSelector(parsed, 2, "page move <target> [--parent <id|root>] [--index <n>|--before <id>|--after <id>]");
            PageMoveResult moved = PageTreeHelper.MovePage(
                ws,
                selector,
                parsed.GetOption("--parent", "-p"),
                parsed.GetIntOption("--index"),
                parsed.GetOption("--before"),
                parsed.GetOption("--after"));
            bool tocSynced = MaybeSyncTocAfterMutation(ws, parsed);

            return CliOutputHelper.WriteSuccess("page.move", ws, new {
                moved.PageId,
                moved.Title,
                moved.RelativePath,
                moved.AbsolutePath,
                moved.NewParentId,
                moved.NewIndex,
                tocSynced
            }, pretty, pathOnly, moved.AbsolutePath);
        }

        if (action == "delete") {
            string selector = RequireTargetSelector(parsed, 2, "page delete <target> [--keep-file] [--recursive]");
            PageDeleteResult deleted = PageTreeHelper.DeletePage(
                ws,
                selector,
                keepFile: parsed.HasFlag("--keep-file"),
                recursive: parsed.HasFlag("--recursive"));
            bool tocSynced = MaybeSyncTocAfterMutation(ws, parsed);

            return CliOutputHelper.WriteSuccess("page.delete", ws, new {
                deleted.PageId,
                deleted.Title,
                deleted.RelativePath,
                deleted.DeletedPageCount,
                deleted.DeletedDiskFilesCount,
                deleted.KeptFiles,
                tocSynced
            }, pretty);
        }

        if (action == "adopt") {
            bool adoptAll = parsed.HasFlag("--all");
            string? singlePath = parsed.Positionals.Count >= 3 ? parsed.Positionals[2] : null;
            PageAdoptResult adopted = PageTreeHelper.AdoptUnfiledPages(
                ws,
                singlePath,
                adoptAll,
                parsed.GetOption("--parent", "-p"));
            bool tocSynced = adopted.AdoptedPages.Count > 0 && MaybeSyncTocAfterMutation(ws, parsed);

            return CliOutputHelper.WriteSuccess("page.adopt", ws, new {
                adoptedCount = adopted.AdoptedPages.Count,
                adoptedPages = adopted.AdoptedPages,
                skippedPaths = adopted.SkippedPaths,
                tocSynced
            }, pretty);
        }

        if (action == "import-dir") {
            string? fromDir = parsed.GetOption("--from");
            if (string.IsNullOrWhiteSpace(fromDir)) {
                throw new ArgumentException("page import-dir 必须提供 --from <源目录路径>。");
            }

            PageAdoptResult imported = PageTreeHelper.ImportDirectory(
                ws,
                fromDir,
                parsed.GetOption("--parent", "-p"),
                parsed.GetOption("--subdir"),
                nestedFolders: parsed.HasFlag("--nested-folders"));
            bool tocSynced = imported.AdoptedPages.Count > 0 && MaybeSyncTocAfterMutation(ws, parsed);

            return CliOutputHelper.WriteSuccess("page.import-dir", ws, new {
                importedCount = imported.AdoptedPages.Count,
                importedPages = imported.AdoptedPages,
                skippedPaths = imported.SkippedPaths,
                tocSynced
            }, pretty);
        }

        throw new ArgumentException($"未知 page 子命令: {action}。支持: list, path, create, rename, move, delete, adopt, import-dir。");
    }

    private static int HandleTocCommand(string action, ParsedCliArgs parsed, bool pretty, bool pathOnly) {
        WorkspaceOpenResult ws = OpenTargetWorkspace(parsed, out _);
        string? pageSelector = parsed.GetOption("--page");

        if (action == "inspect") {
            TocInspectResult inspected = TocSyncHelper.InspectToc(ws, pageSelector, includeSelf: parsed.HasFlag("--include-self"));
            return CliOutputHelper.WriteSuccess("toc.inspect", ws, inspected, pretty, pathOnly, inspected.TocAbsolutePath);
        }

        if (action == "sync") {
            TocSyncOptions opts = new() {
                TargetPageSelector = pageSelector,
                WithSummary = parsed.HasFlag("--with-summary"),
                WithHeadings = parsed.HasFlag("--with-headings"),
                IncludeSelf = parsed.HasFlag("--include-self"),
                MaxDepth = parsed.GetIntOption("--max-depth") ?? 6,
                CreateMarkersIfMissing = true
            };

            TocSyncResult synced = TocSyncHelper.SyncToc(ws, opts);
            return CliOutputHelper.WriteSuccess("toc.sync", ws, synced, pretty, pathOnly, synced.TocAbsolutePath);
        }

        if (action == "check") {
            TocInspectResult checkedRes = TocSyncHelper.InspectToc(ws, pageSelector, includeSelf: parsed.HasFlag("--include-self"));
            int exitCode = checkedRes.IsInSync ? CliOutputHelper.ExitOk : CliOutputHelper.ExitPolicyOrValidationFailed;
            return CliOutputHelper.WriteSuccess("toc.check", ws, checkedRes, pretty, exitCode: exitCode);
        }

        throw new ArgumentException($"未知 toc 子命令: {action}。支持: inspect, sync, check。");
    }

    private static int HandleAssetCommand(string action, ParsedCliArgs parsed, bool pretty, bool pathOnly) {
        WorkspaceOpenResult ws = OpenTargetWorkspace(parsed, out _);

        if (action == "add") {
            string localFile = RequireTargetSelector(parsed, 2, "asset add <localFilePath> [--from-page <target>] [--alt <text>]");
            string fullSrc = Path.GetFullPath(localFile);
            if (!File.Exists(fullSrc)) {
                throw new FileNotFoundException($"待入库本地文件不存在: {fullSrc}", fullSrc);
            }

            byte[] bytes = File.ReadAllBytes(fullSrc);
            string fileName = Path.GetFileName(fullSrc);
            SaveAssetResult saved = WorkspaceController.SaveAsset(ws.RootDir, ws.Manifest.AssetsDir, fileName, bytes);

            string fromPageRel = "pages/intro.md";
            string? fromPageSel = parsed.GetOption("--from-page");
            if (!string.IsNullOrWhiteSpace(fromPageSel)) {
                PageLocationResult? loc = PageTreeHelper.FindNode(ws.Manifest.Pages, fromPageSel);
                if (loc == null) {
                    throw new KeyNotFoundException($"--from-page 未找到页面: {fromPageSel}");
                }

                fromPageRel = loc.Node.Path;
            }
            else if (ws.Manifest.Pages.Count > 0) {
                fromPageRel = ws.Manifest.Pages[0].Path;
            }

            string linkFromPage = PageTreeHelper.ComputeRelativeLink(fromPageRel, saved.RelativePath);
            string alt = parsed.GetOption("--alt") ?? Path.GetFileNameWithoutExtension(fileName);
            string markdownSnippet = $"![{alt}]({linkFromPage})";

            return CliOutputHelper.WriteSuccess("asset.add", ws, new {
                saved.RelativePath,
                absolutePath = saved.FullPath,
                saved.PreviewUrl,
                saved.Bytes,
                fromPageRelativePath = fromPageRel,
                linkFromPage,
                markdownSnippet
            }, pretty, pathOnly, saved.FullPath);
        }

        if (action == "list") {
            List<WorkspaceAssetInfo> all = HealthScannerHelper.ListAssets(ws.RootDir, ws.Manifest);
            bool orphansOnly = parsed.HasFlag("--orphans-only");
            List<object> filtered = new();
            for (int i = 0; i < all.Count; i++) {
                if (orphansOnly && !all[i].IsOrphan) {
                    continue;
                }

                filtered.Add(new {
                    all[i].RelativePath,
                    absolutePath = PathGuardHelper.ResolveSafePath(ws.RootDir, all[i].RelativePath),
                    all[i].FileName,
                    all[i].Bytes,
                    all[i].IsOrphan
                });
            }

            return CliOutputHelper.WriteSuccess("asset.list", ws, new {
                count = filtered.Count,
                assets = filtered
            }, pretty);
        }

        if (action == "clean") {
            if (parsed.HasFlag("--dry-run")) {
                WorkspaceHealthReport report = HealthScannerHelper.Scan(ws.RootDir, ws.Manifest);
                return CliOutputHelper.WriteSuccess("asset.clean", ws, new {
                    dryRun = true,
                    wouldDeleteCount = report.OrphanAssets.Count,
                    orphanAssets = report.OrphanAssets
                }, pretty);
            }

            int deleted = HealthScannerHelper.CleanOrphanAssets(ws.RootDir, ws.Manifest);
            return CliOutputHelper.WriteSuccess("asset.clean", ws, new {
                dryRun = false,
                deletedCount = deleted
            }, pretty);
        }

        throw new ArgumentException($"未知 asset 子命令: {action}。支持: add, list, clean。");
    }

    private static int HandleCommentCommand(string action, ParsedCliArgs parsed, bool pretty) {
        WorkspaceOpenResult ws = OpenTargetWorkspace(parsed, out _);

        if (action == "list") {
            string? pageSel = parsed.GetOption("--page");
            string? pageId = null;
            if (!string.IsNullOrWhiteSpace(pageSel)) {
                PageLocationResult? loc = PageTreeHelper.FindNode(ws.Manifest.Pages, pageSel);
                if (loc == null) {
                    throw new KeyNotFoundException($"未找到页面: {pageSel}");
                }

                pageId = loc.Node.Id;
            }

            List<CommentThread> threads = WorkspaceController.LoadComments(ws.RootDir, pageId);
            if (parsed.HasFlag("--unresolved-only")) {
                threads = threads.Where(t => !t.Resolved).ToList();
            }

            return CliOutputHelper.WriteSuccess("comment.list", ws, new {
                count = threads.Count,
                threads
            }, pretty);
        }

        if (action == "add") {
            string? pageSel = parsed.GetOption("--page");
            string? quote = parsed.GetOption("--quote", "-q");
            string? content = parsed.GetOption("--content", "-c");
            if (string.IsNullOrWhiteSpace(pageSel) || string.IsNullOrWhiteSpace(quote) || string.IsNullOrWhiteSpace(content)) {
                throw new ArgumentException("comment add 必须提供 --page <页面> --quote <摘录文本> --content <批注正文>。");
            }

            PageLocationResult? loc = PageTreeHelper.FindNode(ws.Manifest.Pages, pageSel);
            if (loc == null) {
                throw new KeyNotFoundException($"未找到页面: {pageSel}");
            }

            string pageMd = WorkspaceController.ReadPage(ws.RootDir, loc.Node.Path);
            int idx = pageMd.IndexOf(quote, StringComparison.Ordinal);
            if (idx < 0) {
                idx = pageMd.IndexOf(quote, StringComparison.OrdinalIgnoreCase);
            }

            bool anchorMatched = idx >= 0;
            string prefix = string.Empty;
            string suffix = string.Empty;
            int fromOffset = 0;
            int toOffset = 0;

            if (anchorMatched) {
                int prefixStart = Math.Max(0, idx - 24);
                prefix = pageMd.Substring(prefixStart, idx - prefixStart);
                int afterEnd = idx + quote.Length;
                int suffixLen = Math.Min(24, pageMd.Length - afterEnd);
                suffix = suffixLen > 0 ? pageMd.Substring(afterEnd, suffixLen) : string.Empty;
                fromOffset = idx;
                toOffset = afterEnd;
            }

            string author = parsed.GetOption("--author") ?? "Agent";
            string threadId = "c-" + Guid.NewGuid().ToString("N").Substring(0, 8);
            string itemId = "ci-" + Guid.NewGuid().ToString("N").Substring(0, 8);

            CommentThread thread = new() {
                Id = threadId,
                PageId = loc.Node.Id,
                Resolved = false,
                Orphaned = !anchorMatched,
                Anchor = new CommentAnchor {
                    Quote = quote,
                    Prefix = prefix,
                    Suffix = suffix,
                    FromOffset = fromOffset,
                    ToOffset = toOffset
                },
                Items = new List<CommentItem> {
                    new() {
                        Id = itemId,
                        Author = author,
                        Content = content.Trim(),
                        CreatedAt = DateTimeOffset.Now.ToString("yyyy-MM-dd HH:mm:ss")
                    }
                }
            };

            List<CommentThread> pageThreads = WorkspaceController.LoadComments(ws.RootDir, loc.Node.Id);
            pageThreads.Add(thread);
            WorkspaceController.SaveComments(ws.RootDir, loc.Node.Id, pageThreads);

            return CliOutputHelper.WriteSuccess("comment.add", ws, new {
                anchorMatched,
                thread
            }, pretty);
        }

        if (action == "reply") {
            string? threadId = parsed.GetOption("--thread");
            string? content = parsed.GetOption("--content", "-c");
            if (string.IsNullOrWhiteSpace(threadId) || string.IsNullOrWhiteSpace(content)) {
                throw new ArgumentException("comment reply 必须提供 --thread <threadId> --content <回复正文>。");
            }

            List<CommentThread> allThreads = WorkspaceController.LoadComments(ws.RootDir, null);
            CommentThread? target = allThreads.FirstOrDefault(t => string.Equals(t.Id, threadId, StringComparison.OrdinalIgnoreCase));
            if (target == null) {
                throw new KeyNotFoundException($"未找到批注线程: {threadId}");
            }

            string author = parsed.GetOption("--author") ?? "Agent";
            List<CommentThread> pageThreads = WorkspaceController.LoadComments(ws.RootDir, target.PageId);
            CommentThread pageTarget = pageThreads.First(t => string.Equals(t.Id, target.Id, StringComparison.OrdinalIgnoreCase));
            pageTarget.Items.Add(new CommentItem {
                Id = "ci-" + Guid.NewGuid().ToString("N").Substring(0, 8),
                Author = author,
                Content = content.Trim(),
                CreatedAt = DateTimeOffset.Now.ToString("yyyy-MM-dd HH:mm:ss")
            });

            WorkspaceController.SaveComments(ws.RootDir, target.PageId, pageThreads);
            return CliOutputHelper.WriteSuccess("comment.reply", ws, new { thread = pageTarget }, pretty);
        }

        if (action == "resolve") {
            string? threadId = parsed.GetOption("--thread");
            if (string.IsNullOrWhiteSpace(threadId)) {
                throw new ArgumentException("comment resolve 必须提供 --thread <threadId>。");
            }

            List<CommentThread> allThreads = WorkspaceController.LoadComments(ws.RootDir, null);
            CommentThread? target = allThreads.FirstOrDefault(t => string.Equals(t.Id, threadId, StringComparison.OrdinalIgnoreCase));
            if (target == null) {
                throw new KeyNotFoundException($"未找到批注线程: {threadId}");
            }

            bool nextResolved = !parsed.HasFlag("--reopen");
            List<CommentThread> pageThreads = WorkspaceController.LoadComments(ws.RootDir, target.PageId);
            CommentThread pageTarget = pageThreads.First(t => string.Equals(t.Id, target.Id, StringComparison.OrdinalIgnoreCase));
            pageTarget.Resolved = nextResolved;
            WorkspaceController.SaveComments(ws.RootDir, target.PageId, pageThreads);

            return CliOutputHelper.WriteSuccess("comment.resolve", ws, new {
                threadId = pageTarget.Id,
                pageId = pageTarget.PageId,
                resolved = pageTarget.Resolved
            }, pretty);
        }

        throw new ArgumentException($"未知 comment 子命令: {action}。支持: list, add, reply, resolve。");
    }

    private static int HandleArchiveCommand(string action, ParsedCliArgs parsed, bool pretty, bool pathOnly) {
        if (action == "export") {
            WorkspaceOpenResult ws = OpenTargetWorkspace(parsed, out _);
            string? outPath = parsed.GetOption("--out", "-o");
            if (string.IsNullOrWhiteSpace(outPath)) {
                throw new ArgumentException("archive export 必须提供 --out <目标.mdset.zip路径>。");
            }

            ExportArchiveResult exported = ArchiveController.ExportArchive(ws.RootDir, ws.MdsetPath, new ExportArchiveOptions {
                TargetZipPath = outPath,
                ExcludeOrphanAssets = !parsed.HasFlag("--include-orphans"),
                Password = parsed.GetOption("--password")
            });

            return CliOutputHelper.WriteSuccess("archive.export", ws, exported, pretty, pathOnly, exported.OutputPath);
        }

        if (action == "restore") {
            string? inPath = parsed.GetOption("--in", "-i");
            string? dir = parsed.GetOption("--dir", "-d");
            if (string.IsNullOrWhiteSpace(inPath) || string.IsNullOrWhiteSpace(dir)) {
                throw new ArgumentException("archive restore 必须提供 --in <归档包路径> --dir <目标目录>。");
            }

            RestoreArchiveResult restored = ArchiveController.RestoreArchive(inPath, dir, parsed.GetOption("--password"));
            return CliOutputHelper.WriteSuccess("archive.restore", null, restored, pretty, pathOnly, restored.MdsetPath);
        }

        throw new ArgumentException($"未知 archive 子命令: {action}。支持: export, restore。");
    }

    private static int HandleHelp(ParsedCliArgs parsed, bool pretty) {
        if (parsed.HasFlag("--for-agent")) {
            string cheatsheet = """
MDSet Studio Agent Bridge CLI (mdset) — AI Agent Cheatsheet
Workflow:
  1. Locate/Create page via CLI -> get `absolutePath`, `linkFromToc`, `assetsRelPrefix`.
  2. Read/Edit/Write the pure `.md` file directly at `absolutePath` using native file tools.
  3. Sync Page 1 TOC & verify links: `mdset toc sync [--with-summary] && mdset ws health --strict`.

Workspace Resolution Order (anti-crosstalk):
  --workspace/-w <dir|file.mdset>  >  $env:MDSET_WORKSPACE  >  cwd upward (.vibe/Corpus/*.mdset | Assets/.vibe/Corpus/*.mdset)  >  MDSetStudio settings.json LastWorkspacePath
  Tip: pass `--require-local` to forbid falling back to global LastWorkspacePath in multi-project environments.

Commands (all return UTF-8 JSON `{ok, command, workspace, data}`; add `--path-only` for single path):
  ws list | current [--require-local] | create --dir <d> [--title <t>] [--quickstart|--preset vibe-corpus] [--with-toc] [--register-recent]
  ws register [<dir|mdset>] | config [--title <t>] [--theme <m>] [--layout-width <w>] [--assets-dir <a>]
  ws export-md --out <file.md> [--page <target>] [--no-toc] | open | info | health [--strict]
  page list [--flat]
  page path <id|title|relPath> [--path-only]
  page create --title <t> [--parent <id>] [--after <id>] [--file <rel>] [--from-file <src>] [--sync-toc|--no-sync-toc]
  page rename <target> --title <new> [--rename-file] [--sync-toc|--no-sync-toc]
  page move <target> [--parent <id|root>] [--index <n>|--before <id>|--after <id>] [--sync-toc|--no-sync-toc]
  page delete <target> [--keep-file] [--recursive] [--sync-toc|--no-sync-toc]
  page adopt [<relPath>|--all] [--parent <id>] [--sync-toc|--no-sync-toc]
  page import-dir --from <dir> [--parent <id>] [--subdir <name>] [--nested-folders] [--sync-toc|--no-sync-toc]
  toc inspect | sync [--with-summary] [--with-headings] [--include-self] [--max-depth <n>] | check
  asset add <localFile> [--from-page <target>] [--alt <text>]   (returns ready-to-paste `markdownSnippet`)
  asset list [--orphans-only] | clean [--dry-run]
  comment list [--page <target>] [--unresolved-only]
  comment add --page <target> --quote <text> --content <msg> [--author <name>]
  comment reply --thread <id> --content <msg> [--author <name>]
  comment resolve --thread <id> [--reopen]
  archive export --out <zip> [--password <p>] [--include-orphans]
  archive restore --in <zip> --dir <d> [--password <p>]

TOC Markers (Page 1):
  <!-- mdset:toc:start --> ... <!-- mdset:toc:end -->
  Prose outside markers is 100% preserved. If markers exist, page mutations auto-sync TOC unless `--no-sync-toc`.
Exit Codes: 0=OK, 2=InvalidArgs, 3=NotFound, 4=Policy/ValidationFailed, 1=RuntimeError.
""";
            Console.Out.WriteLine(cheatsheet.Trim());
            return CliOutputHelper.ExitOk;
        }

        return CliOutputHelper.WriteSuccess("help", null, new {
            name = "mdset",
            version = CliVersion,
            tip = "运行 'mdset help --for-agent' 获取面向 AI Agent 的极简指令速查。",
            domains = new[] { "ws", "page", "toc", "asset", "comment", "archive", "help" },
            globalOptions = new[] { "--workspace, -w <dir|mdset>", "--pretty", "--path-only", "--version, -v" }
        }, pretty);
    }

    private static WorkspaceOpenResult OpenTargetWorkspace(ParsedCliArgs parsed, out string resolvedSource) {
        string mdsetPath = WorkspaceDiscoveryHelper.ResolveWorkspaceMdsetPath(
            parsed.GetOption("--workspace", "-w"),
            Environment.GetEnvironmentVariable(EnvWorkspaceVar),
            out resolvedSource,
            requireLocal: parsed.HasFlag("--require-local"));
        string? warn = BuildFallbackWarning(resolvedSource);
        if (!string.IsNullOrEmpty(warn)) {
            Console.Error.WriteLine($"[WARN] {warn}");
        }

        return WorkspaceController.OpenProject(mdsetPath);
    }

    private static string? BuildFallbackWarning(string resolvedSource) {
        if (resolvedSource == "lastWorkspace" || resolvedSource == "recentWorkspace") {
            return "未传入 --workspace 且未在当前项目发现 .vibe/Corpus/*.mdset，已回退至全局桌面端最近工作区（可传 -w 或 --require-local 防串台）。";
        }

        return null;
    }

    private static bool MaybeSyncTocAfterMutation(WorkspaceOpenResult ws, ParsedCliArgs parsed) {
        if (parsed.HasFlag("--no-sync-toc") || ws.Manifest.Pages.Count == 0) {
            return false;
        }

        bool forceSync = parsed.HasFlag("--sync-toc");
        bool hasMarkers = TocSyncHelper.WorkspaceHasTocMarkers(ws);
        if (!forceSync && !hasMarkers) {
            return false;
        }

        TocSyncResult res = TocSyncHelper.SyncToc(ws, new TocSyncOptions {
            CreateMarkersIfMissing = forceSync,
            WithSummary = parsed.HasFlag("--with-summary"),
            WithHeadings = parsed.HasFlag("--with-headings"),
            IncludeSelf = parsed.HasFlag("--include-self")
        });
        return res.Updated || res.MarkersCreated;
    }

    private static string RequireTargetSelector(ParsedCliArgs parsed, int positionalIndex, string usageHint) {
        if (parsed.Positionals.Count <= positionalIndex || string.IsNullOrWhiteSpace(parsed.Positionals[positionalIndex])) {
            throw new ArgumentException($"缺少目标参数。用法: mdset {usageHint}");
        }

        return parsed.Positionals[positionalIndex];
    }

    private static string? ResolveDesktopExecutablePath() {
        string? envExe = Environment.GetEnvironmentVariable("MDSET_STUDIO_EXE");
        if (!string.IsNullOrWhiteSpace(envExe) && File.Exists(envExe)) {
            return Path.GetFullPath(envExe);
        }

        string baseDir = AppContext.BaseDirectory;
        string[] candidates = new[] {
            Path.Combine(baseDir, "MDSetStudio.exe"),
            Path.GetFullPath(Path.Combine(baseDir, "..", "MDSetStudio", "MDSetStudio.exe"))
        };

        for (int i = 0; i < candidates.Length; i++) {
            if (File.Exists(candidates[i])) {
                return candidates[i];
            }
        }

        return null;
    }
}
