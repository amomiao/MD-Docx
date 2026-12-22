using System.Text;
using System.Text.RegularExpressions;
using MDSet.Core.Models;

namespace MDSet.Core.Helpers;

/// <summary> 文档集健康扫描门面：提取相对链接与图片引用，识别死链与未引用孤儿图片 </summary>
public static partial class HealthScannerHelper {
    private static readonly Regex InlineLinkRegex = CreateInlineLinkRegex();
    private static readonly Regex FencedCodeRegex = CreateFencedCodeRegex();

    /// <summary> 扫描整个工作区的页面链接健康状态与资产引用占用 </summary>
    public static WorkspaceHealthReport Scan(string rootDir, ProjectManifest manifest) {
        WorkspaceHealthReport report = new();
        string fullRoot = Path.GetFullPath(rootDir);
        string assetsRelDir = PathGuardHelper.NormalizeRelativePath(string.IsNullOrWhiteSpace(manifest.AssetsDir) ? "assets" : manifest.AssetsDir);

        Dictionary<string, string> pagePathToIdDic = new(StringComparer.OrdinalIgnoreCase);
        CollectManifestPages(manifest.Pages, fullRoot, report, ref pagePathToIdDic);

        // 同时纳入磁盘 pages/ 下的所有 .md 文件（含未归档页面），防止误删未归档页引用的图片
        HashSet<string> allMdRelPaths = new(StringComparer.OrdinalIgnoreCase);
        foreach (string key in pagePathToIdDic.Keys) {
            allMdRelPaths.Add(key);
        }

        string pagesDirFull = PathGuardHelper.ResolveSafePath(fullRoot, "pages");
        if (Directory.Exists(pagesDirFull)) {
            string[] diskMds = Directory.GetFiles(pagesDirFull, "*.md", SearchOption.AllDirectories);
            for (int i = 0; i < diskMds.Length; i++) {
                allMdRelPaths.Add(PathGuardHelper.ToRelativeSlashPath(fullRoot, diskMds[i]));
            }
        }

        HashSet<string> referencedAssets = new(StringComparer.OrdinalIgnoreCase);

        foreach (string mdRel in allMdRelPaths) {
            string mdFull = PathGuardHelper.ResolveSafePath(fullRoot, mdRel);
            if (!File.Exists(mdFull)) {
                continue;
            }

            string pageId = pagePathToIdDic.TryGetValue(mdRel, out string? foundId) ? foundId : string.Empty;
            string rawMarkdown = File.ReadAllText(mdFull, Encoding.UTF8);
            string strippedMarkdown = StripFencedCodeBlocks(rawMarkdown);

            MatchCollection matches = InlineLinkRegex.Matches(strippedMarkdown);
            for (int i = 0; i < matches.Count; i++) {
                Match m = matches[i];
                bool isImage = m.Groups["bang"].Value == "!";
                string targetRaw = ExtractLinkTarget(m.Groups["target"].Value);
                if (string.IsNullOrWhiteSpace(targetRaw)) {
                    continue;
                }

                if (IsExternalOrAnchor(targetRaw)) {
                    continue;
                }

                if (!PathGuardHelper.TryResolveRelativeLink(fullRoot, mdRel, targetRaw, out string resolvedRel)) {
                    report.BrokenLinks.Add(new BrokenLinkEntry {
                        PageId = pageId,
                        PagePath = mdRel,
                        Target = targetRaw,
                        Kind = isImage ? "image" : "link"
                    });
                    continue;
                }

                string targetFull = PathGuardHelper.ResolveSafePath(fullRoot, resolvedRel);
                if (!File.Exists(targetFull)) {
                    report.BrokenLinks.Add(new BrokenLinkEntry {
                        PageId = pageId,
                        PagePath = mdRel,
                        Target = targetRaw,
                        Kind = isImage ? "image" : "link"
                    });
                }
                else if (resolvedRel.StartsWith(assetsRelDir + "/", StringComparison.OrdinalIgnoreCase)) {
                    referencedAssets.Add(resolvedRel);
                }
            }
        }

        // 统计 assets/ 下的全部托管资产与未引用孤儿资产
        string assetsFullDir = PathGuardHelper.ResolveSafePath(fullRoot, assetsRelDir);
        if (Directory.Exists(assetsFullDir)) {
            string[] assetFiles = Directory.GetFiles(assetsFullDir, "*", SearchOption.AllDirectories);
            report.TotalAssets = assetFiles.Length;
            for (int i = 0; i < assetFiles.Length; i++) {
                FileInfo info = new(assetFiles[i]);
                report.TotalAssetBytes += info.Length;
                string rel = PathGuardHelper.ToRelativeSlashPath(fullRoot, assetFiles[i]);
                if (!referencedAssets.Contains(rel)) {
                    report.OrphanAssets.Add(rel);
                }
            }
        }

        report.OrphanAssets.Sort(StringComparer.OrdinalIgnoreCase);
        return report;
    }

