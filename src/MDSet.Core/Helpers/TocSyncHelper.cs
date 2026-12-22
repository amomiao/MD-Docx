using System.Text;
using System.Text.RegularExpressions;
using MDSet.Core.Controllers;
using MDSet.Core.Models;

namespace MDSet.Core.Helpers;

/// <summary> 第一页目录（TOC / Index）受控锚块同步、摘要提取与一致性巡检引擎 </summary>
public static partial class TocSyncHelper {
    public const string StartMarker = "<!-- mdset:toc:start -->";
    public const string EndMarker = "<!-- mdset:toc:end -->";

    private static readonly Regex MarkdownLinkRegex = CreateMarkdownLinkRegex();
    private static readonly Regex NonImageLinkRegex = CreateNonImageLinkRegex();
    private static readonly Regex InlineMarkdownCleanupRegex = CreateInlineMarkdownCleanupRegex();

    /// <summary> 解析目录页节点（默认取 manifest.Pages[0] 第一页） </summary>
    public static PageNode ResolveTocPage(ProjectManifest manifest, string? pageSelector = null) {
        if (manifest.Pages == null || manifest.Pages.Count == 0) {
            throw new InvalidOperationException("当前工作区没有任何页面，无法定位第一页目录。");
        }

        if (string.IsNullOrWhiteSpace(pageSelector)) {
            return manifest.Pages[0];
        }

        PageLocationResult? loc = PageTreeHelper.FindNode(manifest.Pages, pageSelector);
        if (loc == null) {
            throw new KeyNotFoundException($"未找到指定的目录页: {pageSelector}");
        }

        return loc.Node;
    }

    /// <summary> 检查 Markdown 文本中是否已包含成对的 mdset:toc 受控锚块 </summary>
    public static bool HasTocMarkers(string markdown) {
        if (string.IsNullOrEmpty(markdown)) {
            return false;
        }

        int startIdx = markdown.IndexOf(StartMarker, StringComparison.Ordinal);
        if (startIdx < 0) {
            return false;
        }

        int endIdx = markdown.IndexOf(EndMarker, startIdx + StartMarker.Length, StringComparison.Ordinal);
        return endIdx > startIdx;
    }

    /// <summary> 检查工作区第一页是否启用了自动目录锚块 </summary>
    public static bool WorkspaceHasTocMarkers(WorkspaceOpenResult ws, string? pageSelector = null) {
        if (ws.Manifest.Pages == null || ws.Manifest.Pages.Count == 0) {
            return false;
        }

        PageNode tocPage = ResolveTocPage(ws.Manifest, pageSelector);
        string fullPath = PathGuardHelper.ResolveSafePath(ws.RootDir, tocPage.Path);
        if (!File.Exists(fullPath)) {
            return false;
        }

        string md = File.ReadAllText(fullPath, Encoding.UTF8);
        return HasTocMarkers(md);
    }

    private static readonly string[] MetadataPrefixMarkers = new[] {
        "版本：", "版本:", "日期：", "日期:", "状态：", "状态:",
        "负责干员：", "负责干员:", "交付员工：", "交付员工:", "拟任干员：", "拟任干员:",
        "记账编号：", "记账编号:", "作者：", "作者:", "时间：", "时间:",
        "前置依赖：", "前置依赖:", "审批决策：", "审批决策:",
        "Version:", "Date:", "Status:", "Author:", "Reporter:"
    };

    /// <summary> 从页面 Markdown 提取首段单行简介（跳过 YAML Frontmatter、标题、代码块、注释、分隔线与元信息短标签） </summary>
    public static string? ExtractPageSummary(string markdown, int maxChars = 84) {
        if (string.IsNullOrWhiteSpace(markdown)) {
            return null;
        }

        string[] lines = markdown.Replace("\r\n", "\n").Split('\n');
        bool inFence = false;
        bool inFrontmatter = false;
        string? fallbackSummary = null;

        for (int i = 0; i < lines.Length; i++) {
            string line = lines[i].Trim();

            if (i == 0 && line == "---") {
                inFrontmatter = true;
                continue;
            }

            if (inFrontmatter) {
                if (line == "---") {
                    inFrontmatter = false;
                }

                continue;
            }

            if (line.StartsWith("```", StringComparison.Ordinal) || line.StartsWith("~~~", StringComparison.Ordinal)) {
                inFence = !inFence;
                continue;
            }

            if (inFence || string.IsNullOrWhiteSpace(line)) {
                continue;
            }

            if (line.StartsWith('#')
                || line.StartsWith("<!--", StringComparison.Ordinal)
                || line.StartsWith("---", StringComparison.Ordinal)
                || line.StartsWith("***", StringComparison.Ordinal)
                || line.StartsWith("![", StringComparison.Ordinal)
                || line.StartsWith("|", StringComparison.Ordinal)) {
                continue;
            }

            string cleaned = line.TrimStart('>', '-', '*', ' ');
            cleaned = MarkdownLinkRegex.Replace(cleaned, "$1");
            cleaned = InlineMarkdownCleanupRegex.Replace(cleaned, string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(cleaned)) {
                continue;
            }

            if (IsMetadataHeaderLine(cleaned)) {
                fallbackSummary ??= cleaned;
                continue;
            }

            return TruncateSummary(cleaned, maxChars);
        }

        return fallbackSummary == null ? null : TruncateSummary(fallbackSummary, maxChars);
    }

