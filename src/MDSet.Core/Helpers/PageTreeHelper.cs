using System.Text;
using System.Text.RegularExpressions;
using MDSet.Core.Controllers;
using MDSet.Core.Models;

namespace MDSet.Core.Helpers;

/// <summary> 页面树结构增删改查、相对链接计算与纳管辅助工具 </summary>
public static partial class PageTreeHelper {
    private static readonly Regex InlineLinkRegex = CreateInlineLinkRegex();
    private static readonly Regex FirstH1Regex = CreateFirstH1Regex();

    /// <summary> 按 pageId、规范化相对路径、唯一文件名或唯一标题查找页面节点 </summary>
    public static PageLocationResult? FindNode(List<PageNode> roots, string selector) {
        if (roots == null || roots.Count == 0 || string.IsNullOrWhiteSpace(selector)) {
            return null;
        }

        string trimmed = selector.Trim();
        List<PageLocationResult> all = new();
        CollectLocations(roots, null, 0, all);

        // 1. 精确匹配 pageId
        for (int i = 0; i < all.Count; i++) {
            if (string.Equals(all[i].Node.Id, trimmed, StringComparison.OrdinalIgnoreCase)) {
                return all[i];
            }
        }

        // 2. 精确匹配相对路径（允许传入 \ 或 ./ 前缀）
        string normCandidate = trimmed.Replace('\\', '/');
        if (normCandidate.StartsWith("./", StringComparison.Ordinal)) {
            normCandidate = normCandidate.Substring(2);
        }

        for (int i = 0; i < all.Count; i++) {
            string nodePath = PathGuardHelper.NormalizeRelativePath(all[i].Node.Path);
            if (string.Equals(nodePath, normCandidate, StringComparison.OrdinalIgnoreCase)) {
                return all[i];
            }
        }

        // 3. 匹配文件名（仅当唯一匹配时返回，避免重名歧义）
        List<PageLocationResult> baseMatches = new();
        for (int i = 0; i < all.Count; i++) {
            string fileName = Path.GetFileName(all[i].Node.Path);
            if (string.Equals(fileName, normCandidate, StringComparison.OrdinalIgnoreCase)) {
                baseMatches.Add(all[i]);
            }
        }

        if (baseMatches.Count == 1) {
            return baseMatches[0];
        }

        // 4. 匹配页面标题（仅当唯一匹配时返回）
        List<PageLocationResult> titleMatches = new();
        for (int i = 0; i < all.Count; i++) {
            if (string.Equals(all[i].Node.Title.Trim(), trimmed, StringComparison.OrdinalIgnoreCase)) {
                titleMatches.Add(all[i]);
            }
        }

        if (titleMatches.Count == 1) {
            return titleMatches[0];
        }

        if (titleMatches.Count > 1) {
            throw new InvalidOperationException($"存在多个同名页面 \"{trimmed}\"，请改用 pageId 或相对路径精确定位。");
        }

        return null;
    }

    /// <summary> 计算从某页面相对路径指向另一工作区相对路径的标准 '/' 相对链接（同目录自动加 './'） </summary>
    public static string ComputeRelativeLink(string fromRelPath, string toRelPath) {
        string normFrom = PathGuardHelper.NormalizeRelativePath(fromRelPath);
        string normTo = PathGuardHelper.NormalizeRelativePath(toRelPath);

        string fromDir = GetSlashDirectory(normFrom);
        string[] fromParts = string.IsNullOrEmpty(fromDir)
            ? Array.Empty<string>()
            : fromDir.Split('/', StringSplitOptions.RemoveEmptyEntries);
        string[] toParts = normTo.Split('/', StringSplitOptions.RemoveEmptyEntries);

        int common = 0;
        int maxCommon = Math.Min(fromParts.Length, toParts.Length - 1);
        while (common < maxCommon && string.Equals(fromParts[common], toParts[common], StringComparison.OrdinalIgnoreCase)) {
            common++;
        }

        List<string> relParts = new();
        for (int i = common; i < fromParts.Length; i++) {
            relParts.Add("..");
        }

        for (int i = common; i < toParts.Length; i++) {
            relParts.Add(toParts[i]);
        }

        string joined = string.Join('/', relParts);
        if (!joined.StartsWith("../", StringComparison.Ordinal) && !joined.StartsWith("./", StringComparison.Ordinal)) {
            return "./" + joined;
        }

        return joined;
    }

    /// <summary> 计算某页面文件所在目录指向 assetsDir 的相对前缀（如 '../assets'） </summary>
    public static string ComputeAssetsRelPrefix(string pageRelPath, string assetsDir) {
        string normAssets = PathGuardHelper.NormalizeRelativePath(string.IsNullOrWhiteSpace(assetsDir) ? "assets" : assetsDir);
        string dummyAsset = normAssets + "/_placeholder.png";
        string rel = ComputeRelativeLink(pageRelPath, dummyAsset);
        int lastSlash = rel.LastIndexOf('/');
        return lastSlash > 0 ? rel.Substring(0, lastSlash) : normAssets;
    }