    /// <summary> 物理清理全部未引用孤儿资产并返回清理数量 </summary>
    public static int CleanOrphanAssets(string rootDir, ProjectManifest manifest) {
        WorkspaceHealthReport report = Scan(rootDir, manifest);
        int deleted = 0;
        for (int i = 0; i < report.OrphanAssets.Count; i++) {
            string full = PathGuardHelper.ResolveSafePath(rootDir, report.OrphanAssets[i]);
            if (File.Exists(full)) {
                File.Delete(full);
                deleted++;
            }
        }

        return deleted;
    }

    /// <summary> 枚举工作区全部托管资产详情（供右侧可视化资源图库使用） </summary>
    public static List<WorkspaceAssetInfo> ListAssets(string rootDir, ProjectManifest manifest) {
        WorkspaceHealthReport report = Scan(rootDir, manifest);
        HashSet<string> orphanSet = new(report.OrphanAssets, StringComparer.OrdinalIgnoreCase);
        string fullRoot = Path.GetFullPath(rootDir);
        string assetsRelDir = PathGuardHelper.NormalizeRelativePath(string.IsNullOrWhiteSpace(manifest.AssetsDir) ? "assets" : manifest.AssetsDir);
        string assetsFullDir = PathGuardHelper.ResolveSafePath(fullRoot, assetsRelDir);

        List<WorkspaceAssetInfo> resultList = new();
        if (!Directory.Exists(assetsFullDir)) {
            return resultList;
        }

        string[] files = Directory.GetFiles(assetsFullDir, "*", SearchOption.AllDirectories);
        Array.Sort(files, StringComparer.OrdinalIgnoreCase);

        for (int i = 0; i < files.Length; i++) {
            FileInfo fi = new(files[i]);
            string rel = PathGuardHelper.ToRelativeSlashPath(fullRoot, files[i]);
            resultList.Add(new WorkspaceAssetInfo {
                RelativePath = rel,
                FileName = fi.Name,
                PreviewUrl = $"mdset://{rel}",
                Bytes = fi.Length,
                IsOrphan = orphanSet.Contains(rel)
            });
        }

        return resultList;
    }

