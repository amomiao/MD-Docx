using System.Diagnostics;
using System.IO;
using System.Text.Json;
using System.Windows;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;
using MDSet.Core.Agents;
using MDSet.Core.Controllers;
using MDSet.Core.Helpers;
using MDSet.Core.Models;
using MDSet.Desktop.Agents;
using WinForms = System.Windows.Forms;

namespace MDSet.Desktop.Controllers;

/// <summary> JSON-RPC 入站信封 </summary>
public sealed class RpcRequestEnvelope {
    public string Id { get; set; } = string.Empty;
    public string Method { get; set; } = string.Empty;
    public JsonElement Params { get; set; }
}

/// <summary> JSON-RPC 出站响应信封 </summary>
public sealed class RpcResponseEnvelope {
    public string Id { get; set; } = string.Empty;
    public bool Ok { get; set; }
    public object? Result { get; set; }
    public string? Error { get; set; }
    public string? ErrorCode { get; set; }
}

/// <summary> 后端主动推送至 WebView 的事件信封 </summary>
public sealed class RpcPushEventEnvelope {
    public string Event { get; set; } = string.Empty;
    public object? Payload { get; set; }
}

/// <summary> 前后端 IPC 路由控制器：对接 IWorkspaceBridge 与 IQuickNoteBridge 全部契约 </summary>
public sealed class WorkspaceBridgeController : IDisposable {
    private readonly DesktopSettingsAgent _settingsAgent;
    private readonly WorkspaceWatcherAgent _watcherAgent;
    private readonly List<string> _tempPreviewDirsList = new();
    private readonly List<CoreWebView2> _attachedWebViewsList = new();
    private readonly object _webViewLock = new();

    private WorkspaceOpenResult? _activeWorkspace;
    private bool _disposed;

    public Action? ShowMainWindowHandler { get; set; }
    public Action? ShowQuickNoteHandler { get; set; }
    public Action? HideQuickNoteHandler { get; set; }
    public Action<string>? UpdateMainWindowTitleHandler { get; set; }
    public Action? RestartAppHandler { get; set; }
    public Action<bool>? SetQuickNoteTopmostHandler { get; set; }
    public Action? StartQuickNoteDragHandler { get; set; }
    public Func<bool?, bool>? ToggleQuickNoteMiniHandler { get; set; }
    public Action? RefreshTrayMenuHandler { get; set; }

    public string? ActiveWorkspaceRoot => _activeWorkspace?.RootDir;
    public string? ActiveMdsetPath => _activeWorkspace?.MdsetPath;
    public string? ActiveWorkspaceTitle => _activeWorkspace?.Manifest.Title;

    public WorkspaceBridgeController(DesktopSettingsAgent settingsAgent) {
        _settingsAgent = settingsAgent;
        _watcherAgent = new WorkspaceWatcherAgent(debounceMs: 300, defaultSelfWriteTtlMs: 1500);
        _watcherAgent.ExternalFileChangedEvt += OnExternalFileChanged;
    }

    /// <summary> 绑定一个 WebView2 实例接收 JSON-RPC 消息 </summary>
    public void AttachWebView(CoreWebView2 coreWebView) {
        lock (_webViewLock) {
            if (!_attachedWebViewsList.Contains(coreWebView)) {
                _attachedWebViewsList.Add(coreWebView);
            }
        }

        coreWebView.WebMessageReceived += async (_, args) => {
            string rawJson = args.WebMessageAsJson;
            await HandleWebMessageAsync(coreWebView, rawJson);
        };
    }

    /// <summary> 向所有已挂载 WebView 广播事件 </summary>
    public void BroadcastEvent(string eventName, object? payload) {
        string json = JsonSerializer.Serialize(new RpcPushEventEnvelope {
            Event = eventName,
            Payload = payload
        }, WorkspaceJsonDefaults.Options);

        List<CoreWebView2> snapshot;
        lock (_webViewLock) {
            snapshot = new List<CoreWebView2>(_attachedWebViewsList);
        }

        System.Windows.Application.Current?.Dispatcher.BeginInvoke(() => {
            for (int i = 0; i < snapshot.Count; i++) {
                try {
                    snapshot[i].PostWebMessageAsJson(json);
                }
                catch {
                    // 忽略已卸载 WebView
                }
            }
        });
    }