    /// <summary> 将清单页面树展开为扁平列表（含绝对路径、TOC 链接与资产前缀） </summary>
    public static List<PageFlatEntry> FlattenPages(string rootDir, ProjectManifest manifest) {
        List<PageFlatEntry> result = new();
        string tocPath = manifest.Pages.Count > 0 ? manifest.Pages[0].Path : "pages/intro.md";
        string tocId = manifest.Pages.Count > 0 ? manifest.Pages[0].Id : string.Empty;
        string assetsDir = string.IsNullOrWhiteSpace(manifest.AssetsDir) ? "assets" : manifest.AssetsDir;
        int order = 0;

        FlattenRecursive(manifest.Pages, rootDir, tocPath, tocId, assetsDir, null, 0, ref order, result);
        return result;
    }

    /// <summary> 构建包含绝对路径与链接提示的嵌套页面树详情 </summary>
    public static List<PageTreeDetailNode> BuildDetailedTree(string rootDir, ProjectManifest manifest) {
        string tocPath = manifest.Pages.Count > 0 ? manifest.Pages[0].Path : "pages/intro.md";
        string tocId = manifest.Pages.Count > 0 ? manifest.Pages[0].Id : string.Empty;
        string assetsDir = string.IsNullOrWhiteSpace(manifest.AssetsDir) ? "assets" : manifest.AssetsDir;

        return BuildDetailedRecursive(manifest.Pages, rootDir, tocPath, tocId, assetsDir, null, 0);
    }

    /// <summary> 在工作区中新建纯净 .md 页面并原子更新 *.mdset 清单 </summary>
    public static PageCreateResult CreatePage(WorkspaceOpenResult ws, PageCreateRequest req) {
        if (string.IsNullOrWhiteSpace(req.Title)) {
            throw new ArgumentException("页面标题不能为空。", nameof(req.Title));
        }

        string safeTitle = req.Title.Trim();
        List<PageNode> targetList = ws.Manifest.Pages;
        string? parentId = null;
        string defaultBaseDir = "pages";

        if (!string.IsNullOrWhiteSpace(req.ParentTarget)) {
            PageLocationResult? parentLoc = FindNode(ws.Manifest.Pages, req.ParentTarget);
            if (parentLoc == null) {
                throw new KeyNotFoundException($"未找到父页面: {req.ParentTarget}");
            }

            parentLoc.Node.Children ??= new List<PageNode>();
            targetList = parentLoc.Node.Children;
            parentId = parentLoc.Node.Id;
            string parentDir = GetSlashDirectory(PathGuardHelper.NormalizeRelativePath(parentLoc.Node.Path));
            if (!string.IsNullOrEmpty(parentDir)) {
                defaultBaseDir = parentDir;
            }
        }

        int insertIndex = targetList.Count;
        if (!string.IsNullOrWhiteSpace(req.AfterTarget)) {
            PageLocationResult? afterLoc = FindNode(ws.Manifest.Pages, req.AfterTarget);
            if (afterLoc == null) {
                throw new KeyNotFoundException($"未找到定位基准页面 (--after): {req.AfterTarget}");
            }

            if (string.IsNullOrWhiteSpace(req.ParentTarget)) {
                targetList = afterLoc.SiblingList;
                parentId = afterLoc.ParentNode?.Id;
                insertIndex = afterLoc.Index + 1;
            }
            else if (ReferenceEquals(afterLoc.SiblingList, targetList)) {
                insertIndex = afterLoc.Index + 1;
            }
            else {
                throw new InvalidOperationException("--after 目标页面与指定的 --parent 不在同一层级。");
            }
        }

        HashSet<string> existingPaths = CollectAllPaths(ws.Manifest.Pages);
        HashSet<string> existingIds = CollectAllIds(ws.Manifest.Pages);

        string relPath;
        if (!string.IsNullOrWhiteSpace(req.RelativeFilePath)) {
            string candidate = PathGuardHelper.NormalizeRelativePath(req.RelativeFilePath);
            if (!candidate.EndsWith(".md", StringComparison.OrdinalIgnoreCase)) {
                candidate += ".md";
            }

            if (existingPaths.Contains(candidate)) {
                throw new InvalidOperationException($"页面路径已在清单中注册: {candidate}");
            }

            relPath = candidate;
        }
        else {
            relPath = AllocateUniquePagePath(ws.RootDir, defaultBaseDir, safeTitle, existingPaths);
        }

        string pageId = AllocateUniquePageId(existingIds);
        string fullPath = PathGuardHelper.ResolveSafePath(ws.RootDir, relPath);
        bool createdNewFile = !File.Exists(fullPath);

        if (req.InitialMarkdown != null) {
            WorkspaceController.SavePage(ws.RootDir, relPath, req.InitialMarkdown);
        }
        else if (createdNewFile) {
            string skeleton = string.Equals(req.Template, "empty", StringComparison.OrdinalIgnoreCase)
                ? string.Empty
                : $"# {safeTitle}\n\n";
            WorkspaceController.SavePage(ws.RootDir, relPath, skeleton);
        }

        PageNode newNode = new() {
            Id = pageId,
            Title = safeTitle,
            Path = relPath,
            Status = "ok"
        };

        insertIndex = Math.Clamp(insertIndex, 0, targetList.Count);
        targetList.Insert(insertIndex, newNode);
        WorkspaceController.SaveManifest(ws.MdsetPath, ws.Manifest);

        string tocPath = ws.Manifest.Pages.Count > 0 ? ws.Manifest.Pages[0].Path : relPath;
        return new PageCreateResult {
            PageId = pageId,
            Title = safeTitle,
            RelativePath = relPath,
            AbsolutePath = fullPath,
            ParentId = parentId,
            Index = insertIndex,
            LinkFromToc = ComputeRelativeLink(tocPath, relPath),
            AssetsRelPrefix = ComputeAssetsRelPrefix(relPath, ws.Manifest.AssetsDir),
            CreatedNewFile = createdNewFile
        };
    }

