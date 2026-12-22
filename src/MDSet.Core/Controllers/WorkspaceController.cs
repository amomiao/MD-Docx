using System.Text;
using System.Text.Json;
using MDSet.Core.Helpers;
using MDSet.Core.Models;

namespace MDSet.Core.Controllers;

/// <summary> 无状态工作区业务逻辑控制器：初始化、双向对账、正文与旁路批注读写、图片入库、速记落盘 </summary>
public static class WorkspaceController {
    private static readonly Encoding Utf8NoBom = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false);

    /// <summary> 在目标目录初始化标准 MDSet 工作区结构（*.mdset / pages / assets / meta） </summary>
    public static WorkspaceOpenResult CreateWorkspace(string targetDir, string title, string? initialMarkdown = null) {
        string fullRoot = Path.GetFullPath(targetDir);
        Directory.CreateDirectory(fullRoot);
        Directory.CreateDirectory(Path.Combine(fullRoot, "pages"));
        Directory.CreateDirectory(Path.Combine(fullRoot, "assets"));
        Directory.CreateDirectory(Path.Combine(fullRoot, "meta"));

        string safeTitle = string.IsNullOrWhiteSpace(title) ? "未命名文档集" : title.Trim();
        string slug = PathGuardHelper.BuildSafeSlug(safeTitle, "workspace");
        string mdsetPath = Path.Combine(fullRoot, slug + ".mdset");

        string introRelPath = "pages/intro.md";
        string introFull = PathGuardHelper.ResolveSafePath(fullRoot, introRelPath);
        string introContent = initialMarkdown ?? $"# {safeTitle}\n\n欢迎使用 **MDSet Studio**。每一页对应一个独立纯净的 `.md` 文件。\n";
        WriteTextAtomic(introFull, introContent);

        ProjectManifest manifest = new() {
            SchemaVersion = 1,
            ProjectId = Guid.NewGuid().ToString("N").Substring(0, 12),
            Title = safeTitle,
            Theme = "modern",
            LayoutWidth = "standard",
            AssetsDir = "assets",
            Pages = new List<PageNode> {
                new() {
                    Id = "p-intro",
                    Title = "概览",
                    Path = introRelPath,
                    Status = "ok"
                }
            }
        };

        SaveManifest(mdsetPath, manifest);

        string commentsFull = PathGuardHelper.ResolveSafePath(fullRoot, "meta/comments.json");
        if (!File.Exists(commentsFull)) {
            WriteTextAtomic(commentsFull, JsonSerializer.Serialize(new CommentsDocument(), WorkspaceJsonDefaults.Options));
        }

        return OpenProject(mdsetPath, isReadOnlyPreview: false);
    }

    /// <summary> 创建面向 VIBE 生态的标准语料库骨架（概览 TOC + 五大标准分类目录） </summary>
    public static WorkspaceOpenResult CreateVibeCorpusWorkspace(string targetDir, string? title = null) {
        string fullRoot = Path.GetFullPath(targetDir);
        Directory.CreateDirectory(fullRoot);
        Directory.CreateDirectory(Path.Combine(fullRoot, "pages"));
        Directory.CreateDirectory(Path.Combine(fullRoot, "assets"));
        Directory.CreateDirectory(Path.Combine(fullRoot, "meta"));

        string safeTitle = string.IsNullOrWhiteSpace(title) ? "项目语料库" : title.Trim();
        string slug = PathGuardHelper.BuildSafeSlug(safeTitle, "corpus");
        string mdsetPath = Path.Combine(fullRoot, slug + ".mdset");

        SavePage(fullRoot, "pages/00_概览.md", $"""
            # {safeTitle}

            本项目语料库由 **MDSet Studio** 统一管理，每一页均为独立纯净的 `.md` 文件，支持人类与 AI Agent 通过 `mdset` 命令行桥协作维护。

            ## 文档集目录

            <!-- mdset:toc:start -->
            <!-- mdset:toc:end -->
            """);

        SavePage(fullRoot, "pages/01_计划与设计.md", "# 计划与设计\n\n存放实施计划、架构设计与规格方案。\n");
        SavePage(fullRoot, "pages/02_调研与技术档案.md", "# 调研与技术档案\n\n存放技术选型调研、源码剖析与外部参考资料摘要。\n");
        SavePage(fullRoot, "pages/03_待办与交接.md", "# 待办与交接\n\n存放跨会话任务交接、待办事项与阶段检查清单。\n");
        SavePage(fullRoot, "pages/04_经验库.md", "# 经验库\n\n沉淀踩坑记录、最佳实践与可复用的经验备忘。\n");
        SavePage(fullRoot, "pages/05_开发日志与回执.md", "# 开发日志与回执\n\n归档阶段交付回执、验收报告与变更日志。\n");

        ProjectManifest manifest = new() {
            SchemaVersion = 1,
            ProjectId = Guid.NewGuid().ToString("N").Substring(0, 12),
            Title = safeTitle,
            Theme = "modern",
            LayoutWidth = "standard",
            AssetsDir = "assets",
            Pages = new List<PageNode> {
                new() { Id = "p-overview", Title = "概览", Path = "pages/00_概览.md", Status = "ok" },
                new() { Id = "p-plans", Title = "计划与设计", Path = "pages/01_计划与设计.md", Status = "ok" },
                new() { Id = "p-research", Title = "调研与技术档案", Path = "pages/02_调研与技术档案.md", Status = "ok" },
                new() { Id = "p-todo", Title = "待办与交接", Path = "pages/03_待办与交接.md", Status = "ok" },
                new() { Id = "p-exp", Title = "经验库", Path = "pages/04_经验库.md", Status = "ok" },
                new() { Id = "p-receipts", Title = "开发日志与回执", Path = "pages/05_开发日志与回执.md", Status = "ok" }
            }
        };

        SaveManifest(mdsetPath, manifest);

        string commentsFull = PathGuardHelper.ResolveSafePath(fullRoot, "meta/comments.json");
        if (!File.Exists(commentsFull)) {
            WriteTextAtomic(commentsFull, JsonSerializer.Serialize(new CommentsDocument(), WorkspaceJsonDefaults.Options));
        }

        WorkspaceOpenResult opened = OpenProject(mdsetPath, isReadOnlyPreview: false);
        TocSyncHelper.SyncToc(opened, new TocSyncOptions { CreateMarkersIfMissing = true });
        return opened;
    }

    /// <summary> 打开工作区并执行双向目录对账（标记 missing 节点 + 发现 pages/ 下未归档 .md） </summary>
    public static WorkspaceOpenResult OpenProject(string mdsetPath, bool isReadOnlyPreview = false, string? previewSourceArchive = null) {
        if (string.IsNullOrWhiteSpace(mdsetPath) || !File.Exists(mdsetPath)) {
            throw new FileNotFoundException("未找到指定的 .mdset 项目文件。", mdsetPath);
        }

        string fullMdsetPath = Path.GetFullPath(mdsetPath);
        string rootDir = Path.GetDirectoryName(fullMdsetPath)
            ?? throw new InvalidOperationException("无法解析工作区根目录。");

        string rawJson = File.ReadAllText(fullMdsetPath, Utf8NoBom);
        ProjectManifest manifest = JsonSerializer.Deserialize<ProjectManifest>(rawJson, WorkspaceJsonDefaults.Options)
            ?? throw new InvalidDataException("项目清单 JSON 解析为空。");

        manifest.AssetsDir = PathGuardHelper.NormalizeRelativePath(string.IsNullOrWhiteSpace(manifest.AssetsDir) ? "assets" : manifest.AssetsDir);
        manifest.Pages ??= new List<PageNode>();

        HashSet<string> registeredPaths = new(StringComparer.OrdinalIgnoreCase);
        ReconcileManifestNodes(manifest.Pages, rootDir, ref registeredPaths);

        List<string> unfiledList = new();
        string pagesDirFull = Path.Combine(rootDir, "pages");
        if (Directory.Exists(pagesDirFull)) {
            string[] diskMdFiles = Directory.GetFiles(pagesDirFull, "*.md", SearchOption.AllDirectories);
            for (int i = 0; i < diskMdFiles.Length; i++) {
                string rel = PathGuardHelper.ToRelativeSlashPath(rootDir, diskMdFiles[i]);
                if (!registeredPaths.Contains(rel)) {
                    unfiledList.Add(rel);
                }
            }
        }

        unfiledList.Sort(StringComparer.OrdinalIgnoreCase);

        return new WorkspaceOpenResult {
            RootDir = rootDir,
            MdsetPath = fullMdsetPath,
            Manifest = manifest,
            UnfiledPaths = unfiledList,
            IsReadOnlyPreview = isReadOnlyPreview,
            PreviewSourceArchive = previewSourceArchive
        };
    }

    /// <summary> 校验并保存项目清单 *.mdset（严禁写入任何绝对路径） </summary>
    public static void SaveManifest(string mdsetPath, ProjectManifest manifest) {
        if (string.IsNullOrWhiteSpace(mdsetPath)) {
            throw new ArgumentException("mdsetPath 不能为空。", nameof(mdsetPath));
        }

        manifest.AssetsDir = PathGuardHelper.NormalizeRelativePath(string.IsNullOrWhiteSpace(manifest.AssetsDir) ? "assets" : manifest.AssetsDir);
        manifest.Pages ??= new List<PageNode>();

        ProjectManifest cleanCopy = new() {
            SchemaVersion = manifest.SchemaVersion <= 0 ? 1 : manifest.SchemaVersion,
            ProjectId = string.IsNullOrWhiteSpace(manifest.ProjectId) ? Guid.NewGuid().ToString("N").Substring(0, 12) : manifest.ProjectId,
            Title = manifest.Title,
            Theme = manifest.Theme,
            LayoutWidth = manifest.LayoutWidth,
            AssetsDir = manifest.AssetsDir,
            Pages = CloneAndValidateNodes(manifest.Pages)
        };

        string json = JsonSerializer.Serialize(cleanCopy, WorkspaceJsonDefaults.Options);
        WriteTextAtomic(Path.GetFullPath(mdsetPath), json);
    }

    /// <summary> 读取页面纯文本 Markdown </summary>
    public static string ReadPage(string rootDir, string relativePath) {
        string full = PathGuardHelper.ResolveSafePath(rootDir, relativePath);
        if (!File.Exists(full)) {
            throw new FileNotFoundException($"页面文件不存在: {relativePath}", full);
        }

        return File.ReadAllText(full, Utf8NoBom);
    }

    /// <summary> 保存页面纯文本 Markdown（原子写入，无 BOM UTF-8） </summary>
    public static void SavePage(string rootDir, string relativePath, string markdown) {
        string full = PathGuardHelper.ResolveSafePath(rootDir, relativePath);
        string? parentDir = Path.GetDirectoryName(full);
        if (!string.IsNullOrEmpty(parentDir)) {
            Directory.CreateDirectory(parentDir);
        }

        WriteTextAtomic(full, markdown ?? string.Empty);
    }

    /// <summary> 删除工作区页面文件 </summary>
    public static bool DeletePageFile(string rootDir, string relativePath) {
        string full = PathGuardHelper.ResolveSafePath(rootDir, relativePath);
        if (!File.Exists(full)) {
            return false;
        }

        File.Delete(full);
        return true;
    }

    /// <summary> 将本地图片或粘贴截图写入 assets/{sha256_8}_{name}，自动去重防重名 </summary>
    public static SaveAssetResult SaveAsset(string rootDir, string assetsDir, string fileName, byte[] bytes) {
        if (bytes == null || bytes.Length == 0) {
            throw new ArgumentException("资产字节数组不能为空。", nameof(bytes));
        }

        string safeAssetsDir = PathGuardHelper.NormalizeRelativePath(string.IsNullOrWhiteSpace(assetsDir) ? "assets" : assetsDir);
        string hash8 = PathGuardHelper.ComputeShortSha256(bytes);
        string safeName = PathGuardHelper.SanitizeFileName(fileName, "image.png");
        if (!Path.HasExtension(safeName)) {
            safeName += ".png";
        }

        string finalFileName = $"{hash8}_{safeName}";
        string relPath = $"{safeAssetsDir}/{finalFileName}";
        string fullPath = PathGuardHelper.ResolveSafePath(rootDir, relPath);

        string? parent = Path.GetDirectoryName(fullPath);
        if (!string.IsNullOrEmpty(parent)) {
            Directory.CreateDirectory(parent);
        }

        if (!File.Exists(fullPath)) {
            WriteBytesAtomic(fullPath, bytes);
        }

        return new SaveAssetResult {
            RelativePath = relPath,
            PreviewUrl = $"mdset://{relPath}",
            FullPath = fullPath,
            Bytes = bytes.Length
        };
    }

    /// <summary> 加载指定页面的旁路批注线程（从 meta/comments.json 读取，绝不污染 .md） </summary>
    public static List<CommentThread> LoadComments(string rootDir, string? pageId = null) {
        CommentsDocument doc = ReadCommentsDocument(rootDir);
        if (string.IsNullOrWhiteSpace(pageId)) {
            return doc.Threads;
        }

        List<CommentThread> resultList = new();
        for (int i = 0; i < doc.Threads.Count; i++) {
            if (string.Equals(doc.Threads[i].PageId, pageId, StringComparison.Ordinal)) {
                resultList.Add(doc.Threads[i]);
            }
        }

        return resultList;
    }

    /// <summary> 保存指定页面的旁路批注线程（保留其他页面批注并原子更新 meta/comments.json） </summary>
    public static void SaveComments(string rootDir, string pageId, List<CommentThread> pageThreads) {
        CommentsDocument doc = ReadCommentsDocument(rootDir);
        List<CommentThread> mergedList = new();

        for (int i = 0; i < doc.Threads.Count; i++) {
            if (!string.Equals(doc.Threads[i].PageId, pageId, StringComparison.Ordinal)) {
                mergedList.Add(doc.Threads[i]);
            }
        }

        for (int i = 0; i < pageThreads.Count; i++) {
            CommentThread thread = pageThreads[i];
            thread.PageId = pageId;
            mergedList.Add(thread);
        }

        doc.Threads = mergedList;
        string full = PathGuardHelper.ResolveSafePath(rootDir, "meta/comments.json");
        string? parent = Path.GetDirectoryName(full);
        if (!string.IsNullOrEmpty(parent)) {
            Directory.CreateDirectory(parent);
        }

        WriteTextAtomic(full, JsonSerializer.Serialize(doc, WorkspaceJsonDefaults.Options));
    }

    /// <summary> 读取或保存本地视图状态（meta/workspace.local.json） </summary>
    public static WorkspaceLocalState LoadLocalState(string rootDir) {
        string full = PathGuardHelper.ResolveSafePath(rootDir, "meta/workspace.local.json");
        if (!File.Exists(full)) {
            return new WorkspaceLocalState();
        }

        try {
            string raw = File.ReadAllText(full, Utf8NoBom);
            return JsonSerializer.Deserialize<WorkspaceLocalState>(raw, WorkspaceJsonDefaults.Options) ?? new WorkspaceLocalState();
        }
        catch {
            return new WorkspaceLocalState();
        }
    }

    /// <summary> 保存本地视图状态（导出分发包时自动跳过） </summary>
    public static void SaveLocalState(string rootDir, WorkspaceLocalState state) {
        string full = PathGuardHelper.ResolveSafePath(rootDir, "meta/workspace.local.json");
        string? parent = Path.GetDirectoryName(full);
        if (!string.IsNullOrEmpty(parent)) {
            Directory.CreateDirectory(parent);
        }

        WriteTextAtomic(full, JsonSerializer.Serialize(state, WorkspaceJsonDefaults.Options));
    }

    /// <summary> 确保内置默认速记库（%LocalAppData%\MDSetStudio\QuickVault）就绪 </summary>
    public static WorkspaceOpenResult EnsureDefaultQuickVault(string? overrideVaultDir = null) {
        string vaultDir = string.IsNullOrWhiteSpace(overrideVaultDir)
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MDSetStudio", "QuickVault")
            : Path.GetFullPath(overrideVaultDir);

        Directory.CreateDirectory(vaultDir);
        string[] existingMdsets = Directory.GetFiles(vaultDir, "*.mdset", SearchOption.TopDirectoryOnly);
        if (existingMdsets.Length > 0) {
            return OpenProject(existingMdsets[0], isReadOnlyPreview: false);
        }

        return CreateWorkspace(
            vaultDir,
            "QuickVault 速记库",
            "# QuickVault 默认速记库\n\n当未打开其他文档集时，通过全局热键 `Alt+Shift+N` 捕获的速记内容会自动沉淀于此。\n"
        );
    }

    /// <summary> 确保原生 QuickStart 指南文档集就绪（作为默认内置 Readme 体验项目） </summary>
    public static WorkspaceOpenResult EnsureQuickStartWorkspace(string quickStartDir) {
        string dir = Path.GetFullPath(quickStartDir);
        Directory.CreateDirectory(dir);
        string[] existing = Directory.GetFiles(dir, "*.mdset", SearchOption.TopDirectoryOnly);
        if (existing.Length > 0) {
            return OpenProject(existing[0], isReadOnlyPreview: false);
        }

        Directory.CreateDirectory(Path.Combine(dir, "pages"));
        Directory.CreateDirectory(Path.Combine(dir, "assets"));
        Directory.CreateDirectory(Path.Combine(dir, "meta"));

        string svgBanner = """
            <svg xmlns="http://www.w3.org/2000/svg" width="720" height="190" viewBox="0 0 720 190">
              <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0B5CAB"/><stop offset="100%" stop-color="#3898F2"/></linearGradient></defs>
              <rect width="720" height="190" rx="12" fill="#F3F8FD" stroke="#B4D6FA"/>
              <rect x="28" y="34" width="122" height="122" rx="22" fill="url(#g)"/>
              <text x="89" y="109" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="44" font-weight="700" fill="#FFFFFF">M↓</text>
              <text x="180" y="78" font-family="Segoe UI, Microsoft YaHei UI, sans-serif" font-size="26" font-weight="700" fill="#0F548C">MDSet Studio · QuickStart</text>
              <text x="180" y="112" font-family="Segoe UI, Microsoft YaHei UI, sans-serif" font-size="14" fill="#485E4B">逻辑分页 · 样式内容分离 · 旁路批注零污染 · AES-256-GCM 加密分发包</text>
              <text x="180" y="142" font-family="Cascadia Code, Consolas, monospace" font-size="12.5" fill="#0F6CBD">*.mdset 工作区  |  pages/*.md 纯文本  |  assets/ 哈希托管  |  meta/comments.json</text>
            </svg>
            """;
        SaveAssetResult banner = SaveAsset(dir, "assets", "quickstart_banner.svg", Utf8NoBom.GetBytes(svgBanner));

        SavePage(dir, "pages/01_欢迎使用.md", $"""
            # 欢迎使用 MDSet Studio

            ![MDSet Studio 概览](../{banner.RelativePath})

            **MDSet Studio** 是一款融合现代 Microsoft Office（Fluent 2）与 VS Code 高频效用的纯净 Markdown 文件集桌面编辑器。

            > [!INFO]
            > 每一“页”对应磁盘上一个独立的 `.md` 纯文本文件，画布高度无限延伸，彻底告别 A4 物理断页。

            ## 核心特性速览

            - [x] **所见即所得与源码双引擎**：TipTap 实时排版 + CodeMirror 6 源码对照，复制正文自动携带纯净 Markdown 格式
            - [x] **仿 AFFiNE `/` 快捷插入**：在段首或空格后输入 `/` 即可快速插入跨页链接、表格、Callout、Mermaid 与公式，不抢焦点
            - [x] **旁路批注不污染正文**：划选文字即可添加批注，独立存于 `meta/comments.json`
            - [x] **系统托盘 + 速记小窗**：全局热键 `Alt+Shift+N` 瞬时弹出，双击小窗顶栏可折叠为迷你方形便签

            继续阅读：[快捷键与斜杠菜单](./02_快捷键与斜杠菜单.md) · [旁路批注与加密归档](./03_旁路批注与加密归档.md)
            """);

        SavePage(dir, "pages/02_快捷键与斜杠菜单.md", """
            # 快捷键与 `/` 快捷插入指南

            | 按键 | 功能说明 |
            | --- | --- |
            | `/` | 唤起不抢焦点的快捷插入与跨页链接菜单（继续打字即时过滤，无匹配自动消失） |
            | `Alt` | 轻按切换全界面小图标 2~3 字极简功能微标签 |
            | `Tab` | 在非输入/列表态弹出常用参数快捷设置面板（外观、栏宽、图标与字号） |
            | `Ctrl+F` / `Ctrl+H` | 呼出 Chrome 风格右上角悬浮查找 / 替换弹窗 |
            | `Alt+Q` / `Ctrl+Shift+P` | 唤起全局命令面板与页面快速跳转 |
            | `Alt+Shift+N` | 全局任意窗口瞬时唤起速记小窗（双击顶栏缩为迷你便签块） |
            | `Ctrl+S` | 立即保存当前页（默认亦开启 1.2s 自动保存） |

            > [!TIP]
            > 在 `文件 → 工作区目录与桌面设置` 中可自定义增量数据与缓存根目录，实现 APP 本体与用户内容彻底分离。
            """);

        SavePage(dir, "pages/03_旁路批注与加密归档.md", """
            # 旁路批注与加密分发包

            ## 1. 旁路批注（零正文污染）
            在所见即所得画布中划选任意一段文字，点击浮出的 **添加旁路批注**，右侧批注栏将自动打开并聚焦输入框。所有批注均保存于 `meta/comments.json`，磁盘 `.md` 始终保持 100% 纯净。

            ## 2. 加密归档分发（`*.mdset.zip`）
            点击右上角 **导出** 按钮，可一键剔除未引用的孤儿图片，并启用零依赖 `PBKDF2-SHA256 + AES-256-GCM` 认证加密打包分发。

            ```mermaid
            flowchart LR
              A[本地工作区 *.mdset] --> B[清理孤儿图]
              B --> C[AES-256-GCM 认证加密]
              C --> D[分发包 *.mdset.zip]
            ```
            """);

        ProjectManifest manifest = new() {
            SchemaVersion = 1,
            ProjectId = "quickstart-readme",
            Title = "QuickStart 使用指南",
            Theme = "modern",
            LayoutWidth = "standard",
            AssetsDir = "assets",
            Pages = new List<PageNode> {
                new() { Id = "qs-welcome", Title = "欢迎使用", Path = "pages/01_欢迎使用.md", Status = "ok" },
                new() { Id = "qs-shortcuts", Title = "快捷键与斜杠菜单", Path = "pages/02_快捷键与斜杠菜单.md", Status = "ok" },
                new() { Id = "qs-archive", Title = "旁路批注与加密归档", Path = "pages/03_旁路批注与加密归档.md", Status = "ok" }
            }
        };

        string mdsetPath = Path.Combine(dir, "QuickStart.mdset");
        SaveManifest(mdsetPath, manifest);

        SaveComments(dir, "qs-welcome", new List<CommentThread> {
            new() {
                Id = "qs-c-1",
                PageId = "qs-welcome",
                Anchor = new CommentAnchor {
                    Quote = "旁路批注不污染正文",
                    Prefix = "- [x] **",
                    Suffix = "**：划选文字即可添加批注",
                    FromOffset = 180,
                    ToOffset = 189
                },
                Resolved = false,
                Items = new List<CommentItem> {
                    new() {
                        Id = "qs-ci-1",
                        Author = "MDSet 指南",
                        Content = "这是一条示例旁路批注，点击它会自动定位到正文高亮处。",
                        CreatedAt = "QuickStart"
                    }
                }
            }
        });

        return OpenProject(mdsetPath, isReadOnlyPreview: false);
    }

    /// <summary> 执行速记小窗双模式落盘（今日追加 / 独立未归档草稿页） </summary>
    public static QuickNoteDeliveryResult DeliverQuickNote(
        string? currentRootDir,
        string? currentMdsetPath,
        QuickNoteDeliveryRequest request,
        string? overrideDefaultVaultDir = null) {
        if (string.IsNullOrWhiteSpace(request.Markdown)) {
            throw new ArgumentException("速记内容不能为空。", nameof(request));
        }

        bool useVault = request.UseDefaultVault || string.IsNullOrWhiteSpace(currentRootDir) || string.IsNullOrWhiteSpace(currentMdsetPath);
        string targetRoot;
        string targetMdset;

        if (useVault) {
            WorkspaceOpenResult vault = EnsureDefaultQuickVault(overrideDefaultVaultDir);
            targetRoot = vault.RootDir;
            targetMdset = vault.MdsetPath;
        }
        else {
            targetRoot = Path.GetFullPath(currentRootDir!);
            targetMdset = Path.GetFullPath(currentMdsetPath!);
        }

        DateTimeOffset now = request.Timestamp ?? DateTimeOffset.Now;
        string trimmedBody = request.Markdown.Trim();

        if (request.Strategy == E_QuickNoteStrategy.AppendDaily) {
            string dateStr = now.ToString("yyyy-MM-dd");
            string timeStr = now.ToString("HH:mm");
            string relPath = $"pages/quick-notes/{dateStr}.md";
            string fullPath = PathGuardHelper.ResolveSafePath(targetRoot, relPath);
            bool createdNew = !File.Exists(fullPath);

            StringBuilder sb = new();
            if (createdNew) {
                sb.Append($"# {dateStr} 速记\n\n");
            }
            else {
                string existing = File.ReadAllText(fullPath, Utf8NoBom).TrimEnd();
                sb.Append(existing);
                sb.Append("\n\n---\n\n");
            }

            sb.Append($"### {timeStr}\n\n");
            sb.Append(trimmedBody);
            sb.Append('\n');

            SavePage(targetRoot, relPath, sb.ToString());
            return new QuickNoteDeliveryResult {
                WorkspaceRoot = targetRoot,
                MdsetPath = targetMdset,
                RelativePath = relPath,
                CreatedNewFile = createdNew,
                AddedToDefaultVault = useVault
            };
        }
        else {
            string stamp = now.ToString("yyyyMMdd_HHmmss");
            string relPath = $"pages/note_{stamp}.md";
            string fullPath = PathGuardHelper.ResolveSafePath(targetRoot, relPath);
            int seq = 1;
            while (File.Exists(fullPath)) {
                relPath = $"pages/note_{stamp}_{seq}.md";
                fullPath = PathGuardHelper.ResolveSafePath(targetRoot, relPath);
                seq++;
            }

            SavePage(targetRoot, relPath, trimmedBody + "\n");
            return new QuickNoteDeliveryResult {
                WorkspaceRoot = targetRoot,
                MdsetPath = targetMdset,
                RelativePath = relPath,
                CreatedNewFile = true,
                AddedToDefaultVault = useVault
            };
        }
    }

    private static CommentsDocument ReadCommentsDocument(string rootDir) {
        string full = PathGuardHelper.ResolveSafePath(rootDir, "meta/comments.json");
        if (!File.Exists(full)) {
            return new CommentsDocument();
        }

        string raw = File.ReadAllText(full, Utf8NoBom);
        if (string.IsNullOrWhiteSpace(raw)) {
            return new CommentsDocument();
        }

        return JsonSerializer.Deserialize<CommentsDocument>(raw, WorkspaceJsonDefaults.Options) ?? new CommentsDocument();
    }

    private static void ReconcileManifestNodes(List<PageNode> nodes, string rootDir, ref HashSet<string> registeredPaths) {
        for (int i = 0; i < nodes.Count; i++) {
            PageNode node = nodes[i];
            string normPath = PathGuardHelper.NormalizeRelativePath(node.Path);
            node.Path = normPath;
            registeredPaths.Add(normPath);

            string full = PathGuardHelper.ResolveSafePath(rootDir, normPath);
            node.Status = File.Exists(full) ? "ok" : "missing";

            if (node.Children != null && node.Children.Count > 0) {
                ReconcileManifestNodes(node.Children, rootDir, ref registeredPaths);
            }
        }
    }

    private static List<PageNode> CloneAndValidateNodes(List<PageNode> nodes) {
        List<PageNode> list = new(nodes.Count);
        for (int i = 0; i < nodes.Count; i++) {
            PageNode src = nodes[i];
            PageNode clone = new() {
                Id = string.IsNullOrWhiteSpace(src.Id) ? "p-" + Guid.NewGuid().ToString("N").Substring(0, 8) : src.Id,
                Title = src.Title,
                Path = PathGuardHelper.NormalizeRelativePath(src.Path),
                Status = null,
                Children = src.Children != null && src.Children.Count > 0 ? CloneAndValidateNodes(src.Children) : null
            };
            list.Add(clone);
        }

        return list;
    }

    private static void WriteTextAtomic(string fullPath, string content) {
        byte[] bytes = Utf8NoBom.GetBytes(content);
        WriteBytesAtomic(fullPath, bytes);
    }

    private static void WriteBytesAtomic(string fullPath, byte[] bytes) {
        string? dir = Path.GetDirectoryName(fullPath);
        if (!string.IsNullOrEmpty(dir)) {
            Directory.CreateDirectory(dir);
        }

        string tempPath = fullPath + "." + Guid.NewGuid().ToString("N").Substring(0, 8) + ".tmp";
        try {
            File.WriteAllBytes(tempPath, bytes);
            File.Move(tempPath, fullPath, overwrite: true);
        }
        finally {
            if (File.Exists(tempPath)) {
                File.Delete(tempPath);
            }
        }
    }
}