    private static bool IsMetadataHeaderLine(string cleanedLine) {
        for (int i = 0; i < MetadataPrefixMarkers.Length; i++) {
            if (cleanedLine.StartsWith(MetadataPrefixMarkers[i], StringComparison.OrdinalIgnoreCase)) {
                return true;
            }
        }

        return false;
    }

    private static string TruncateSummary(string text, int maxChars) {
        if (text.Length > maxChars) {
            return text.Substring(0, maxChars - 1).TrimEnd() + "…";
        }

        return text;
    }

    /// <summary> 提取页面内的二级标题（##）用于目录导览 </summary>
    public static List<string> ExtractH2Headings(string markdown, int maxCount = 6) {
        List<string> result = new();
        if (string.IsNullOrWhiteSpace(markdown)) {
            return result;
        }

        string[] lines = markdown.Replace("\r\n", "\n").Split('\n');
        bool inFence = false;

        for (int i = 0; i < lines.Length; i++) {
            string line = lines[i].Trim();
            if (line.StartsWith("```", StringComparison.Ordinal) || line.StartsWith("~~~", StringComparison.Ordinal)) {
                inFence = !inFence;
                continue;
            }

            if (inFence) {
                continue;
            }

            if (line.StartsWith("## ", StringComparison.Ordinal)) {
                string heading = line.Substring(3).Trim().TrimEnd('#').Trim();
                if (!string.IsNullOrWhiteSpace(heading)) {
                    result.Add(heading);
                    if (result.Count >= maxCount) {
                        break;
                    }
                }
            }
        }

        return result;
    }

    /// <summary> 根据 .mdset 清单构建目录条目列表 </summary>
    public static List<TocEntryInfo> BuildTocEntries(WorkspaceOpenResult ws, PageNode tocPage, TocSyncOptions options) {
        List<TocEntryInfo> entries = new();
        int maxDepth = options.MaxDepth <= 0 ? 6 : options.MaxDepth;
        CollectTocEntriesRecursive(ws, tocPage, ws.Manifest.Pages, 0, maxDepth, options, entries);
        return entries;
    }

    /// <summary> 渲染受控目录锚块 Markdown 文本（列表缩进与 .mdset 页面树严格一一对应） </summary>
    public static string RenderTocBlock(List<TocEntryInfo> entries, TocSyncOptions options) {
        StringBuilder sb = new();
        sb.Append(StartMarker).Append('\n');

        if (entries.Count == 0) {
            sb.Append("_（当前文档集暂无其他章节页面）_\n");
        }
        else {
            for (int i = 0; i < entries.Count; i++) {
                TocEntryInfo entry = entries[i];
                string indent = new string(' ', entry.Depth * 2);
                sb.Append(indent)
                    .Append("- [")
                    .Append(EscapeBracket(entry.Title))
                    .Append("](")
                    .Append(entry.LinkFromToc)
                    .Append(')');

                if (entry.IsMissing) {
                    sb.Append(" *(文件缺失)*");
                }
                else {
                    if (options.WithSummary && !string.IsNullOrWhiteSpace(entry.Summary)) {
                        sb.Append(" — ").Append(entry.Summary);
                    }

                    if (options.WithHeadings && entry.Headings.Count > 0) {
                        sb.Append(" 〔").Append(string.Join(" · ", entry.Headings)).Append('〕');
                    }
                }

                sb.Append('\n');
            }
        }

        sb.Append(EndMarker);
        return sb.ToString();
    }