    /// <summary> 重命名页面标题（可选同步重命名物理 .md 文件并自动修复工作区内相对引用） </summary>
    public static PageRenameResult RenamePage(WorkspaceOpenResult ws, string selector, string newTitle, bool renameFile) {
        if (string.IsNullOrWhiteSpace(newTitle)) {
            throw new ArgumentException("新标题不能为空。", nameof(newTitle));
        }

        PageLocationResult? loc = FindNode(ws.Manifest.Pages, selector);
        if (loc == null) {
            throw new KeyNotFoundException($"未找到目标页面: {selector}");
        }

        string trimmedTitle = newTitle.Trim();
        string oldTitle = loc.Node.Title;
        string oldRel = PathGuardHelper.NormalizeRelativePath(loc.Node.Path);
        string newRel = oldRel;
        int rewrittenFiles = 0;

        loc.Node.Title = trimmedTitle;

        if (renameFile) {
            HashSet<string> existingPaths = CollectAllPaths(ws.Manifest.Pages);
            existingPaths.Remove(oldRel);
            string dir = GetSlashDirectory(oldRel);
            if (string.IsNullOrEmpty(dir)) {
                dir = "pages";
            }

            string candidateRel = AllocateUniquePagePath(ws.RootDir, dir, trimmedTitle, existingPaths, ignoreExistingPath: oldRel);
            if (!string.Equals(candidateRel, oldRel, StringComparison.OrdinalIgnoreCase)) {
                string oldFull = PathGuardHelper.ResolveSafePath(ws.RootDir, oldRel);
                string newFull = PathGuardHelper.ResolveSafePath(ws.RootDir, candidateRel);
                string? newDir = Path.GetDirectoryName(newFull);
                if (!string.IsNullOrEmpty(newDir)) {
                    Directory.CreateDirectory(newDir);
                }

                if (File.Exists(oldFull)) {
                    File.Move(oldFull, newFull, overwrite: false);
                }

                loc.Node.Path = candidateRel;
                newRel = candidateRel;
                rewrittenFiles = RewriteRelativeLinksWorkspaceWide(ws.RootDir, oldRel, newRel);
            }
        }

        WorkspaceController.SaveManifest(ws.MdsetPath, ws.Manifest);

        return new PageRenameResult {
            PageId = loc.Node.Id,
            OldTitle = oldTitle,
            NewTitle = trimmedTitle,
            OldRelativePath = oldRel,
            NewRelativePath = newRel,
            AbsolutePath = PathGuardHelper.ResolveSafePath(ws.RootDir, newRel),
            RewrittenLinkFilesCount = rewrittenFiles
        };
    }

