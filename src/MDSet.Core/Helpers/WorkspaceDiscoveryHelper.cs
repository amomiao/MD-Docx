using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using MDSet.Core.Controllers;
using MDSet.Core.Models;

namespace MDSet.Core.Helpers;

/// <summary> 工作区自动发现与设置只读探测工具（与桌面端 bootstrap.json / settings.json 布局完全一致，零 WPF 依赖） </summary>
public static class WorkspaceDiscoveryHelper {
    private static readonly Encoding Utf8NoBom = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false);

    /// <summary> 探测 MDSet Studio 数据根目录与最近工作区配置 </summary>
    public static DataRootDiscoveryInfo DiscoverDataRoot(string? overrideBootstrapDir = null) {
        string bootstrapDir = string.IsNullOrWhiteSpace(overrideBootstrapDir)
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MDSetStudio")
            : Path.GetFullPath(overrideBootstrapDir);

        string bootstrapPath = Path.Combine(bootstrapDir, "bootstrap.json");
        string defaultDataRoot = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "MDSetStudio");
        string dataRootDir = defaultDataRoot;

        if (File.Exists(bootstrapPath)) {
            try {
                string raw = File.ReadAllText(bootstrapPath, Utf8NoBom);
                using JsonDocument doc = JsonDocument.Parse(raw);
                if (doc.RootElement.TryGetProperty("dataRootDir", out JsonElement prop)
                    && prop.ValueKind == JsonValueKind.String) {
                    string? configured = prop.GetString();
                    if (!string.IsNullOrWhiteSpace(configured)) {
                        dataRootDir = Path.GetFullPath(configured.Trim());
                    }
                }
            }
            catch {
                dataRootDir = defaultDataRoot;
            }
        }

        string configDir = Path.Combine(dataRootDir, "config");
        string workspacesDir = Path.Combine(dataRootDir, "workspaces");
        string settingsPath = Path.Combine(configDir, "settings.json");

        DataRootDiscoveryInfo info = new() {
            DataRootDir = dataRootDir,
            ConfigDir = configDir,
            WorkspacesDir = workspacesDir,
            SettingsPath = settingsPath
        };

        if (File.Exists(settingsPath)) {
            try {
                string raw = File.ReadAllText(settingsPath, Utf8NoBom);
                using JsonDocument doc = JsonDocument.Parse(raw);
                if (doc.RootElement.TryGetProperty("lastWorkspacePath", out JsonElement lastProp)
                    && lastProp.ValueKind == JsonValueKind.String) {
                    string? lastVal = lastProp.GetString();
                    if (!string.IsNullOrWhiteSpace(lastVal)) {
                        info.LastWorkspacePath = Path.GetFullPath(lastVal.Trim());
                    }
                }

                if (doc.RootElement.TryGetProperty("recentWorkspaces", out JsonElement recentProp)
                    && recentProp.ValueKind == JsonValueKind.Array) {
                    foreach (JsonElement item in recentProp.EnumerateArray()) {
                        if (item.ValueKind == JsonValueKind.String) {
                            string? val = item.GetString();
                            if (!string.IsNullOrWhiteSpace(val)) {
                                info.RecentWorkspaces.Add(Path.GetFullPath(val.Trim()));
                            }
                        }
                    }
                }
            }
            catch {
                // 忽略损坏配置，继续回退探测
            }
        }

        return info;
    }

    /// <summary> 枚举全部可用工作区（合并 settings.json 最近列表与 workspaces/ 目录下项目） </summary>
    public static List<WorkspaceSummaryInfo> ListWorkspaces(string? overrideBootstrapDir = null) {
        DataRootDiscoveryInfo discovery = DiscoverDataRoot(overrideBootstrapDir);
        Dictionary<string, WorkspaceSummaryInfo> map = new(StringComparer.OrdinalIgnoreCase);

        if (!string.IsNullOrWhiteSpace(discovery.LastWorkspacePath) && File.Exists(discovery.LastWorkspacePath)) {
            TryAddWorkspaceSummary(discovery.LastWorkspacePath, "recent", isLastActive: true, map);
        }

        for (int i = 0; i < discovery.RecentWorkspaces.Count; i++) {
            string path = discovery.RecentWorkspaces[i];
            if (File.Exists(path)) {
                bool isLast = string.Equals(path, discovery.LastWorkspacePath, StringComparison.OrdinalIgnoreCase);
                TryAddWorkspaceSummary(path, "recent", isLast, map);
            }
        }

        if (Directory.Exists(discovery.WorkspacesDir)) {
            string[] mdsets = Directory.GetFiles(discovery.WorkspacesDir, "*.mdset", SearchOption.AllDirectories);
            Array.Sort(mdsets, StringComparer.OrdinalIgnoreCase);
            for (int i = 0; i < mdsets.Length; i++) {
                string full = Path.GetFullPath(mdsets[i]);
                if (!map.ContainsKey(full)) {
                    bool isLast = string.Equals(full, discovery.LastWorkspacePath, StringComparison.OrdinalIgnoreCase);
                    TryAddWorkspaceSummary(full, "workspacesDir", isLast, map);
                }
            }
        }

        List<WorkspaceSummaryInfo> list = new(map.Values);
        list.Sort((a, b) => {
            if (a.IsLastActive != b.IsLastActive) {
                return a.IsLastActive ? -1 : 1;
            }

            return string.Compare(a.Title, b.Title, StringComparison.OrdinalIgnoreCase);
        });
        return list;
    }

    /// <summary> 按优先级解析目标 .mdset 文件路径：显式参数 > 环境变量 > cwd 向上探测项目本地语料库 > settings.json 最近工作区 </summary>
    public static string ResolveWorkspaceMdsetPath(
        string? explicitWorkspace,
        string? envWorkspace,
        out string resolvedSource,
        string? overrideBootstrapDir = null,
        string? overrideCwd = null,
        bool requireLocal = false) {
        if (!string.IsNullOrWhiteSpace(explicitWorkspace)) {
            resolvedSource = "explicit";
            return ResolvePathOrDirectoryToMdset(explicitWorkspace);
        }

        if (!string.IsNullOrWhiteSpace(envWorkspace)) {
            resolvedSource = "env";
            return ResolvePathOrDirectoryToMdset(envWorkspace);
        }

        string startDir = string.IsNullOrWhiteSpace(overrideCwd) ? Directory.GetCurrentDirectory() : overrideCwd;
        string? localMdset = FindLocalProjectCorpusMdset(startDir);
        if (!string.IsNullOrWhiteSpace(localMdset)) {
            resolvedSource = "localProject";
            return localMdset;
        }

        if (requireLocal) {
            throw new FileNotFoundException(
                $"未在当前目录及其祖先目录检测到项目本地语料库 (.vibe/Corpus/*.mdset 或 Assets/.vibe/Corpus/*.mdset)，已按 --require-local 拦截回退至全局最近工作区。请显式传入 --workspace <路径> 或先创建本地语料库。");
        }

        DataRootDiscoveryInfo discovery = DiscoverDataRoot(overrideBootstrapDir);
        if (!string.IsNullOrWhiteSpace(discovery.LastWorkspacePath) && File.Exists(discovery.LastWorkspacePath)) {
            resolvedSource = "lastWorkspace";
            return discovery.LastWorkspacePath;
        }

        for (int i = 0; i < discovery.RecentWorkspaces.Count; i++) {
            if (File.Exists(discovery.RecentWorkspaces[i])) {
                resolvedSource = "recentWorkspace";
                return discovery.RecentWorkspaces[i];
            }
        }

        throw new FileNotFoundException("未找到默认工作区。请通过 --workspace <目录或.mdset路径> 指定，或设置 MDSET_WORKSPACE 环境变量。");
    }

    /// <summary> 从指定目录向上逐级探测项目本地语料库（支持 .vibe/Corpus/*.mdset 与 Unity Assets/.vibe/Corpus/*.mdset） </summary>
    public static string? FindLocalProjectCorpusMdset(string startDir) {
        if (string.IsNullOrWhiteSpace(startDir)) {
            return null;
        }

        DirectoryInfo? dir;
        try {
            dir = new DirectoryInfo(Path.GetFullPath(startDir));
        }
        catch {
            return null;
        }

        string[] candidateRelDirs = new[] {
            Path.Combine(".vibe", "Corpus"),
            Path.Combine("Assets", ".vibe", "Corpus")
        };

        while (dir != null && dir.Exists) {
            for (int i = 0; i < candidateRelDirs.Length; i++) {
                string corpusDir = Path.Combine(dir.FullName, candidateRelDirs[i]);
                if (!Directory.Exists(corpusDir)) {
                    continue;
                }

                string[] mdsets = Directory.GetFiles(corpusDir, "*.mdset", SearchOption.TopDirectoryOnly);
                if (mdsets.Length == 1) {
                    return Path.GetFullPath(mdsets[0]);
                }

                if (mdsets.Length > 1) {
                    throw new InvalidOperationException($"检测到多个本地语料库清单，请通过 --workspace 显式指定: {corpusDir}");
                }
            }

            dir = dir.Parent;
        }

        return null;
    }

    /// <summary> 将指定路径（.mdset 文件或包含唯一 .mdset 的目录）解析为规范化 .mdset 绝对路径 </summary>
    public static string ResolvePathOrDirectoryToMdset(string rawPath) {
        if (string.IsNullOrWhiteSpace(rawPath)) {
            throw new ArgumentException("工作区路径不能为空。", nameof(rawPath));
        }

        string full = Path.GetFullPath(rawPath.Trim());
        if (File.Exists(full)) {
            if (!full.EndsWith(".mdset", StringComparison.OrdinalIgnoreCase)) {
                throw new InvalidDataException($"指定文件不是 .mdset 工作区清单: {full}");
            }

            return full;
        }

        if (Directory.Exists(full)) {
            string[] candidates = Directory.GetFiles(full, "*.mdset", SearchOption.TopDirectoryOnly);
            if (candidates.Length == 0) {
                throw new FileNotFoundException($"目录中未找到 *.mdset 清单文件: {full}", full);
            }

            if (candidates.Length > 1) {
                throw new InvalidOperationException($"目录中存在多个 *.mdset 清单文件，请明确指定具体文件路径: {full}");
            }

            return Path.GetFullPath(candidates[0]);
        }

        throw new FileNotFoundException($"工作区路径不存在: {full}", full);
    }

    /// <summary> 将新建或指定工作区注册进桌面端 settings.json 的最近列表（无损保留其他配置项） </summary>
    public static bool TryRegisterRecentWorkspace(string mdsetPath, string? overrideBootstrapDir = null) {
        try {
            RegisterRecentWorkspace(mdsetPath, overrideBootstrapDir);
            return true;
        }
        catch {
            return false;
        }
    }

    /// <summary> 将新建或指定工作区注册进桌面端 settings.json 的最近列表（失败时抛出原始异常便于诊断） </summary>
    public static void RegisterRecentWorkspace(string mdsetPath, string? overrideBootstrapDir = null) {
        if (string.IsNullOrWhiteSpace(mdsetPath) || !File.Exists(mdsetPath)) {
            throw new FileNotFoundException("待注册的 .mdset 文件不存在。", mdsetPath);
        }

        string full = Path.GetFullPath(mdsetPath);
        DataRootDiscoveryInfo discovery = DiscoverDataRoot(overrideBootstrapDir);
        Directory.CreateDirectory(discovery.ConfigDir);

        JsonObject rootObj;
        if (File.Exists(discovery.SettingsPath)) {
            string raw = File.ReadAllText(discovery.SettingsPath, Utf8NoBom);
            rootObj = JsonNode.Parse(raw) as JsonObject ?? new JsonObject();
        }
        else {
            rootObj = new JsonObject();
        }

        List<string> recentList = new();
        if (rootObj["recentWorkspaces"] is JsonArray existingArr) {
            for (int i = 0; i < existingArr.Count; i++) {
                string? item = existingArr[i]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(item) && !string.Equals(item, full, StringComparison.OrdinalIgnoreCase)) {
                    recentList.Add(item);
                }
            }
        }

        recentList.Insert(0, full);
        if (recentList.Count > 10) {
            recentList.RemoveRange(10, recentList.Count - 10);
        }

        JsonArray nextArr = new();
        for (int i = 0; i < recentList.Count; i++) {
            nextArr.Add(JsonValue.Create(recentList[i]));
        }

        rootObj["lastWorkspacePath"] = JsonValue.Create(full);
        rootObj["recentWorkspaces"] = nextArr;

        string json = rootObj.ToJsonString(WorkspaceJsonDefaults.Options);
        string tempPath = discovery.SettingsPath + "." + Guid.NewGuid().ToString("N") + ".tmp";
        File.WriteAllText(tempPath, json, Utf8NoBom);
        File.Move(tempPath, discovery.SettingsPath, overwrite: true);
    }

    private static void TryAddWorkspaceSummary(
        string mdsetPath,
        string source,
        bool isLastActive,
        Dictionary<string, WorkspaceSummaryInfo> map) {
        try {
            WorkspaceOpenResult opened = WorkspaceController.OpenProject(mdsetPath);
            int totalPages = CountPages(opened.Manifest.Pages);
            map[opened.MdsetPath] = new WorkspaceSummaryInfo {
                Title = opened.Manifest.Title,
                RootDir = opened.RootDir,
                MdsetPath = opened.MdsetPath,
                PageCount = totalPages,
                IsLastActive = isLastActive,
                Source = source
            };
        }
        catch {
            // 跳过损坏或无权访问的清单
        }
    }

    private static int CountPages(List<PageNode>? nodes) {
        if (nodes == null || nodes.Count == 0) {
            return 0;
        }

        int count = 0;
        for (int i = 0; i < nodes.Count; i++) {
            count++;
            if (nodes[i].Children != null && nodes[i].Children!.Count > 0) {
                count += CountPages(nodes[i].Children);
            }
        }

        return count;
    }
}
