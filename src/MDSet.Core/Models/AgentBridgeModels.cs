namespace MDSet.Core.Models;

/// <summary> 发现的工作区概要信息 </summary>
public sealed class WorkspaceSummaryInfo {
    public string Title { get; set; } = string.Empty;
    public string RootDir { get; set; } = string.Empty;
    public string MdsetPath { get; set; } = string.Empty;
    public int PageCount { get; set; }
    public bool IsLastActive { get; set; }
    public string Source { get; set; } = string.Empty;
}

/// <summary> 数据根目录与桌面设置只读探测信息 </summary>
public sealed class DataRootDiscoveryInfo {
    public string DataRootDir { get; set; } = string.Empty;
    public string ConfigDir { get; set; } = string.Empty;
    public string WorkspacesDir { get; set; } = string.Empty;
    public string SettingsPath { get; set; } = string.Empty;
    public string? LastWorkspacePath { get; set; }
    public List<string> RecentWorkspaces { get; set; } = new();
}

/// <summary> 页面扁平定位条目（包含绝对路径与相对链接提示） </summary>
public sealed class PageFlatEntry {
    public string PageId { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string RelativePath { get; set; } = string.Empty;
    public string AbsolutePath { get; set; } = string.Empty;
    public string? ParentId { get; set; }
    public int Depth { get; set; }
    public int OrderIndex { get; set; }
    public string Status { get; set; } = "ok";
    public bool IsTocPage { get; set; }
    public string LinkFromToc { get; set; } = string.Empty;
    public string AssetsRelPrefix { get; set; } = "../assets";
    public int ChildCount { get; set; }
}

/// <summary> 树形页面详情节点（用于 JSON 层级展示） </summary>
public sealed class PageTreeDetailNode {
    public string PageId { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string RelativePath { get; set; } = string.Empty;
    public string AbsolutePath { get; set; } = string.Empty;
    public string? ParentId { get; set; }
    public int Depth { get; set; }
    public string Status { get; set; } = "ok";
    public bool IsTocPage { get; set; }
    public string LinkFromToc { get; set; } = string.Empty;
    public string AssetsRelPrefix { get; set; } = "../assets";
    public List<PageTreeDetailNode> Children { get; set; } = new();
}

/// <summary> 页面节点在清单树中的内部定位结果 </summary>
public sealed class PageLocationResult {
    public PageNode Node { get; set; } = new();
    public PageNode? ParentNode { get; set; }
    public List<PageNode> SiblingList { get; set; } = new();
    public int Index { get; set; }
    public int Depth { get; set; }
}

/// <summary> 创建页面请求参数 </summary>
public sealed class PageCreateRequest {
    public string Title { get; set; } = string.Empty;
    public string? ParentTarget { get; set; }
    public string? AfterTarget { get; set; }
    public string? RelativeFilePath { get; set; }
    public string Template { get; set; } = "heading";
    public string? InitialMarkdown { get; set; }
}

/// <summary> 创建页面返回结果 </summary>
public sealed class PageCreateResult {
    public string PageId { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string RelativePath { get; set; } = string.Empty;
    public string AbsolutePath { get; set; } = string.Empty;
    public string? ParentId { get; set; }
    public int Index { get; set; }
    public string LinkFromToc { get; set; } = string.Empty;
    public string AssetsRelPrefix { get; set; } = "../assets";
    public bool CreatedNewFile { get; set; }
}

/// <summary> 重命名页面返回结果 </summary>
public sealed class PageRenameResult {
    public string PageId { get; set; } = string.Empty;
    public string OldTitle { get; set; } = string.Empty;
    public string NewTitle { get; set; } = string.Empty;
    public string OldRelativePath { get; set; } = string.Empty;
    public string NewRelativePath { get; set; } = string.Empty;
    public string AbsolutePath { get; set; } = string.Empty;
    public int RewrittenLinkFilesCount { get; set; }
}

/// <summary> 移动页面返回结果 </summary>
public sealed class PageMoveResult {
    public string PageId { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string RelativePath { get; set; } = string.Empty;
    public string AbsolutePath { get; set; } = string.Empty;
    public string? NewParentId { get; set; }
    public int NewIndex { get; set; }
}

/// <summary> 删除页面返回结果 </summary>
public sealed class PageDeleteResult {
    public string PageId { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string RelativePath { get; set; } = string.Empty;
    public int DeletedPageCount { get; set; }
    public int DeletedDiskFilesCount { get; set; }
    public bool KeptFiles { get; set; }
}

/// <summary> 纳管未归档页面返回结果 </summary>
public sealed class PageAdoptResult {
    public List<PageCreateResult> AdoptedPages { get; set; } = new();
    public List<string> SkippedPaths { get; set; } = new();
}

/// <summary> 第一页目录同步配置项 </summary>
public sealed class TocSyncOptions {
    public string? TargetPageSelector { get; set; }
    public bool WithSummary { get; set; }
    public bool WithHeadings { get; set; }
    public bool IncludeSelf { get; set; }
    public int MaxDepth { get; set; } = 6;
    public bool CreateMarkersIfMissing { get; set; } = true;
}

/// <summary> 目录条目详情 </summary>
public sealed class TocEntryInfo {
    public string PageId { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string RelativePath { get; set; } = string.Empty;
    public string LinkFromToc { get; set; } = string.Empty;
    public int Depth { get; set; }
    public string? Summary { get; set; }
    public List<string> Headings { get; set; } = new();
    public bool IsMissing { get; set; }
}

/// <summary> 第一页目录巡检与差异分析结果 </summary>
public sealed class TocInspectResult {
    public string TocPageId { get; set; } = string.Empty;
    public string TocTitle { get; set; } = string.Empty;
    public string TocRelativePath { get; set; } = string.Empty;
    public string TocAbsolutePath { get; set; } = string.Empty;
    public bool HasMarkers { get; set; }
    public bool IsInSync { get; set; }
    public int ExpectedEntryCount { get; set; }
    public int ActualLinkCount { get; set; }
    public List<string> MissingFromToc { get; set; } = new();
    public List<string> ExtraOrBrokenInToc { get; set; } = new();
    public bool OutOfOrder { get; set; }
}

/// <summary> 第一页目录同步执行结果 </summary>
public sealed class TocSyncResult {
    public string TocPageId { get; set; } = string.Empty;
    public string TocTitle { get; set; } = string.Empty;
    public string TocRelativePath { get; set; } = string.Empty;
    public string TocAbsolutePath { get; set; } = string.Empty;
    public bool MarkersCreated { get; set; }
    public bool Updated { get; set; }
    public int EntryCount { get; set; }
    public List<TocEntryInfo> Entries { get; set; } = new();
}