    /// <summary> 调整页面在 .mdset 树中的父节点与顺序位置（内置环路防护） </summary>
    public static PageMoveResult MovePage(
        WorkspaceOpenResult ws,
        string selector,
        string? parentTarget,
        int? targetIndex,
        string? beforeTarget,
        string? afterTarget) {
        PageLocationResult? loc = FindNode(ws.Manifest.Pages, selector);
        if (loc == null) {
            throw new KeyNotFoundException($"未找到目标页面: {selector}");
        }

        PageNode movingNode = loc.Node;
        List<PageNode> destinationList;
        string? nextParentId;

        if (!string.IsNullOrWhiteSpace(parentTarget)) {
            if (string.Equals(parentTarget.Trim(), "root", StringComparison.OrdinalIgnoreCase)) {
                destinationList = ws.Manifest.Pages;
                nextParentId = null;
            }
            else {
                PageLocationResult? parentLoc = FindNode(ws.Manifest.Pages, parentTarget);
                if (parentLoc == null) {
                    throw new KeyNotFoundException($"未找到目标父页面: {parentTarget}");
                }

                if (ReferenceEquals(parentLoc.Node, movingNode) || IsDescendant(movingNode, parentLoc.Node)) {
                    throw new InvalidOperationException("禁止将页面移动到自身或其子页面下。");
                }

                parentLoc.Node.Children ??= new List<PageNode>();
                destinationList = parentLoc.Node.Children;
                nextParentId = parentLoc.Node.Id;
            }
        }
        else if (!string.IsNullOrWhiteSpace(beforeTarget) || !string.IsNullOrWhiteSpace(afterTarget)) {
            string anchorSelector = !string.IsNullOrWhiteSpace(beforeTarget) ? beforeTarget! : afterTarget!;
            PageLocationResult? anchorLoc = FindNode(ws.Manifest.Pages, anchorSelector);
            if (anchorLoc == null) {
                throw new KeyNotFoundException($"未找到锚点页面: {anchorSelector}");
            }

            if (ReferenceEquals(anchorLoc.Node, movingNode) || IsDescendant(movingNode, anchorLoc.Node)) {
                throw new InvalidOperationException("禁止以自身或子页面作为移动锚点。");
            }

            destinationList = anchorLoc.SiblingList;
            nextParentId = anchorLoc.ParentNode?.Id;
        }
        else {
            destinationList = loc.SiblingList;
            nextParentId = loc.ParentNode?.Id;
        }

        // 先从原位置移除，再按锚点或索引插入
        loc.SiblingList.RemoveAt(loc.Index);

        int insertAt = destinationList.Count;
        if (!string.IsNullOrWhiteSpace(beforeTarget)) {
            int idx = FindDirectIndex(destinationList, beforeTarget);
            if (idx < 0) {
                throw new InvalidOperationException($"目标层级中不存在锚点页面 (--before): {beforeTarget}");
            }

            insertAt = idx;
        }
        else if (!string.IsNullOrWhiteSpace(afterTarget)) {
            int idx = FindDirectIndex(destinationList, afterTarget);
            if (idx < 0) {
                throw new InvalidOperationException($"目标层级中不存在锚点页面 (--after): {afterTarget}");
            }

            insertAt = idx + 1;
        }
        else if (targetIndex.HasValue) {
            insertAt = Math.Clamp(targetIndex.Value, 0, destinationList.Count);
        }

        destinationList.Insert(insertAt, movingNode);
        WorkspaceController.SaveManifest(ws.MdsetPath, ws.Manifest);

        return new PageMoveResult {
            PageId = movingNode.Id,
            Title = movingNode.Title,
            RelativePath = movingNode.Path,
            AbsolutePath = PathGuardHelper.ResolveSafePath(ws.RootDir, movingNode.Path),
            NewParentId = nextParentId,
            NewIndex = insertAt
        };
    }

    /// <summary> 从 .mdset 删除页面并按策略删除或保留磁盘 .md 文件 </summary>
    public static PageDeleteResult DeletePage(WorkspaceOpenResult ws, string selector, bool keepFile, bool recursive) {
        PageLocationResult? loc = FindNode(ws.Manifest.Pages, selector);
        if (loc == null) {
            throw new KeyNotFoundException($"未找到目标页面: {selector}");
        }

        if (loc.Node.Children != null && loc.Node.Children.Count > 0 && !recursive) {
            throw new InvalidOperationException($"页面 \"{loc.Node.Title}\" 包含 {loc.Node.Children.Count} 个子页面，请显式传入 --recursive 确认级联删除。");
        }

        List<PageNode> doomedNodes = new();
        CollectSubtreeNodes(loc.Node, doomedNodes);

        loc.SiblingList.RemoveAt(loc.Index);
        WorkspaceController.SaveManifest(ws.MdsetPath, ws.Manifest);

        int deletedFiles = 0;
        if (!keepFile) {
            HashSet<string> stillReferencedPaths = CollectAllPaths(ws.Manifest.Pages);
            for (int i = 0; i < doomedNodes.Count; i++) {
                string rel = PathGuardHelper.NormalizeRelativePath(doomedNodes[i].Path);
                if (!stillReferencedPaths.Contains(rel) && WorkspaceController.DeletePageFile(ws.RootDir, rel)) {
                    deletedFiles++;
                }
            }
        }

        return new PageDeleteResult {
            PageId = loc.Node.Id,
            Title = loc.Node.Title,
            RelativePath = loc.Node.Path,
            DeletedPageCount = doomedNodes.Count,
            DeletedDiskFilesCount = deletedFiles,
            KeptFiles = keepFile
        };
    }

