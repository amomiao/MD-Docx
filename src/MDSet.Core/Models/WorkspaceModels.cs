using System.Text.Json;
using System.Text.Json.Serialization;

namespace MDSet.Core.Models;

/// <summary> Core JSON 序列化公共配置（驼峰命名、无 BOM UTF-8、忽略空值） </summary>
public static class WorkspaceJsonDefaults {
    public static readonly JsonSerializerOptions Options = new() {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        WriteIndented = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) }
    };
}

/// <summary> 文档集清单模型（对应根目录 *.mdset） </summary>
public sealed class ProjectManifest {
    public int SchemaVersion { get; set; } = 1;
    public string ProjectId { get; set; } = string.Empty;
    public string Title { get; set; } = "未命名文档集";
    public string Theme { get; set; } = "modern";
    public string LayoutWidth { get; set; } = "standard";
    public string AssetsDir { get; set; } = "assets";
    public List<PageNode> Pages { get; set; } = new();
}

/// <summary> 页面树节点（强制使用 '/' 分隔的相对路径） </summary>
public sealed class PageNode {
    public string Id { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Path { get; set; } = string.Empty;
    public string? Status { get; set; }
    public List<PageNode>? Children { get; set; }
}

/// <summary> 旁路批注锚点（纯文本上下文三元组 + 偏移提示） </summary>
public sealed class CommentAnchor {
    public string Quote { get; set; } = string.Empty;
    public string Prefix { get; set; } = string.Empty;
    public string Suffix { get; set; } = string.Empty;
    public int FromOffset { get; set; }
    public int ToOffset { get; set; }
}

/// <summary> 单条批注回复项 </summary>
public sealed class CommentItem {
    public string Id { get; set; } = string.Empty;
    public string Author { get; set; } = "我";
    public string Content { get; set; } = string.Empty;
    public string CreatedAt { get; set; } = string.Empty;
}

/// <summary> 旁路批注主题线程（持久化于 meta/comments.json） </summary>
public sealed class CommentThread {
    public string Id { get; set; } = string.Empty;
    public string PageId { get; set; } = string.Empty;
    public CommentAnchor Anchor { get; set; } = new();
    public bool Resolved { get; set; }
    public bool? Orphaned { get; set; }
    public List<CommentItem> Items { get; set; } = new();
}

/// <summary> meta/comments.json 文件根容器 </summary>
public sealed class CommentsDocument {
    public int SchemaVersion { get; set; } = 1;
    public List<CommentThread> Threads { get; set; } = new();
}

/// <summary> 本地视图状态（meta/workspace.local.json，导出归档时自动排除） </summary>
public sealed class WorkspaceLocalState {
    public string? LastOpenPageId { get; set; }
    public string Appearance { get; set; } = "light";
    public string FontPreset { get; set; } = "sans";
    public double LineHeight { get; set; } = 1.75;
    public int ZoomPercent { get; set; } = 100;
    public int SidebarWidth { get; set; } = 264;
}

/// <summary> 打开文档集返回结果 </summary>
public sealed class WorkspaceOpenResult {
    public string RootDir { get; set; } = string.Empty;
    public string MdsetPath { get; set; } = string.Empty;
    public ProjectManifest Manifest { get; set; } = new();
    public List<string> UnfiledPaths { get; set; } = new();
    public bool IsReadOnlyPreview { get; set; }
    public string? PreviewSourceArchive { get; set; }
}

/// <summary> 图片资产入库结果 </summary>
public sealed class SaveAssetResult {
    public string RelativePath { get; set; } = string.Empty;
    public string PreviewUrl { get; set; } = string.Empty;
    public string FullPath { get; set; } = string.Empty;
    public long Bytes { get; set; }
}

/// <summary> 死链条目 </summary>
public sealed class BrokenLinkEntry {
    public string PagePath { get; set; } = string.Empty;
    public string PageId { get; set; } = string.Empty;
    public string Target { get; set; } = string.Empty;
    public string Kind { get; set; } = "link";
}

/// <summary> 文档集健康检查结果 </summary>
public sealed class WorkspaceHealthReport {
    public List<BrokenLinkEntry> BrokenLinks { get; set; } = new();
    public List<string> OrphanAssets { get; set; } = new();
    public int TotalPages { get; set; }
    public int MissingPages { get; set; }
    public int TotalAssets { get; set; }
    public long TotalAssetBytes { get; set; }
}

/// <summary> 托管资源图库条目 </summary>
public sealed class WorkspaceAssetInfo {
    public string RelativePath { get; set; } = string.Empty;
    public string FileName { get; set; } = string.Empty;
    public string PreviewUrl { get; set; } = string.Empty;
    public long Bytes { get; set; }
    public bool IsOrphan { get; set; }
}

/// <summary> 反向链接条目 </summary>
public sealed class BacklinkEntry {
    public string SourcePageId { get; set; } = string.Empty;
    public string SourcePageTitle { get; set; } = string.Empty;
    public string SourceRelativePath { get; set; } = string.Empty;
    public string Snippet { get; set; } = string.Empty;
}

/// <summary> 导出归档配置参数 </summary>
public sealed class ExportArchiveOptions {
    public string TargetZipPath { get; set; } = string.Empty;
    public bool ExcludeOrphanAssets { get; set; } = true;
    public string? Password { get; set; }
}

/// <summary> 导出归档返回结果 </summary>
public sealed class ExportArchiveResult {
    public string OutputPath { get; set; } = string.Empty;
    public long TotalBytes { get; set; }
    public int EntryCount { get; set; }
    public int ExcludedOrphanCount { get; set; }
    public bool IsEncrypted { get; set; }
}

/// <summary> 恢复归档返回结果 </summary>
public sealed class RestoreArchiveResult {
    public string MdsetPath { get; set; } = string.Empty;
    public string RestoredRootDir { get; set; } = string.Empty;
    public int ExtractedFiles { get; set; }
}

/// <summary> 速记小窗投递策略 </summary>
public enum E_QuickNoteStrategy {
    AppendDaily,
    NewDraft
}

/// <summary> 速记小窗落盘请求 </summary>
public sealed class QuickNoteDeliveryRequest {
    public string Markdown { get; set; } = string.Empty;
    public E_QuickNoteStrategy Strategy { get; set; } = E_QuickNoteStrategy.AppendDaily;
    public bool UseDefaultVault { get; set; }
    public DateTimeOffset? Timestamp { get; set; }
}

/// <summary> 速记小窗落盘结果 </summary>
public sealed class QuickNoteDeliveryResult {
    public string WorkspaceRoot { get; set; } = string.Empty;
    public string MdsetPath { get; set; } = string.Empty;
    public string RelativePath { get; set; } = string.Empty;
    public bool CreatedNewFile { get; set; }
    public bool AddedToDefaultVault { get; set; }
}

/// <summary> 加密归档缺少口令异常 </summary>
public sealed class ArchivePasswordRequiredException : Exception {
    public ArchivePasswordRequiredException(string message) : base(message) {
    }
}

/// <summary> 加密归档认证失败或口令错误异常 </summary>
public sealed class ArchiveAuthenticationException : Exception {
    public ArchiveAuthenticationException(string message, Exception? inner = null) : base(message, inner) {
    }
}

/// <summary> 归档或工作区路径越界安全异常 </summary>
public sealed class UnsafePathException : Exception {
    public UnsafePathException(string message) : base(message) {
    }
}