    /// <summary> 响应命令行或单实例转发打开 .mdset 或 *.mdset.zip </summary>
    public void HandleShellOpenPath(string filePath) {
        if (string.IsNullOrWhiteSpace(filePath) || !File.Exists(filePath)) {
            return;
        }

        string full = Path.GetFullPath(filePath);
        ShowMainWindowHandler?.Invoke();
        BroadcastEvent("shellOpenPath", new { path = full });
    }

    /// <summary> 清理应用生命周期内创建的全部预览缓存目录 </summary>
    public void CleanupAllTempPreviews() {
        for (int i = 0; i < _tempPreviewDirsList.Count; i++) {
            try {
                ArchiveController.CleanupTempPreviewDir(_tempPreviewDirsList[i], _settingsAgent.PreviewCacheDir);
            }
            catch {
                // 忽略清理异常
            }
        }

        _tempPreviewDirsList.Clear();
    }

    public void Dispose() {
        if (_disposed) {
            return;
        }

        _disposed = true;
        _watcherAgent.Dispose();
        CleanupAllTempPreviews();
    }

    private void OnExternalFileChanged(string relativePath) {
        BroadcastEvent("externalFileChanged", new { relativePath });
    }

    private async Task HandleWebMessageAsync(CoreWebView2 webView, string rawJson) {
        RpcRequestEnvelope? req;
        try {
            req = JsonSerializer.Deserialize<RpcRequestEnvelope>(rawJson, WorkspaceJsonDefaults.Options);
        }
        catch {
            return;
        }

        if (req == null || string.IsNullOrWhiteSpace(req.Method)) {
            return;
        }

        RpcResponseEnvelope resp = new() { Id = req.Id };
        try {
            resp.Result = await DispatchMethodAsync(req.Method, req.Params);
            resp.Ok = true;
        }
        catch (ArchivePasswordRequiredException ex) {
            resp.Ok = false;
            resp.Error = ex.Message;
            resp.ErrorCode = "PASSWORD_REQUIRED";
        }
        catch (ArchiveAuthenticationException ex) {
            resp.Ok = false;
            resp.Error = ex.Message;
            resp.ErrorCode = "AUTH_FAILED";
        }
        catch (UnsafePathException ex) {
            resp.Ok = false;
            resp.Error = ex.Message;
            resp.ErrorCode = "UNSAFE_PATH";
        }
        catch (Exception ex) {
            resp.Ok = false;
            resp.Error = ex.Message;
            resp.ErrorCode = "INTERNAL_ERROR";
        }

        string respJson = JsonSerializer.Serialize(resp, WorkspaceJsonDefaults.Options);
        System.Windows.Application.Current?.Dispatcher.BeginInvoke(() => {
            try {
                webView.PostWebMessageAsJson(respJson);
            }
            catch {
                // 忽略窗口关闭后的异步回调
            }
        });
    }