    /// <summary> 将 pages/ 下未归档 .md 文件纳管进 *.mdset 清单 </summary>
    public static PageAdoptResult AdoptUnfiledPages(WorkspaceOpenResult ws, string? singleRelPath, bool adoptAll, string? parentTarget) {
        List<string> candidates = new();
        if (adoptAll) {
            candidates.AddRange(ws.UnfiledPaths);
        }
        else if (!string.IsNullOrWhiteSpace(singleRelPath)) {
            string norm = PathGuardHelper.NormalizeRelativePath(singleRelPath);
            candidates.Add(norm);
        }
        else {
            throw new ArgumentException("请指定待纳管的相对路径，或使用 --all 纳管全部未归档页面。");
        }

        List<PageNode> targetList = ws.Manifest.Pages;
        string? parentId = null;
        if (!string.IsNullOrWhiteSpace(parentTarget)) {
            PageLocationResult? parentLoc = FindNode(ws.Manifest.Pages, parentTarget);
            if (parentLoc == null) {
                throw new KeyNotFoundException($"未找到目标父页面: {parentTarget}");
            }

            parentLoc.Node.Children ??= new List<PageNode>();
            targetList = parentLoc.Node.Children;
            parentId = parentLoc.Node.Id;
        }

        HashSet<string> existingPaths = CollectAllPaths(ws.Manifest.Pages);
        HashSet<string> existingIds = CollectAllIds(ws.Manifest.Pages);
        PageAdoptResult result = new();

        string tocPath = ws.Manifest.Pages.Count > 0 ? ws.Manifest.Pages[0].Path : "pages/intro.md";

        for (int i = 0; i < candidates.Count; i++) {
            string rel = PathGuardHelper.NormalizeRelativePath(candidates[i]);
            string full = PathGuardHelper.ResolveSafePath(ws.RootDir, rel);
            if (!File.Exists(full) || existingPaths.Contains(rel)) {
                result.SkippedPaths.Add(rel);
                continue;
            }

            string content = File.ReadAllText(full, Encoding.UTF8);
            string title = ExtractTitleFromMarkdown(content, Path.GetFileNameWithoutExtension(rel));
            string id = AllocateUniquePageId(existingIds);

            PageNode node = new() {
                Id = id,
                Title = title,
                Path = rel,
                Status = "ok"
            };

            targetList.Add(node);
            existingPaths.Add(rel);
            existingIds.Add(id);

            result.AdoptedPages.Add(new PageCreateResult {
                PageId = id,
                Title = title,
                RelativePath = rel,
                AbsolutePath = full,
                ParentId = parentId,
                Index = targetList.Count - 1,
                LinkFromToc = ComputeRelativeLink(tocPath, rel),
                AssetsRelPrefix = ComputeAssetsRelPrefix(rel, ws.Manifest.AssetsDir),
                CreatedNewFile = false
            });
        }

        if (result.AdoptedPages.Count > 0) {
            WorkspaceController.SaveManifest(ws.MdsetPath, ws.Manifest);
        }

        return result;
    }

    /// <summary> 将外部目录中的 Markdown 文件保结构批量导入工作区 pages/&lt;subdir&gt;/ 并注册至 *.mdset（严禁触碰 .git，可选按子目录自动嵌套建树） </summary>
    public static PageAdoptResult ImportDirectory(
        WorkspaceOpenResult ws,
        string sourceDir,
        string? parentTarget = null,
        string? targetSubdir = null,
        bool nestedFolders = false) {
        if (string.IsNullOrWhiteSpace(sourceDir)) {
            throw new ArgumentException("导入源目录不能为空。", nameof(sourceDir));
        }

        string fullSource = Path.GetFullPath(sourceDir.Trim());
        if (!Directory.Exists(fullSource)) {
            throw new DirectoryNotFoundException($"导入源目录不存在: {fullSource}");
        }

        List<PageNode> rootTargetList = ws.Manifest.Pages;
        string? rootParentId = null;
        if (!string.IsNullOrWhiteSpace(parentTarget)) {
            PageLocationResult? parentLoc = FindNode(ws.Manifest.Pages, parentTarget);
            if (parentLoc == null) {
                throw new KeyNotFoundException($"未找到目标父页面: {parentTarget}");
            }

            parentLoc.Node.Children ??= new List<PageNode>();
            rootTargetList = parentLoc.Node.Children;
            rootParentId = parentLoc.Node.Id;
        }

        string baseSubdirName = string.IsNullOrWhiteSpace(targetSubdir)
            ? PathGuardHelper.BuildSafeSlug(Path.GetFileName(fullSource.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)), "imported")
            : PathGuardHelper.NormalizeRelativePath(targetSubdir);
        string destBaseRel = baseSubdirName.StartsWith("pages/", StringComparison.OrdinalIgnoreCase)
            ? baseSubdirName
            : $"pages/{baseSubdirName}";

        HashSet<string> existingPaths = CollectAllPaths(ws.Manifest.Pages);
        HashSet<string> existingIds = CollectAllIds(ws.Manifest.Pages);
        Dictionary<string, PageNode> folderNodeMap = new(StringComparer.OrdinalIgnoreCase);
        PageAdoptResult result = new();
        string tocPath = ws.Manifest.Pages.Count > 0 ? ws.Manifest.Pages[0].Path : "pages/intro.md";

        string[] mdFiles = Directory.GetFiles(fullSource, "*.md", SearchOption.AllDirectories);
        Array.Sort(mdFiles, StringComparer.OrdinalIgnoreCase);

