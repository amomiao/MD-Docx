using System.IO;
using System.Text;
using System.Text.Json;
using Microsoft.Win32;
using MDSet.Core.Models;

namespace MDSet.Desktop.Agents;

/// <summary> 引导指针文件模型（仅保存用户自定义数据根目录位置，位于 %LocalAppData%\MDSetStudio\bootstrap.json，绝不污染 APP 本体目录） </summary>
public sealed class DataRootBootstrapConfig {
    public string? DataRootDir { get; set; }
}

/// <summary> 桌面宿主设置模型（持久化至 &lt;DataRootDir&gt;\config\settings.json） </summary>
public sealed class DesktopSettings {
    public bool CloseToTray { get; set; } = true;
    public string TrayLeftClickAction { get; set; } = "main";
    public uint QuickNoteHotKeyModifiers { get; set; } = 0x0001 | 0x0004; // Alt + Shift
    public uint QuickNoteHotKeyVk { get; set; } = 0x4E; // 'N'
    public string QuickNoteHotKeyLabel { get; set; } = "Alt+Shift+N";
    public bool QuickNoteTopmost { get; set; } = true;
    public double QuickNoteWidth { get; set; } = 420;
    public double QuickNoteHeight { get; set; } = 520;
    public double? QuickNoteLeft { get; set; }
    public double? QuickNoteTop { get; set; }
    public string? LastWorkspacePath { get; set; }
    public List<string> RecentWorkspaces { get; set; } = new();
}

/// <summary> 数据目录布局诊断信息（供设置页展示 APP 本体与增量数据物理分离状态） </summary>
public sealed class DataRootInfo {
    public string DataRootDir { get; set; } = string.Empty;
    public string DefaultDataRootDir { get; set; } = string.Empty;
    public string ConfigDir { get; set; } = string.Empty;
    public string CacheDir { get; set; } = string.Empty;
    public string WorkspacesDir { get; set; } = string.Empty;
    public string DefaultQuickVaultDir { get; set; } = string.Empty;
    public string AppBinaryDir { get; set; } = string.Empty;
    public bool IsCustomLocation { get; set; }
    public bool RestartRequiredForCache { get; set; }
}

/// <summary> 桌面宿主设置、增量数据根目录隔离与开机自启管理代理 </summary>
public sealed class DesktopSettingsAgent {
    private const string RunRegistrySubKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string RunRegistryValueName = "MDSetStudio";
    private static readonly Encoding Utf8NoBom = new UTF8Encoding(false);

    private readonly string _bootstrapDir;
    private readonly string _bootstrapPath;
    private readonly string _startupWebView2CacheDir;

    public string DefaultDataRootDir { get; }
    public string DataRootDir { get; private set; }
    public string ConfigDir => Path.Combine(DataRootDir, "config");
    public string CacheDir => Path.Combine(DataRootDir, "cache");
    public string WebView2CacheDir => Path.Combine(CacheDir, "WebView2Data");
    public string PreviewCacheDir => Path.Combine(CacheDir, "preview");
    public string WorkspacesDir => Path.Combine(DataRootDir, "workspaces");
    public string DefaultQuickVaultDir => Path.Combine(WorkspacesDir, "QuickVault");
    public string QuickStartWorkspaceDir => Path.Combine(WorkspacesDir, "QuickStart");
    public string SettingsPath => Path.Combine(ConfigDir, "settings.json");
    public string UiPreferencesPath => Path.Combine(ConfigDir, "ui-preferences.json");
    public string QuickNoteStashPath => Path.Combine(ConfigDir, "quicknote-stash.json");
    public bool RestartRequiredForCache => !string.Equals(WebView2CacheDir, _startupWebView2CacheDir, StringComparison.OrdinalIgnoreCase);

    public DesktopSettings Current { get; private set; }

    public DesktopSettingsAgent() {
        _bootstrapDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MDSetStudio");
        Directory.CreateDirectory(_bootstrapDir);
        _bootstrapPath = Path.Combine(_bootstrapDir, "bootstrap.json");

        DefaultDataRootDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "MDSetStudio");
        DataRootDir = ResolveInitialDataRootDir();
        EnsureDataRootLayout();
        MigrateLegacyFlatFilesIfNeeded();