    private async Task<object?> DispatchMethodAsync(string method, JsonElement p) {
        switch (method) {
            case "workspace.openProject": {
                string? mdsetPath = GetOptionalString(p, "mdsetPath");
                if (string.IsNullOrWhiteSpace(mdsetPath)) {
                    mdsetPath = _settingsAgent.Current.LastWorkspacePath;
                }

                if (string.IsNullOrWhiteSpace(mdsetPath) || !File.Exists(mdsetPath)) {
                    WorkspaceOpenResult quickStart = WorkspaceController.EnsureQuickStartWorkspace(_settingsAgent.QuickStartWorkspaceDir);
                    ActivateWorkspace(quickStart, recordRecent: true);
                    return quickStart;
                }

                WorkspaceOpenResult opened = WorkspaceController.OpenProject(mdsetPath);
                ActivateWorkspace(opened, recordRecent: true);
                return opened;
            }

            case "workspace.openQuickStart": {
                WorkspaceOpenResult quickStart = WorkspaceController.EnsureQuickStartWorkspace(_settingsAgent.QuickStartWorkspaceDir);
                ActivateWorkspace(quickStart, recordRecent: true);
                return quickStart;
            }

            case "workspace.create": {
                string targetDir = GetRequiredString(p, "targetDir");
                string title = GetRequiredString(p, "title");
                WorkspaceOpenResult created = WorkspaceController.CreateWorkspace(targetDir, title);
                ActivateWorkspace(created, recordRecent: true);
                return created;
            }

            case "workspace.saveManifest": {
                WorkspaceOpenResult ws = RequireWritableWorkspace();
                ProjectManifest manifest = p.GetProperty("manifest").Deserialize<ProjectManifest>(WorkspaceJsonDefaults.Options)
                    ?? throw new InvalidDataException("manifest 参数无效。");
                string relMdset = PathGuardHelper.ToRelativeSlashPath(ws.RootDir, ws.MdsetPath);
                _watcherAgent.RegisterInternalWrite(relMdset);
                WorkspaceController.SaveManifest(ws.MdsetPath, manifest);
                ws.Manifest = manifest;
                return new { saved = true };
            }

            case "workspace.readPage": {
                WorkspaceOpenResult ws = RequireWorkspace();
                string relativePath = GetRequiredString(p, "relativePath");
                string markdown = WorkspaceController.ReadPage(ws.RootDir, relativePath);
                return new { markdown };
            }

            case "workspace.savePage": {
                WorkspaceOpenResult ws = RequireWritableWorkspace();
                string relativePath = GetRequiredString(p, "relativePath");
                string markdown = GetRequiredString(p, "markdown");
                _watcherAgent.RegisterInternalWrite(relativePath);
                WorkspaceController.SavePage(ws.RootDir, relativePath, markdown);
                return new { saved = true };
            }

            case "workspace.deletePage": {
                WorkspaceOpenResult ws = RequireWritableWorkspace();
                string relativePath = GetRequiredString(p, "relativePath");
                _watcherAgent.RegisterInternalWrite(relativePath);
                bool deleted = WorkspaceController.DeletePageFile(ws.RootDir, relativePath);
                return new { deleted };
            }

            case "workspace.saveAsset": {
                WorkspaceOpenResult ws = RequireWritableWorkspace();
                string fileName = GetRequiredString(p, "fileName");
                string base64 = GetRequiredString(p, "base64");
                byte[] bytes = Convert.FromBase64String(base64);
                return WorkspaceController.SaveAsset(ws.RootDir, ws.Manifest.AssetsDir, fileName, bytes);
            }

            case "workspace.loadComments": {
                WorkspaceOpenResult ws = RequireWorkspace();
                string? pageId = GetOptionalString(p, "pageId");
                return WorkspaceController.LoadComments(ws.RootDir, pageId);
            }

            case "workspace.saveComments": {
                WorkspaceOpenResult ws = RequireWritableWorkspace();
                string pageId = GetRequiredString(p, "pageId");
                List<CommentThread> threads = p.GetProperty("threads").Deserialize<List<CommentThread>>(WorkspaceJsonDefaults.Options)
                    ?? new List<CommentThread>();
                _watcherAgent.RegisterInternalWrite("meta/comments.json");
                WorkspaceController.SaveComments(ws.RootDir, pageId, threads);
                return new { saved = true };
            }

            case "workspace.scanHealth": {
                WorkspaceOpenResult ws = RequireWorkspace();
                return HealthScannerHelper.Scan(ws.RootDir, ws.Manifest);
            }

            case "workspace.cleanOrphanAssets": {
                WorkspaceOpenResult ws = RequireWritableWorkspace();
                int count = HealthScannerHelper.CleanOrphanAssets(ws.RootDir, ws.Manifest);
                return new { deletedCount = count };
            }

            case "workspace.revealInExplorer": {
                WorkspaceOpenResult ws = RequireWorkspace();
                string? relativePath = GetOptionalString(p, "relativePath");
                string target = string.IsNullOrWhiteSpace(relativePath)
                    ? ws.RootDir
                    : PathGuardHelper.ResolveSafePath(ws.RootDir, relativePath);
                if (File.Exists(target)) {
                    Process.Start("explorer.exe", $"/select,\"{target}\"");
                }
                else if (Directory.Exists(target)) {
                    Process.Start("explorer.exe", $"\"{target}\"");
                }

                return new { opened = true };
            }

            case "workspace.openExternalFile": {
                WorkspaceOpenResult ws = RequireWorkspace();
                string relativePath = GetRequiredString(p, "relativePath");
                string full = PathGuardHelper.ResolveSafePath(ws.RootDir, relativePath);
                if (!File.Exists(full)) {
                    throw new FileNotFoundException($"找不到文件: {relativePath}", full);
                }

                Process.Start(new ProcessStartInfo(full) { UseShellExecute = true });
                return new { opened = true };
            }

            case "workspace.listAssets": {
                WorkspaceOpenResult ws = RequireWorkspace();
                return HealthScannerHelper.ListAssets(ws.RootDir, ws.Manifest);
            }

            case "workspace.findBacklinks": {
                WorkspaceOpenResult ws = RequireWorkspace();
                string relativePath = GetRequiredString(p, "relativePath");
                return HealthScannerHelper.FindBacklinks(ws.RootDir, ws.Manifest, relativePath);
            }

            case "window.openQuickNote":
                ShowQuickNoteHandler?.Invoke();
                return new { ok = true };

            case "window.setTitle": {
                string title = GetOptionalString(p, "title") ?? string.Empty;
                UpdateMainWindowTitleHandler?.Invoke(title);
                return new { ok = true };
            }

            case "archive.export": {
                WorkspaceOpenResult ws = RequireWorkspace();
                ExportArchiveOptions opts = p.GetProperty("options").Deserialize<ExportArchiveOptions>(WorkspaceJsonDefaults.Options)
                    ?? throw new InvalidDataException("导出参数无效。");
                return await Task.Run(() => ArchiveController.ExportArchive(ws.RootDir, ws.MdsetPath, opts));
            }

            case "archive.isEncrypted": {
                string zipPath = GetRequiredString(p, "zipPath");
                return new { isEncrypted = ArchiveController.IsEncryptedArchive(zipPath) };
            }

            case "archive.restore": {
                string zipPath = GetRequiredString(p, "zipPath");
                string targetParentDir = GetRequiredString(p, "targetParentDir");
                string? password = GetOptionalString(p, "password");
                RestoreArchiveResult restored = await Task.Run(() =>
                    ArchiveController.RestoreArchive(zipPath, targetParentDir, password, createSubDirectory: true));
                WorkspaceOpenResult opened = WorkspaceController.OpenProject(restored.MdsetPath);
                ActivateWorkspace(opened, recordRecent: true);
                return new { mdsetPath = restored.MdsetPath, workspace = opened };
            }

            case "archive.openPreview": {
                string zipPath = GetRequiredString(p, "zipPath");
                string? password = GetOptionalString(p, "password");
                WorkspaceOpenResult preview = await Task.Run(() =>
                    ArchiveController.OpenArchiveAsReadOnlyPreview(zipPath, password, _settingsAgent.PreviewCacheDir));
                _tempPreviewDirsList.Add(preview.RootDir);
                ActivateWorkspace(preview, recordRecent: false);
                return preview;
            }

            case "dialog.pickMdsetFile":
                return await RunOnUiThreadAsync(() => {
                    Microsoft.Win32.OpenFileDialog dlg = new() {
                        Title = "打开 MDSet 工作区 (*.mdset)",
                        Filter = "MDSet 项目文件 (*.mdset)|*.mdset|所有文件 (*.*)|*.*"
                    };
                    string? picked = dlg.ShowDialog() == true ? dlg.FileName : null;
                    return new { path = picked };
                });

            case "dialog.pickArchiveFile":
                return await RunOnUiThreadAsync(() => {
                    Microsoft.Win32.OpenFileDialog dlg = new() {
                        Title = "选择归档分发包 (*.mdset.zip)",
                        Filter = "MDSet 归档包 (*.mdset.zip)|*.mdset.zip|ZIP 压缩包 (*.zip)|*.zip"
                    };
                    string? picked = dlg.ShowDialog() == true ? dlg.FileName : null;
                    return new { path = picked };
                });

            case "dialog.pickSaveArchive": {
                string defaultName = GetOptionalString(p, "defaultName") ?? "MDSet_Export.mdset.zip";
                return await RunOnUiThreadAsync(() => {
                    Microsoft.Win32.SaveFileDialog dlg = new() {
                        Title = "导出分发包 (*.mdset.zip)",
                        FileName = defaultName,
                        Filter = "MDSet 归档包 (*.mdset.zip)|*.mdset.zip"
                    };
                    string? picked = dlg.ShowDialog() == true ? dlg.FileName : null;
                    return new { path = picked };
                });
            }

            case "dialog.pickSaveFile": {
                string defaultName = GetOptionalString(p, "defaultName") ?? "export.md";
                string filterLabel = GetOptionalString(p, "filterLabel") ?? "所有文件";
                string extension = (GetOptionalString(p, "extension") ?? "").TrimStart('.');
                string filter = string.IsNullOrWhiteSpace(extension)
                    ? "所有文件 (*.*)|*.*"
                    : $"{filterLabel} (*.{extension})|*.{extension}|所有文件 (*.*)|*.*";
                return await RunOnUiThreadAsync(() => {
                    Microsoft.Win32.SaveFileDialog dlg = new() {
                        Title = $"导出为 {filterLabel}",
                        FileName = defaultName,
                        Filter = filter
                    };
                    string? picked = dlg.ShowDialog() == true ? dlg.FileName : null;
                    return new { path = picked };
                });
            }

            case "workspace.writeExportFile": {
                string targetPath = GetRequiredString(p, "targetPath");
                string content = GetRequiredString(p, "content");
                bool isBase64 = p.TryGetProperty("isBase64", out JsonElement bEl) && bEl.GetBoolean();
                string fullTarget = Path.GetFullPath(targetPath);
                string? dir = Path.GetDirectoryName(fullTarget);
                if (!string.IsNullOrEmpty(dir)) {
                    Directory.CreateDirectory(dir);
                }

                byte[] bytes = isBase64 ? Convert.FromBase64String(content) : new System.Text.UTF8Encoding(false).GetBytes(content);
                File.WriteAllBytes(fullTarget, bytes);
                return new { outputPath = fullTarget, bytes = bytes.LongLength };
            }

            case "workspace.exportSingleMarkdown": {
                if (_activeWorkspace == null) {
                    throw new InvalidOperationException("当前未打开工作区，无法导出 Markdown。");
                }

                string targetPath = GetRequiredString(p, "targetPath");
                bool includeToc = !p.TryGetProperty("includeToc", out JsonElement tocEl) || tocEl.GetBoolean();
                string? singlePageRel = GetOptionalString(p, "pageRelativePath");
                return await Task.Run(() =>
                    WorkspaceExportHelper.ExportSingleMarkdown(_activeWorkspace, targetPath, includeToc, singlePageRel));
            }

            case "dialog.pickFolder": {
                string description = GetOptionalString(p, "description") ?? "选择本地目录";
                return await RunOnUiThreadAsync(() => {
                    using WinForms.FolderBrowserDialog dlg = new() {
                        Description = description,
                        UseDescriptionForTitle = true
                    };
                    string? picked = dlg.ShowDialog() == WinForms.DialogResult.OK ? dlg.SelectedPath : null;
                    return new { path = picked };
                });
            }

            case "desktop.getSettings":
                return new {
                    settings = _settingsAgent.Current,
                    autoStart = DesktopSettingsAgent.IsAutoStartEnabled(),
                    dataRoot = _settingsAgent.GetDataRootInfo()
                };

            case "desktop.saveSettings": {
                if (p.TryGetProperty("closeToTray", out JsonElement ctEl)) {
                    _settingsAgent.Current.CloseToTray = ctEl.GetBoolean();
                }

                if (p.TryGetProperty("trayLeftClickAction", out JsonElement actEl) && actEl.ValueKind == JsonValueKind.String) {
                    _settingsAgent.Current.TrayLeftClickAction = actEl.GetString() ?? "main";
                }

                if (p.TryGetProperty("autoStart", out JsonElement autoEl)) {
                    DesktopSettingsAgent.SetAutoStartEnabled(autoEl.GetBoolean());
                }

                _settingsAgent.Save();
                RefreshTrayMenuHandler?.Invoke();
                return new { saved = true };
            }

            case "desktop.removeRecentWorkspace": {
                string path = GetRequiredString(p, "mdsetPath");
                List<string> updated = _settingsAgent.RemoveRecentWorkspace(path);
                RefreshTrayMenuHandler?.Invoke();
                return new { recentWorkspaces = updated };
            }

            case "desktop.getDataRootInfo":
                return _settingsAgent.GetDataRootInfo();

            case "desktop.setDataRootDir": {
                string targetDir = GetRequiredString(p, "targetDir");
                bool migrate = !p.TryGetProperty("migrateExisting", out JsonElement mEl) || mEl.GetBoolean();
                return _settingsAgent.ChangeDataRootDir(targetDir, migrate);
            }

            case "desktop.resetDataRootDir": {
                bool migrate = !p.TryGetProperty("migrateExisting", out JsonElement mEl) || mEl.GetBoolean();
                return _settingsAgent.ResetDataRootDir(migrate);
            }

            case "desktop.openDirectory": {
                string dirPath = GetRequiredString(p, "path");
                if (Directory.Exists(dirPath)) {
                    Process.Start("explorer.exe", $"\"{dirPath}\"");
                }

                return new { opened = true };
            }

            case "desktop.restartApp":
                RestartAppHandler?.Invoke();
                return new { restarting = true };

            case "desktop.getUiPreferences":
                return new { preferences = _settingsAgent.LoadUiPreferences() };

            case "desktop.saveUiPreferences": {
                if (p.TryGetProperty("preferences", out JsonElement prefEl)) {
                    _settingsAgent.SaveUiPreferences(prefEl);
                }

                return new { saved = true };
            }

            case "quickNote.getContext":
                return new {
                    hasActiveWorkspace = _activeWorkspace != null && !_activeWorkspace.IsReadOnlyPreview,
                    workspaceTitle = _activeWorkspace?.Manifest.Title ?? "QuickVault 默认速记库",
                    workspaceRoot = _activeWorkspace?.RootDir,
                    topmost = _settingsAgent.Current.QuickNoteTopmost,
                    hotKeyLabel = _settingsAgent.Current.QuickNoteHotKeyLabel
                };

            case "quickNote.saveAsset": {
                string fileName = GetRequiredString(p, "fileName");
                string base64 = GetRequiredString(p, "base64");
                bool useVault = p.TryGetProperty("useDefaultVault", out JsonElement uvEl) && uvEl.GetBoolean();
                byte[] bytes = Convert.FromBase64String(base64);

                string targetRoot;
                string assetsDir;
                if (useVault || _activeWorkspace == null || _activeWorkspace.IsReadOnlyPreview) {
                    WorkspaceOpenResult vault = WorkspaceController.EnsureDefaultQuickVault(_settingsAgent.DefaultQuickVaultDir);
                    targetRoot = vault.RootDir;
                    assetsDir = vault.Manifest.AssetsDir;
                }
                else {
                    targetRoot = _activeWorkspace.RootDir;
                    assetsDir = _activeWorkspace.Manifest.AssetsDir;
                }

                return WorkspaceController.SaveAsset(targetRoot, assetsDir, fileName, bytes);
            }

            case "quickNote.deliver": {
                string markdown = GetRequiredString(p, "markdown");
                string strategyStr = GetOptionalString(p, "strategy") ?? "appendDaily";
                bool useVault = p.TryGetProperty("useDefaultVault", out JsonElement uvEl) && uvEl.GetBoolean();
                E_QuickNoteStrategy strategy = string.Equals(strategyStr, "newDraft", StringComparison.OrdinalIgnoreCase)
                    ? E_QuickNoteStrategy.NewDraft
                    : E_QuickNoteStrategy.AppendDaily;

                string? activeRoot = (_activeWorkspace != null && !_activeWorkspace.IsReadOnlyPreview) ? _activeWorkspace.RootDir : null;
                string? activeMdset = (_activeWorkspace != null && !_activeWorkspace.IsReadOnlyPreview) ? _activeWorkspace.MdsetPath : null;

                // 写入前向监听代理注册短暂自写白名单，防止主窗误弹“外部冲突横幅”
                if (!useVault && !string.IsNullOrEmpty(activeRoot)) {
                    DateTimeOffset now = DateTimeOffset.Now;
                    string predictedPath = strategy == E_QuickNoteStrategy.AppendDaily
                        ? $"pages/quick-notes/{now:yyyy-MM-dd}.md"
                        : $"pages/note_{now:yyyyMMdd_HHmmss}.md";
                    _watcherAgent.RegisterInternalWrite(predictedPath, TimeSpan.FromMilliseconds(2000));
                }

                QuickNoteDeliveryResult res = WorkspaceController.DeliverQuickNote(activeRoot, activeMdset, new QuickNoteDeliveryRequest {
                    Markdown = markdown,
                    Strategy = strategy,
                    UseDefaultVault = useVault
                }, overrideDefaultVaultDir: _settingsAgent.DefaultQuickVaultDir);

                if (!res.AddedToDefaultVault && _activeWorkspace != null) {
                    _watcherAgent.RegisterInternalWrite(res.RelativePath, TimeSpan.FromMilliseconds(2000));
                    WorkspaceOpenResult refreshed = WorkspaceController.OpenProject(_activeWorkspace.MdsetPath);
                    _activeWorkspace = refreshed;
                    BroadcastEvent("workspaceSynced", new {
                        relativePath = res.RelativePath,
                        unfiledPaths = refreshed.UnfiledPaths
                    });
                }

                return res;
            }

            case "quickNote.openInMain": {
                string? relativePath = GetOptionalString(p, "relativePath");
                string? mdsetPath = GetOptionalString(p, "mdsetPath");
                HideQuickNoteHandler?.Invoke();
                ShowMainWindowHandler?.Invoke();
                BroadcastEvent("openPageInMain", new { mdsetPath, relativePath });
                return new { ok = true };
            }

            case "quickNote.hide":
                HideQuickNoteHandler?.Invoke();
                return new { hidden = true };

            case "quickNote.setTopmost": {
                bool topmost = p.TryGetProperty("topmost", out JsonElement tEl) && tEl.GetBoolean();
                _settingsAgent.Current.QuickNoteTopmost = topmost;
                _settingsAgent.Save();
                SetQuickNoteTopmostHandler?.Invoke(topmost);
                return new { topmost };
            }

            case "quickNote.startDrag":
                StartQuickNoteDragHandler?.Invoke();
                return new { dragging = true };

            case "quickNote.toggleMini": {
                bool? forceMini = p.TryGetProperty("mini", out JsonElement mEl) && (mEl.ValueKind == JsonValueKind.True || mEl.ValueKind == JsonValueKind.False)
                    ? mEl.GetBoolean()
                    : null;
                bool isMini = ToggleQuickNoteMiniHandler?.Invoke(forceMini) ?? false;
                return new { mini = isMini };
            }

            case "quickNote.getStash":
                return new { items = _settingsAgent.LoadQuickNoteStash() };

            case "quickNote.saveStash": {
                if (p.TryGetProperty("items", out JsonElement itemsEl)) {
                    _settingsAgent.SaveQuickNoteStash(itemsEl);
                }

                return new { saved = true };
            }

            default:
                throw new NotSupportedException($"未注册的 IPC 方法: {method}");
        }
    }