    /// <summary> 同步第一页目录受控区间，严格保留锚块之外的手写内容 </summary>
    public static TocSyncResult SyncToc(WorkspaceOpenResult ws, TocSyncOptions options) {
        PageNode tocPage = ResolveTocPage(ws.Manifest, options.TargetPageSelector);
        string tocFull = PathGuardHelper.ResolveSafePath(ws.RootDir, tocPage.Path);
        string existingMd = File.Exists(tocFull)
            ? File.ReadAllText(tocFull, Encoding.UTF8)
            : $"# {tocPage.Title}\n\n";

        List<TocEntryInfo> entries = BuildTocEntries(ws, tocPage, options);
        string renderedBlock = RenderTocBlock(entries, options);

        bool hadMarkers = HasTocMarkers(existingMd);
        bool markersCreated = false;
        string nextMd;

        if (hadMarkers) {
            int startIdx = existingMd.IndexOf(StartMarker, StringComparison.Ordinal);
            int endIdx = existingMd.IndexOf(EndMarker, startIdx + StartMarker.Length, StringComparison.Ordinal);
            string before = existingMd.Substring(0, startIdx);
            string after = existingMd.Substring(endIdx + EndMarker.Length);
            nextMd = before + renderedBlock + after;
        }
        else if (!options.CreateMarkersIfMissing) {
            return new TocSyncResult {
                TocPageId = tocPage.Id,
                TocTitle = tocPage.Title,
                TocRelativePath = tocPage.Path,
                TocAbsolutePath = tocFull,
                MarkersCreated = false,
                Updated = false,
                EntryCount = entries.Count,
                Entries = entries
            };
        }
        else {
            markersCreated = true;
            string trimmedEnd = existingMd.TrimEnd('\r', '\n');
            if (string.IsNullOrWhiteSpace(trimmedEnd)) {
                nextMd = $"# {tocPage.Title}\n\n## 目录\n\n{renderedBlock}\n";
            }
            else {
                nextMd = $"{trimmedEnd}\n\n## 目录\n\n{renderedBlock}\n";
            }
        }

        bool updated = !string.Equals(existingMd, nextMd, StringComparison.Ordinal);
        if (updated) {
            WorkspaceController.SavePage(ws.RootDir, tocPage.Path, nextMd);
        }

        return new TocSyncResult {
            TocPageId = tocPage.Id,
            TocTitle = tocPage.Title,
            TocRelativePath = tocPage.Path,
            TocAbsolutePath = tocFull,
            MarkersCreated = markersCreated,
            Updated = updated,
            EntryCount = entries.Count,
            Entries = entries
        };
    }

    /// <summary> 巡检第一页目录是否与 .mdset 清单同步，输出遗漏页、死链/多余链接及顺序漂移 </summary>
    public static TocInspectResult InspectToc(WorkspaceOpenResult ws, string? pageSelector = null, bool includeSelf = false) {
        PageNode tocPage = ResolveTocPage(ws.Manifest, pageSelector);
        string tocFull = PathGuardHelper.ResolveSafePath(ws.RootDir, tocPage.Path);
        string existingMd = File.Exists(tocFull) ? File.ReadAllText(tocFull, Encoding.UTF8) : string.Empty;
        bool hasMarkers = HasTocMarkers(existingMd);

        string scopeText = existingMd;
        if (hasMarkers) {
            int startIdx = existingMd.IndexOf(StartMarker, StringComparison.Ordinal) + StartMarker.Length;
            int endIdx = existingMd.IndexOf(EndMarker, startIdx, StringComparison.Ordinal);
            scopeText = existingMd.Substring(startIdx, endIdx - startIdx);
        }

        TocSyncOptions opt = new() {
            TargetPageSelector = tocPage.Id,
            IncludeSelf = includeSelf,
            WithSummary = false,
            WithHeadings = false
        };
        List<TocEntryInfo> expectedEntries = BuildTocEntries(ws, tocPage, opt);
        List<string> expectedRelPaths = new();
        HashSet<string> expectedSet = new(StringComparer.OrdinalIgnoreCase);
        for (int i = 0; i < expectedEntries.Count; i++) {
            string norm = PathGuardHelper.NormalizeRelativePath(expectedEntries[i].RelativePath);
            expectedRelPaths.Add(norm);
            expectedSet.Add(norm);
        }

        List<string> actualValidPaths = new();
        HashSet<string> actualValidSet = new(StringComparer.OrdinalIgnoreCase);
        List<string> extraOrBroken = new();

        MatchCollection matches = NonImageLinkRegex.Matches(scopeText);
        for (int i = 0; i < matches.Count; i++) {
            string target = matches[i].Groups[2].Value.Trim();
            if (string.IsNullOrWhiteSpace(target)
                || target.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
                || target.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
                || target.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase)
                || target.StartsWith('#')) {
                continue;
            }

            if (!PathGuardHelper.TryResolveRelativeLink(ws.RootDir, tocPage.Path, target, out string resolvedRel)) {
                extraOrBroken.Add(target);
                continue;
            }

            string targetFull = PathGuardHelper.ResolveSafePath(ws.RootDir, resolvedRel);
            if (!File.Exists(targetFull) || !expectedSet.Contains(resolvedRel)) {
                extraOrBroken.Add(resolvedRel);
                continue;
            }

            if (actualValidSet.Add(resolvedRel)) {
                actualValidPaths.Add(resolvedRel);
            }
        }