        _startupWebView2CacheDir = WebView2CacheDir;
        Current = LoadInternal();
    }

    /// <summary> 获取当前数据根目录与 APP 本体的物理分离信息 </summary>
    public DataRootInfo GetDataRootInfo() {
        return new DataRootInfo {
            DataRootDir = DataRootDir,
            DefaultDataRootDir = DefaultDataRootDir,
            ConfigDir = ConfigDir,
            CacheDir = CacheDir,
            WorkspacesDir = WorkspacesDir,
            DefaultQuickVaultDir = DefaultQuickVaultDir,
            AppBinaryDir = AppContext.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar),
            IsCustomLocation = !string.Equals(DataRootDir, DefaultDataRootDir, StringComparison.OrdinalIgnoreCase),
            RestartRequiredForCache = RestartRequiredForCache
        };
    }

    /// <summary> 切换工作区与数据缓存根目录（可选迁移现有 config 与 workspaces，不触碰 APP 本体） </summary>
    public DataRootInfo ChangeDataRootDir(string newTargetDir, bool migrateExisting) {
        if (string.IsNullOrWhiteSpace(newTargetDir)) {
            throw new ArgumentException("工作区数据根目录不能为空。", nameof(newTargetDir));
        }

        string nextRoot = Path.GetFullPath(newTargetDir.Trim());
        string appBinRoot = Path.GetFullPath(AppContext.BaseDirectory).TrimEnd(Path.DirectorySeparatorChar);
        if (nextRoot.Equals(appBinRoot, StringComparison.OrdinalIgnoreCase)
            || nextRoot.StartsWith(appBinRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) {
            throw new InvalidOperationException("为保证 APP 本体与增量数据分离，请勿将数据根目录设在应用程序安装目录内部。");
        }

        string prevConfigDir = ConfigDir;
        string prevWorkspacesDir = WorkspacesDir;

        if (!string.Equals(nextRoot, DataRootDir, StringComparison.OrdinalIgnoreCase)) {
            DataRootDir = nextRoot;
            EnsureDataRootLayout();

            if (migrateExisting) {
                CopyDirectoryIfExists(prevConfigDir, ConfigDir);
                CopyDirectoryIfExists(prevWorkspacesDir, WorkspacesDir);
            }

            WriteBootstrapPointer(DataRootDir);
            Save();
        }

        return GetDataRootInfo();
    }

    /// <summary> 重置工作区数据根目录为默认路径（我的文档\MDSetStudio） </summary>
    public DataRootInfo ResetDataRootDir(bool migrateExisting) {
        return ChangeDataRootDir(DefaultDataRootDir, migrateExisting);
    }

    /// <summary> 保存桌面宿主设置到 &lt;DataRootDir&gt;\config\settings.json </summary>
    public void Save() {
        EnsureDataRootLayout();
        string json = JsonSerializer.Serialize(Current, WorkspaceJsonDefaults.Options);
        File.WriteAllText(SettingsPath, json, Utf8NoBom);
    }

    /// <summary> 读取前端 UI 偏好文件（&lt;DataRootDir&gt;\config\ui-preferences.json） </summary>
    public JsonElement? LoadUiPreferences() {
        if (!File.Exists(UiPreferencesPath)) {
            return null;
        }

        try {
            string raw = File.ReadAllText(UiPreferencesPath, Utf8NoBom);
            if (string.IsNullOrWhiteSpace(raw)) {
                return null;
            }

            using JsonDocument doc = JsonDocument.Parse(raw);
            return doc.RootElement.Clone();
        }
        catch {
            return null;
        }
    }

    /// <summary> 持久化前端 UI 偏好（5 域 DPI 缩放、外观、排版等）至 &lt;DataRootDir&gt;\config\ui-preferences.json </summary>
    public void SaveUiPreferences(JsonElement preferences) {
        EnsureDataRootLayout();
        string json = JsonSerializer.Serialize(preferences, WorkspaceJsonDefaults.Options);
        File.WriteAllText(UiPreferencesPath, json, Utf8NoBom);
    }

    /// <summary> 读取速记小窗临时便签库（&lt;DataRootDir&gt;\config\quicknote-stash.json） </summary>
    public JsonElement? LoadQuickNoteStash() {
        if (!File.Exists(QuickNoteStashPath)) {
            return null;
        }

        try {
            string raw = File.ReadAllText(QuickNoteStashPath, Utf8NoBom);
            if (string.IsNullOrWhiteSpace(raw)) {
                return null;
            }

            using JsonDocument doc = JsonDocument.Parse(raw);
            return doc.RootElement.Clone();
        }
        catch {
            return null;
        }
    }

    /// <summary> 保存速记小窗临时便签库 </summary>
    public void SaveQuickNoteStash(JsonElement items) {
        EnsureDataRootLayout();
        string json = JsonSerializer.Serialize(items, WorkspaceJsonDefaults.Options);
        File.WriteAllText(QuickNoteStashPath, json, Utf8NoBom);
    }

    /// <summary> 记录最近打开的工作区（去重并置顶，最多保留 10 条） </summary>
    public void RecordRecentWorkspace(string mdsetPath) {
        if (string.IsNullOrWhiteSpace(mdsetPath)) {
            return;
        }

        string full = Path.GetFullPath(mdsetPath);
        Current.LastWorkspacePath = full;
        Current.RecentWorkspaces.RemoveAll(p => string.Equals(p, full, StringComparison.OrdinalIgnoreCase));
        Current.RecentWorkspaces.Insert(0, full);
        if (Current.RecentWorkspaces.Count > 10) {
            Current.RecentWorkspaces.RemoveRange(10, Current.RecentWorkspaces.Count - 10);
        }

        Save();
    }

    /// <summary> 仅从最近工作区列表中移除指定条目（绝不删除磁盘文件） </summary>
    public List<string> RemoveRecentWorkspace(string mdsetPath) {
        if (!string.IsNullOrWhiteSpace(mdsetPath)) {
            string full = Path.GetFullPath(mdsetPath);
            Current.RecentWorkspaces.RemoveAll(p =>
                string.Equals(p, mdsetPath, StringComparison.OrdinalIgnoreCase)
                || string.Equals(p, full, StringComparison.OrdinalIgnoreCase));
            Save();
        }

        return new List<string>(Current.RecentWorkspaces);
    }

    /// <summary> 检查当前用户注册表是否启用了开机自启 </summary>
    public static bool IsAutoStartEnabled() {
        try {
            using RegistryKey? key = Registry.CurrentUser.OpenSubKey(RunRegistrySubKey, writable: false);
            object? val = key?.GetValue(RunRegistryValueName);
            return val is string str && !string.IsNullOrWhiteSpace(str);
        }
        catch {
            return false;
        }
    }

    /// <summary> 设置当前用户注册表开机自启开关（静默启动至托盘） </summary>
    public static void SetAutoStartEnabled(bool enabled) {
        using RegistryKey? key = Registry.CurrentUser.OpenSubKey(RunRegistrySubKey, writable: true);
        if (key == null) {
            return;
        }

        if (enabled) {
            string? exePath = Environment.ProcessPath;
            if (!string.IsNullOrWhiteSpace(exePath)) {
                key.SetValue(RunRegistryValueName, $"\"{exePath}\" --tray");
            }
        }
        else {
            key.DeleteValue(RunRegistryValueName, throwOnMissingValue: false);
        }
    }

    private string ResolveInitialDataRootDir() {
        if (File.Exists(_bootstrapPath)) {
            try {
                string raw = File.ReadAllText(_bootstrapPath, Utf8NoBom);
                DataRootBootstrapConfig? cfg = JsonSerializer.Deserialize<DataRootBootstrapConfig>(raw, WorkspaceJsonDefaults.Options);
                if (!string.IsNullOrWhiteSpace(cfg?.DataRootDir)) {
                    return Path.GetFullPath(cfg.DataRootDir.Trim());
                }
            }
            catch {
                // 引导指针损坏时安全回退默认路径
            }
        }

        return DefaultDataRootDir;
    }

    private void WriteBootstrapPointer(string targetDataRoot) {
        Directory.CreateDirectory(_bootstrapDir);
        string json = JsonSerializer.Serialize(new DataRootBootstrapConfig {
            DataRootDir = Path.GetFullPath(targetDataRoot)
        }, WorkspaceJsonDefaults.Options);
        File.WriteAllText(_bootstrapPath, json, Utf8NoBom);
    }

    private void EnsureDataRootLayout() {
        Directory.CreateDirectory(DataRootDir);
        Directory.CreateDirectory(ConfigDir);
        Directory.CreateDirectory(CacheDir);
        Directory.CreateDirectory(WebView2CacheDir);
        Directory.CreateDirectory(PreviewCacheDir);
        Directory.CreateDirectory(WorkspacesDir);
    }

    /// <summary> 兼容旧版 %LocalAppData%\MDSetStudio\settings.json 与 QuickVault 平滑迁移 </summary>
    private void MigrateLegacyFlatFilesIfNeeded() {
        string legacySettings = Path.Combine(_bootstrapDir, "settings.json");
        if (File.Exists(legacySettings) && !File.Exists(SettingsPath)) {
            try {
                File.Copy(legacySettings, SettingsPath, overwrite: false);
            }
            catch {
                // 忽略旧版迁移失败
            }
        }

        string legacyVault = Path.Combine(_bootstrapDir, "QuickVault");
        if (Directory.Exists(legacyVault) && !Directory.Exists(DefaultQuickVaultDir)) {
            CopyDirectoryIfExists(legacyVault, DefaultQuickVaultDir);
        }
    }

    private DesktopSettings LoadInternal() {
        if (!File.Exists(SettingsPath)) {
            return new DesktopSettings();
        }

        try {
            string raw = File.ReadAllText(SettingsPath, Utf8NoBom);
            return JsonSerializer.Deserialize<DesktopSettings>(raw, WorkspaceJsonDefaults.Options) ?? new DesktopSettings();
        }
        catch {
            return new DesktopSettings();
        }
    }

    private static void CopyDirectoryIfExists(string sourceDir, string destDir) {
        if (!Directory.Exists(sourceDir)) {
            return;
        }

        Directory.CreateDirectory(destDir);
        string[] files = Directory.GetFiles(sourceDir, "*", SearchOption.AllDirectories);
        for (int i = 0; i < files.Length; i++) {
            string rel = Path.GetRelativePath(sourceDir, files[i]);
            string targetFile = Path.Combine(destDir, rel);
            string? targetParent = Path.GetDirectoryName(targetFile);
            if (!string.IsNullOrEmpty(targetParent)) {
                Directory.CreateDirectory(targetParent);
            }

            if (!File.Exists(targetFile)) {
                File.Copy(files[i], targetFile, overwrite: false);
            }
        }
    }
}