        for (int i = 0; i < mdFiles.Length; i++) {
            string srcFile = mdFiles[i];
            string relFromSrc = Path.GetRelativePath(fullSource, srcFile).Replace('\\', '/');
            if (IsSkippedImportPath(relFromSrc)) {
                result.SkippedPaths.Add(relFromSrc);
                continue;
            }

            string destRel = PathGuardHelper.NormalizeRelativePath($"{destBaseRel}/{relFromSrc}");
            if (existingPaths.Contains(destRel)) {
                result.SkippedPaths.Add(destRel);
                continue;
            }

            List<PageNode> targetList = rootTargetList;
            string? effectiveParentId = rootParentId;

            if (nestedFolders) {
                string subFolderRel = GetSlashDirectory(relFromSrc);
                if (!string.IsNullOrEmpty(subFolderRel)) {
                    PageNode folderNode = EnsureNestedFolderNodes(
                        ws,
                        subFolderRel,
                        destBaseRel,
                        rootTargetList,
                        folderNodeMap,
                        existingPaths,
                        existingIds);
                    folderNode.Children ??= new List<PageNode>();
                    targetList = folderNode.Children;
                    effectiveParentId = folderNode.Id;
                }
            }

            string content = File.ReadAllText(srcFile, Encoding.UTF8);
            WorkspaceController.SavePage(ws.RootDir, destRel, content);
            string fullDest = PathGuardHelper.ResolveSafePath(ws.RootDir, destRel);

            string title = ExtractTitleFromMarkdown(content, Path.GetFileNameWithoutExtension(srcFile));
            string id = AllocateUniquePageId(existingIds);

            PageNode node = new() {
                Id = id,
                Title = title,
                Path = destRel,
                Status = "ok"
            };

            targetList.Add(node);
            existingPaths.Add(destRel);
            existingIds.Add(id);

            result.AdoptedPages.Add(new PageCreateResult {
                PageId = id,
                Title = title,
                RelativePath = destRel,
                AbsolutePath = fullDest,
                ParentId = effectiveParentId,
                Index = targetList.Count - 1,
                LinkFromToc = ComputeRelativeLink(tocPath, destRel),
                AssetsRelPrefix = ComputeAssetsRelPrefix(destRel, ws.Manifest.AssetsDir),
                CreatedNewFile = true
            });
        }

        if (result.AdoptedPages.Count > 0) {
            WorkspaceController.SaveManifest(ws.MdsetPath, ws.Manifest);
        }

