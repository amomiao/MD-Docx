using System.Text;
using MDSet.Core.Controllers;
using MDSet.Core.Models;

namespace MDSet.Core.Helpers;

/// <summary> 单文件 Markdown 导出结果 </summary>
public sealed class SingleMarkdownExportResult {
    public string OutputPath { get; set; } = string.Empty;
    public long Bytes { get; set; }
    public int PageCount { get; set; }
}

/// <summary> 工作区多格式导出内核辅助（供桌面端与 CLI 共享合并单文件 .md 逻辑） </summary>
public static class WorkspaceExportHelper {
    private static readonly Encoding Utf8NoBom = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false);

    /// <summary> 将整个工作区（按 .mdset 页面树顺序）或指定单页导出为单个纯净 .md 文件 </summary>
    public static SingleMarkdownExportResult ExportSingleMarkdown(
        WorkspaceOpenResult ws,
        string targetPath,
        bool includeToc = true,
        string? singlePageSelector = null) {
        if (string.IsNullOrWhiteSpace(targetPath)) {
            throw new ArgumentException("导出目标路径不能为空。", nameof(targetPath));
        }

        string fullTarget = Path.GetFullPath(targetPath);
        string? parentDir = Path.GetDirectoryName(fullTarget);
        if (!string.IsNullOrEmpty(parentDir)) {
            Directory.CreateDirectory(parentDir);
        }

        StringBuilder sb = new();
        int exportedPages = 0;

        if (!string.IsNullOrWhiteSpace(singlePageSelector)) {
            PageLocationResult? loc = PageTreeHelper.FindNode(ws.Manifest.Pages, singlePageSelector);
            if (loc == null) {
                throw new KeyNotFoundException($"未找到待导出页面: {singlePageSelector}");
            }

            string md = WorkspaceController.ReadPage(ws.RootDir, loc.Node.Path);
            sb.Append(md.TrimEnd()).Append('\n');
            exportedPages = 1;
        }
        else {
            List<PageFlatEntry> pages = PageTreeHelper.FlattenPages(ws.RootDir, ws.Manifest);
            sb.Append("# ").Append(ws.Manifest.Title).Append("\n\n");

            if (includeToc && pages.Count > 1) {
                sb.Append("## 目录\n\n");
                for (int i = 0; i < pages.Count; i++) {
                    PageFlatEntry p = pages[i];
                    string indent = new string(' ', p.Depth * 2);
                    sb.Append(indent).Append("- ").Append(p.Title).Append('\n');
                }

                sb.Append("\n---\n\n");
            }

            for (int i = 0; i < pages.Count; i++) {
                PageFlatEntry p = pages[i];
                if (!File.Exists(p.AbsolutePath)) {
                    continue;
                }

                string raw = File.ReadAllText(p.AbsolutePath, Utf8NoBom).Trim();
                if (exportedPages > 0) {
                    sb.Append("\n\n---\n\n");
                }

                sb.Append("<!-- page: ").Append(p.RelativePath).Append(" -->\n");
                if (!raw.StartsWith("# ", StringComparison.Ordinal)) {
                    sb.Append("## ").Append(p.Title).Append("\n\n");
                }

                sb.Append(raw).Append('\n');
                exportedPages++;
            }
        }

        byte[] bytes = Utf8NoBom.GetBytes(sb.ToString());
        string tempPath = fullTarget + "." + Guid.NewGuid().ToString("N").Substring(0, 8) + ".tmp";
        try {
            File.WriteAllBytes(tempPath, bytes);
            File.Move(tempPath, fullTarget, overwrite: true);
        }
        finally {
            if (File.Exists(tempPath)) {
                File.Delete(tempPath);
            }
        }

        return new SingleMarkdownExportResult {
            OutputPath = fullTarget,
            Bytes = bytes.LongLength,
            PageCount = exportedPages
        };
    }
}