    /// <summary> 扫描工作区内引用了目标页面的所有反向链接 </summary>
    public static List<BacklinkEntry> FindBacklinks(string rootDir, ProjectManifest manifest, string targetRelativePath) {
        List<BacklinkEntry> resultList = new();
        if (string.IsNullOrWhiteSpace(targetRelativePath)) {
            return resultList;
        }

        string fullRoot = Path.GetFullPath(rootDir);
        string normTarget = PathGuardHelper.NormalizeRelativePath(targetRelativePath);

        Dictionary<string, PageNode> nodeMap = new(StringComparer.OrdinalIgnoreCase);
        CollectNodeMap(manifest.Pages, ref nodeMap);

        HashSet<string> allMds = new(nodeMap.Keys, StringComparer.OrdinalIgnoreCase);
        string pagesFull = PathGuardHelper.ResolveSafePath(fullRoot, "pages");
        if (Directory.Exists(pagesFull)) {
            string[] diskMds = Directory.GetFiles(pagesFull, "*.md", SearchOption.AllDirectories);
            for (int i = 0; i < diskMds.Length; i++) {
                allMds.Add(PathGuardHelper.ToRelativeSlashPath(fullRoot, diskMds[i]));
            }
        }

        foreach (string mdRel in allMds) {
            if (string.Equals(mdRel, normTarget, StringComparison.OrdinalIgnoreCase)) {
                continue;
            }

            string full = PathGuardHelper.ResolveSafePath(fullRoot, mdRel);
            if (!File.Exists(full)) {
                continue;
            }

            string content = File.ReadAllText(full, Encoding.UTF8);
            string stripped = StripFencedCodeBlocks(content);
            MatchCollection matches = InlineLinkRegex.Matches(stripped);
            for (int i = 0; i < matches.Count; i++) {
                string rawTarget = ExtractLinkTarget(matches[i].Groups["target"].Value);
                if (string.IsNullOrWhiteSpace(rawTarget) || IsExternalOrAnchor(rawTarget)) {
                    continue;
                }

                if (PathGuardHelper.TryResolveRelativeLink(fullRoot, mdRel, rawTarget, out string resolved)
                    && string.Equals(resolved, normTarget, StringComparison.OrdinalIgnoreCase)) {
                    int idx = matches[i].Index;
                    int start = Math.Max(0, idx - 24);
                    int len = Math.Min(stripped.Length - start, matches[i].Length + 48);
                    string snippet = stripped.Substring(start, len).Replace('\r', ' ').Replace('\n', ' ').Trim();

                    PageNode? node = nodeMap.TryGetValue(mdRel, out PageNode? found) ? found : null;
                    resultList.Add(new BacklinkEntry {
                        SourcePageId = node?.Id ?? string.Empty,
                        SourcePageTitle = node?.Title ?? Path.GetFileNameWithoutExtension(mdRel),
                        SourceRelativePath = mdRel,
                        Snippet = snippet
                    });
                    break;
                }
            }
        }

        return resultList;
    }

    private static void CollectNodeMap(List<PageNode>? nodes, ref Dictionary<string, PageNode> map) {
        if (nodes == null) {
            return;
        }

        for (int i = 0; i < nodes.Count; i++) {
            PageNode n = nodes[i];
            map[PathGuardHelper.NormalizeRelativePath(n.Path)] = n;
            if (n.Children != null && n.Children.Count > 0) {
                CollectNodeMap(n.Children, ref map);
            }
        }
    }

    private static void CollectManifestPages(
        List<PageNode>? nodes,
        string fullRoot,
        WorkspaceHealthReport report,
        ref Dictionary<string, string> pagePathToIdDic) {
        if (nodes == null) {
            return;
        }

        for (int i = 0; i < nodes.Count; i++) {
            PageNode node = nodes[i];
            report.TotalPages++;
            string normPath = PathGuardHelper.NormalizeRelativePath(node.Path);
            pagePathToIdDic[normPath] = node.Id;

            string full = PathGuardHelper.ResolveSafePath(fullRoot, normPath);
            if (!File.Exists(full)) {
                report.MissingPages++;
            }

            if (node.Children != null && node.Children.Count > 0) {
                CollectManifestPages(node.Children, fullRoot, report, ref pagePathToIdDic);
            }
        }
    }

    private static string StripFencedCodeBlocks(string markdown) {
        return FencedCodeRegex.Replace(markdown, string.Empty);
    }

    private static string ExtractLinkTarget(string rawInner) {
        string trimmed = rawInner.Trim();
        if (trimmed.StartsWith('<')) {
            int close = trimmed.IndexOf('>');
            if (close > 1) {
                return trimmed.Substring(1, close - 1).Trim();
            }
        }

        int spaceIdx = trimmed.IndexOfAny(new[] { ' ', '\t', '\r', '\n' });
        if (spaceIdx > 0) {
            return trimmed.Substring(0, spaceIdx).Trim();
        }

        return trimmed;
    }

    private static bool IsExternalOrAnchor(string target) {
        return target.StartsWith("#", StringComparison.Ordinal)
            || target.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
            || target.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
            || target.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase)
            || target.StartsWith("data:", StringComparison.OrdinalIgnoreCase);
    }

    [GeneratedRegex(@"(?<bang>!?)\[[^\]]*\]\((?<target>[^)]+)\)", RegexOptions.Compiled)]
    private static partial Regex CreateInlineLinkRegex();

    [GeneratedRegex(@"(^|\n)```[\s\S]*?(\n```|$)", RegexOptions.Compiled)]
    private static partial Regex CreateFencedCodeRegex();
}