        List<string> missingFromToc = new();
        for (int i = 0; i < expectedRelPaths.Count; i++) {
            if (!actualValidSet.Contains(expectedRelPaths[i])) {
                missingFromToc.Add(expectedRelPaths[i]);
            }
        }

        bool outOfOrder = false;
        if (missingFromToc.Count == 0 && actualValidPaths.Count == expectedRelPaths.Count) {
            for (int i = 0; i < expectedRelPaths.Count; i++) {
                if (!string.Equals(expectedRelPaths[i], actualValidPaths[i], StringComparison.OrdinalIgnoreCase)) {
                    outOfOrder = true;
                    break;
                }
            }
        }

        bool isInSync = hasMarkers && missingFromToc.Count == 0 && extraOrBroken.Count == 0 && !outOfOrder;

        return new TocInspectResult {
            TocPageId = tocPage.Id,
            TocTitle = tocPage.Title,
            TocRelativePath = tocPage.Path,
            TocAbsolutePath = tocFull,
            HasMarkers = hasMarkers,
            IsInSync = isInSync,
            ExpectedEntryCount = expectedEntries.Count,
            ActualLinkCount = actualValidPaths.Count,
            MissingFromToc = missingFromToc,
            ExtraOrBrokenInToc = extraOrBroken,
            OutOfOrder = outOfOrder
        };
    }

    private static void CollectTocEntriesRecursive(
        WorkspaceOpenResult ws,
        PageNode tocPage,
        List<PageNode>? nodes,
        int depth,
        int maxDepth,
        TocSyncOptions options,
        List<TocEntryInfo> output) {
        if (nodes == null || depth > maxDepth) {
            return;
        }

        for (int i = 0; i < nodes.Count; i++) {
            PageNode node = nodes[i];
            bool isSelf = string.Equals(node.Id, tocPage.Id, StringComparison.OrdinalIgnoreCase);

            if (!isSelf || options.IncludeSelf) {
                string normPath = PathGuardHelper.NormalizeRelativePath(node.Path);
                string fullPath = PathGuardHelper.ResolveSafePath(ws.RootDir, normPath);
                bool exists = File.Exists(fullPath);

                string? summary = null;
                List<string> headings = new();
                if (exists && (options.WithSummary || options.WithHeadings)) {
                    string rawMd = File.ReadAllText(fullPath, Encoding.UTF8);
                    if (options.WithSummary) {
                        summary = ExtractPageSummary(rawMd);
                    }

                    if (options.WithHeadings) {
                        headings = ExtractH2Headings(rawMd);
                    }
                }

                output.Add(new TocEntryInfo {
                    PageId = node.Id,
                    Title = node.Title,
                    RelativePath = normPath,
                    LinkFromToc = PageTreeHelper.ComputeRelativeLink(tocPage.Path, normPath),
                    Depth = depth,
                    Summary = summary,
                    Headings = headings,
                    IsMissing = !exists
                });
            }

            if (node.Children != null && node.Children.Count > 0) {
                int nextDepth = isSelf && !options.IncludeSelf ? depth : depth + 1;
                CollectTocEntriesRecursive(ws, tocPage, node.Children, nextDepth, maxDepth, options, output);
            }
        }
    }

    private static string EscapeBracket(string text) {
        return (text ?? string.Empty).Replace("[", "\\[").Replace("]", "\\]");
    }

    [GeneratedRegex(@"\[([^\]]+)\]\(([^)\r\n]+)\)", RegexOptions.Compiled)]
    private static partial Regex CreateMarkdownLinkRegex();

    [GeneratedRegex(@"(?<!\!)\[([^\]]+)\]\(([^)\r\n]+)\)", RegexOptions.Compiled)]
    private static partial Regex CreateNonImageLinkRegex();

    [GeneratedRegex(@"[`*_~]+", RegexOptions.Compiled)]
    private static partial Regex CreateInlineMarkdownCleanupRegex();
}