    private void ActivateWorkspace(WorkspaceOpenResult workspace, bool recordRecent) {
        _activeWorkspace = workspace;
        _watcherAgent.Start(workspace.RootDir);
        UpdateMainWindowTitleHandler?.Invoke(workspace.Manifest.Title);
        if (recordRecent && !workspace.IsReadOnlyPreview) {
            _settingsAgent.RecordRecentWorkspace(workspace.MdsetPath);
            RefreshTrayMenuHandler?.Invoke();
        }
    }

    private WorkspaceOpenResult RequireWorkspace() {
        return _activeWorkspace ?? throw new InvalidOperationException("当前尚未打开任何 MDSet 工作区。");
    }

    private WorkspaceOpenResult RequireWritableWorkspace() {
        WorkspaceOpenResult ws = RequireWorkspace();
        if (ws.IsReadOnlyPreview) {
            throw new InvalidOperationException("当前处于临时归档包只读预览模式，请先恢复到本地工作目录。");
        }

        return ws;
    }

    private static string GetRequiredString(JsonElement p, string prop) {
        if (p.ValueKind == JsonValueKind.Object && p.TryGetProperty(prop, out JsonElement el) && el.ValueKind == JsonValueKind.String) {
            return el.GetString() ?? string.Empty;
        }

        throw new ArgumentException($"缺少必需字符串参数: {prop}");
    }

    private static string? GetOptionalString(JsonElement p, string prop) {
        if (p.ValueKind == JsonValueKind.Object && p.TryGetProperty(prop, out JsonElement el) && el.ValueKind == JsonValueKind.String) {
            return el.GetString();
        }

        return null;
    }

    private static Task<T> RunOnUiThreadAsync<T>(Func<T> func) {
        TaskCompletionSource<T> tcs = new();
        System.Windows.Application.Current.Dispatcher.BeginInvoke(() => {
            try {
                tcs.SetResult(func());
            }
            catch (Exception ex) {
                tcs.SetException(ex);
            }
        });
        return tcs.Task;
    }
}