        return result;
    }

    private static PageNode EnsureNestedFolderNodes(
        WorkspaceOpenResult ws,
        string subFolderRel,
        string destBaseRel,
        List<PageNode> rootTargetList,
        Dictionary<string, PageNode> folderNodeMap,
        HashSet<string> existingPaths,
        HashSet<string> existingIds) {
        string[] segments = subFolderRel.Split('/', StringSplitOptions.RemoveEmptyEntries);
        List<PageNode> currentList = rootTargetList;
        string accumKey = string.Empty;
        PageNode? currentFolder = null;

        for (int s = 0; s < segments.Length; s++) {
            string seg = segments[s];
            accumKey = string.IsNullOrEmpty(accumKey) ? seg : $"{accumKey}/{seg}";

            if (!folderNodeMap.TryGetValue(accumKey, out PageNode? found)) {
                string folderIndexRel = PathGuardHelper.NormalizeRelativePath($"{destBaseRel}/{accumKey}/_index.md");
                if (!existingPaths.Contains(folderIndexRel)) {
                    WorkspaceController.SavePage(ws.RootDir, folderIndexRel, $"# {seg}\n\n目录分类节点：`{accumKey}`。\n");
                    existingPaths.Add(folderIndexRel);
                }

                string folderId = AllocateUniquePageId(existingIds);
                existingIds.Add(folderId);
                found = new PageNode {
                    Id = folderId,
                    Title = seg,
                    Path = folderIndexRel,
                    Status = "ok",
                    Children = new List<PageNode>()
                };
                currentList.Add(found);
                folderNodeMap[accumKey] = found;
            }

            found.Children ??= new List<PageNode>();
            currentList = found.Children;
            currentFolder = found;
        }

        return currentFolder!;
    }

    private static bool IsSkippedImportPath(string relSlashPath) {
        string[] segs = relSlashPath.Split('/', StringSplitOptions.RemoveEmptyEntries);
        for (int i = 0; i < segs.Length; i++) {
            if (segs[i].Equals(".git", StringComparison.OrdinalIgnoreCase)
                || segs[i].Equals("node_modules", StringComparison.OrdinalIgnoreCase)
                || segs[i].Equals("bin", StringComparison.OrdinalIgnoreCase)
                || segs[i].Equals("obj", StringComparison.OrdinalIgnoreCase)) {
                return true;
            }
        }

        return false;
    }

    private static string ExtractTitleFromMarkdown(string markdown, string fallback) {
        Match m = FirstH1Regex.Match(markdown ?? string.Empty);
        if (m.Success) {
            string candidate = m.Groups["title"].Value.Trim();
            if (!string.IsNullOrWhiteSpace(candidate)) {
                return candidate;
            }
        }

        return string.IsNullOrWhiteSpace(fallback) ? "未命名页面" : fallback;
    }

    private static int RewriteRelativeLinksWorkspaceWide(string rootDir, string oldRelPath, string newRelPath) {
        string pagesFull = PathGuardHelper.ResolveSafePath(rootDir, "pages");
        if (!Directory.Exists(pagesFull)) {
            return 0;
        }

        string[] mdFiles = Directory.GetFiles(pagesFull, "*.md", SearchOption.AllDirectories);
        int updatedFiles = 0;

        for (int i = 0; i < mdFiles.Length; i++) {
            string currentRel = PathGuardHelper.ToRelativeSlashPath(rootDir, mdFiles[i]);
            string content = File.ReadAllText(mdFiles[i], Encoding.UTF8);
            bool modified = false;

            string nextContent = InlineLinkRegex.Replace(content, match => {
                string rawTarget = match.Groups["target"].Value.Trim();
                string urlPart = rawTarget;
                string suffixPart = string.Empty;

                int hashIdx = rawTarget.IndexOf('#');
                if (hashIdx >= 0) {
                    urlPart = rawTarget.Substring(0, hashIdx);
                    suffixPart = rawTarget.Substring(hashIdx);
                }

                if (string.IsNullOrWhiteSpace(urlPart)
                    || urlPart.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
                    || urlPart.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
                    || urlPart.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase)
                    || urlPart.StartsWith("data:", StringComparison.OrdinalIgnoreCase)) {
                    return match.Value;
                }

                if (PathGuardHelper.TryResolveRelativeLink(rootDir, currentRel, urlPart, out string resolved)
                    && string.Equals(resolved, oldRelPath, StringComparison.OrdinalIgnoreCase)) {
                    string updatedRelLink = ComputeRelativeLink(currentRel, newRelPath);
                    modified = true;
                    return $"{match.Groups["bang"].Value}[{match.Groups["label"].Value}]({updatedRelLink}{suffixPart})";
                }

                return match.Value;
            });

            if (modified) {
                WorkspaceController.SavePage(rootDir, currentRel, nextContent);
                updatedFiles++;
            }
        }

        return updatedFiles;
    }

    private static void FlattenRecursive(
        List<PageNode>? nodes,
        string rootDir,
        string tocPath,
        string tocId,
        string assetsDir,
        string? parentId,
        int depth,
        ref int order,
        List<PageFlatEntry> output) {
        if (nodes == null) {
            return;
        }

        for (int i = 0; i < nodes.Count; i++) {
            PageNode node = nodes[i];
            string normPath = PathGuardHelper.NormalizeRelativePath(node.Path);
            string fullPath = PathGuardHelper.ResolveSafePath(rootDir, normPath);
            bool isToc = string.Equals(node.Id, tocId, StringComparison.OrdinalIgnoreCase);

            output.Add(new PageFlatEntry {
                PageId = node.Id,
                Title = node.Title,
                RelativePath = normPath,
                AbsolutePath = fullPath,
                ParentId = parentId,
                Depth = depth,
                OrderIndex = order++,
                Status = string.IsNullOrWhiteSpace(node.Status) ? (File.Exists(fullPath) ? "ok" : "missing") : node.Status,
                IsTocPage = isToc,
                LinkFromToc = ComputeRelativeLink(tocPath, normPath),
                AssetsRelPrefix = ComputeAssetsRelPrefix(normPath, assetsDir),
                ChildCount = node.Children?.Count ?? 0
            });

            if (node.Children != null && node.Children.Count > 0) {
                FlattenRecursive(node.Children, rootDir, tocPath, tocId, assetsDir, node.Id, depth + 1, ref order, output);
            }
        }
    }

    private static List<PageTreeDetailNode> BuildDetailedRecursive(
        List<PageNode>? nodes,
        string rootDir,
        string tocPath,
        string tocId,
        string assetsDir,
        string? parentId,
        int depth) {
        List<PageTreeDetailNode> list = new();
        if (nodes == null) {
            return list;
        }

        for (int i = 0; i < nodes.Count; i++) {
            PageNode node = nodes[i];
            string normPath = PathGuardHelper.NormalizeRelativePath(node.Path);
            string fullPath = PathGuardHelper.ResolveSafePath(rootDir, normPath);

            PageTreeDetailNode detail = new() {
                PageId = node.Id,
                Title = node.Title,
                RelativePath = normPath,
                AbsolutePath = fullPath,
                ParentId = parentId,
                Depth = depth,
                Status = string.IsNullOrWhiteSpace(node.Status) ? (File.Exists(fullPath) ? "ok" : "missing") : node.Status,
                IsTocPage = string.Equals(node.Id, tocId, StringComparison.OrdinalIgnoreCase),
                LinkFromToc = ComputeRelativeLink(tocPath, normPath),
                AssetsRelPrefix = ComputeAssetsRelPrefix(normPath, assetsDir),
                Children = BuildDetailedRecursive(node.Children, rootDir, tocPath, tocId, assetsDir, node.Id, depth + 1)
            };

            list.Add(detail);
        }

        return list;
    }

    private static void CollectLocations(List<PageNode>? nodes, PageNode? parent, int depth, List<PageLocationResult> output) {
        if (nodes == null) {
            return;
        }

        for (int i = 0; i < nodes.Count; i++) {
            output.Add(new PageLocationResult {
                Node = nodes[i],
                ParentNode = parent,
                SiblingList = nodes,
                Index = i,
                Depth = depth
            });

            if (nodes[i].Children != null && nodes[i].Children!.Count > 0) {
                CollectLocations(nodes[i].Children, nodes[i], depth + 1, output);
            }
        }
    }

    private static HashSet<string> CollectAllPaths(List<PageNode>? nodes) {
        HashSet<string> set = new(StringComparer.OrdinalIgnoreCase);
        CollectAllPathsRecursive(nodes, set);
        return set;
    }

    private static void CollectAllPathsRecursive(List<PageNode>? nodes, HashSet<string> set) {
        if (nodes == null) {
            return;
        }

        for (int i = 0; i < nodes.Count; i++) {
            set.Add(PathGuardHelper.NormalizeRelativePath(nodes[i].Path));
            if (nodes[i].Children != null && nodes[i].Children!.Count > 0) {
                CollectAllPathsRecursive(nodes[i].Children, set);
            }
        }
    }

    private static HashSet<string> CollectAllIds(List<PageNode>? nodes) {
        HashSet<string> set = new(StringComparer.OrdinalIgnoreCase);
        CollectAllIdsRecursive(nodes, set);
        return set;
    }

    private static void CollectAllIdsRecursive(List<PageNode>? nodes, HashSet<string> set) {
        if (nodes == null) {
            return;
        }

        for (int i = 0; i < nodes.Count; i++) {
            set.Add(nodes[i].Id);
            if (nodes[i].Children != null && nodes[i].Children!.Count > 0) {
                CollectAllIdsRecursive(nodes[i].Children, set);
            }
        }
    }

    private static string AllocateUniquePagePath(
        string rootDir,
        string dirRel,
        string title,
        HashSet<string> existingPaths,
        string? ignoreExistingPath = null) {
        string slug = PathGuardHelper.BuildSafeSlug(title, "page");
        string normDir = PathGuardHelper.NormalizeRelativePath(string.IsNullOrWhiteSpace(dirRel) ? "pages" : dirRel);

        for (int suffix = 1; suffix < 9999; suffix++) {
            string fileName = suffix == 1 ? $"{slug}.md" : $"{slug}-{suffix}.md";
            string rel = $"{normDir}/{fileName}";
            string full = PathGuardHelper.ResolveSafePath(rootDir, rel);

            bool isSameAsIgnored = !string.IsNullOrEmpty(ignoreExistingPath)
                && string.Equals(rel, ignoreExistingPath, StringComparison.OrdinalIgnoreCase);
            if (isSameAsIgnored) {
                return rel;
            }

            if (!existingPaths.Contains(rel) && !File.Exists(full)) {
                return rel;
            }
        }

        return $"{normDir}/{slug}-{Guid.NewGuid().ToString("N").Substring(0, 6)}.md";
    }

    private static string AllocateUniquePageId(HashSet<string> existingIds) {
        for (int i = 0; i < 64; i++) {
            string id = "p-" + Guid.NewGuid().ToString("N").Substring(0, 8);
            if (!existingIds.Contains(id)) {
                return id;
            }
        }

        return "p-" + Guid.NewGuid().ToString("N");
    }

    private static bool IsDescendant(PageNode root, PageNode target) {
        if (root.Children == null || root.Children.Count == 0) {
            return false;
        }

        for (int i = 0; i < root.Children.Count; i++) {
            if (ReferenceEquals(root.Children[i], target) || IsDescendant(root.Children[i], target)) {
                return true;
            }
        }

        return false;
    }

    private static int FindDirectIndex(List<PageNode> siblingList, string selector) {
        string trimmed = selector.Trim();
        for (int i = 0; i < siblingList.Count; i++) {
            PageNode n = siblingList[i];
            if (string.Equals(n.Id, trimmed, StringComparison.OrdinalIgnoreCase)
                || string.Equals(n.Path, trimmed.Replace('\\', '/'), StringComparison.OrdinalIgnoreCase)
                || string.Equals(n.Title, trimmed, StringComparison.OrdinalIgnoreCase)) {
                return i;
            }
        }

        return -1;
    }

    private static void CollectSubtreeNodes(PageNode root, List<PageNode> list) {
        list.Add(root);
        if (root.Children == null) {
            return;
        }

        for (int i = 0; i < root.Children.Count; i++) {
            CollectSubtreeNodes(root.Children[i], list);
        }
    }

    private static string GetSlashDirectory(string normalizedRelPath) {
        int idx = normalizedRelPath.LastIndexOf('/');
        return idx > 0 ? normalizedRelPath.Substring(0, idx) : string.Empty;
    }

    [GeneratedRegex(@"(?<bang>!?)\[(?<label>[^\]]*)\]\((?<target>[^)\r\n]+)\)", RegexOptions.Compiled)]
    private static partial Regex CreateInlineLinkRegex();

    [GeneratedRegex(@"^\s*#\s+(?<title>.+?)\s*$", RegexOptions.Multiline | RegexOptions.Compiled)]
    private static partial Regex CreateFirstH1Regex();
}
