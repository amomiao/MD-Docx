using System.Collections.Concurrent;
using MDSet.Core.Helpers;

namespace MDSet.Core.Agents;

/// <summary> 工作区磁盘监听代理：300ms 防抖合并 + 内部自写白名单时间窗，杜绝主窗/小窗保存误报冲突 </summary>
public sealed class WorkspaceWatcherAgent : IDisposable {
    private readonly int _debounceMs;
    private readonly TimeSpan _defaultSelfWriteTtl;
    private readonly ConcurrentDictionary<string, DateTimeOffset> _selfWriteWhitelistDic = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, Timer> _pendingDebounceDic = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _debounceLock = new();
    private FileSystemWatcher? _watcher;
    private string _rootDir = string.Empty;
    private bool _disposed;

    /// <summary> 仅当检测到非内部自写的外部磁盘变动时触发（参数为规范化 '/' 相对路径） </summary>
    public event Action<string>? ExternalFileChangedEvt;

    public WorkspaceWatcherAgent(int debounceMs = 300, int defaultSelfWriteTtlMs = 1500) {
        _debounceMs = Math.Max(50, debounceMs);
        _defaultSelfWriteTtl = TimeSpan.FromMilliseconds(Math.Max(200, defaultSelfWriteTtlMs));
    }

    /// <summary> 启动对指定工作区根目录的递归监听 </summary>
    public void Start(string rootDir) {
        Stop();
        _rootDir = Path.GetFullPath(rootDir);
        if (!Directory.Exists(_rootDir)) {
            return;
        }

        _watcher = new FileSystemWatcher(_rootDir) {
            IncludeSubdirectories = true,
            NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.FileName | NotifyFilters.CreationTime | NotifyFilters.Size
        };

        _watcher.Changed += OnFsEvent;
        _watcher.Created += OnFsEvent;
        _watcher.Deleted += OnFsEvent;
        _watcher.Renamed += OnFsRenamed;
        _watcher.EnableRaisingEvents = true;
    }

    /// <summary> 停止监听并释放挂起的防抖定时器 </summary>
    public void Stop() {
        if (_watcher != null) {
            _watcher.EnableRaisingEvents = false;
            _watcher.Changed -= OnFsEvent;
            _watcher.Created -= OnFsEvent;
            _watcher.Deleted -= OnFsEvent;
            _watcher.Renamed -= OnFsRenamed;
            _watcher.Dispose();
            _watcher = null;
        }

        lock (_debounceLock) {
            foreach (KeyValuePair<string, Timer> pair in _pendingDebounceDic) {
                pair.Value.Dispose();
            }

            _pendingDebounceDic.Clear();
        }

        _selfWriteWhitelistDic.Clear();
    }

    /// <summary> 注册内部自写白名单时间窗，阻止主窗或速记小窗写入触发外部冲突横幅 </summary>
    public void RegisterInternalWrite(string relativePath, TimeSpan? ttl = null) {
        string norm = PathGuardHelper.NormalizeRelativePath(relativePath);
        DateTimeOffset expireAt = DateTimeOffset.UtcNow.Add(ttl ?? _defaultSelfWriteTtl);
        _selfWriteWhitelistDic[norm] = expireAt;
    }

    /// <summary> 校验某相对路径当前是否处于内部自写白名单有效期内 </summary>
    public bool IsInternalWriteSuppressed(string relativePath) {
        string norm = PathGuardHelper.NormalizeRelativePath(relativePath);
        if (!_selfWriteWhitelistDic.TryGetValue(norm, out DateTimeOffset expireAt)) {
            return false;
        }

        if (DateTimeOffset.UtcNow <= expireAt) {
            return true;
        }

        _selfWriteWhitelistDic.TryRemove(norm, out _);
        return false;
    }

    public void Dispose() {
        if (_disposed) {
            return;
        }

        _disposed = true;
        Stop();
    }

    private void OnFsEvent(object sender, FileSystemEventArgs e) {
        ScheduleEventForPath(e.FullPath);
    }

    private void OnFsRenamed(object sender, RenamedEventArgs e) {
        ScheduleEventForPath(e.FullPath);
    }

    private void ScheduleEventForPath(string fullPath) {
        if (_disposed || string.IsNullOrEmpty(_rootDir)) {
            return;
        }

        string rel;
        try {
            rel = PathGuardHelper.ToRelativeSlashPath(_rootDir, fullPath);
        }
        catch {
            return;
        }

        if (!IsWatchedTarget(rel)) {
            return;
        }

        if (IsInternalWriteSuppressed(rel)) {
            return;
        }

        lock (_debounceLock) {
            if (_disposed) {
                return;
            }

            if (_pendingDebounceDic.TryGetValue(rel, out Timer? existingTimer)) {
                existingTimer.Change(_debounceMs, Timeout.Infinite);
            }
            else {
                _pendingDebounceDic[rel] = new Timer(_ => EmitDebounced(rel), null, _debounceMs, Timeout.Infinite);
            }
        }
    }

    private void EmitDebounced(string relativePath) {
        lock (_debounceLock) {
            if (_pendingDebounceDic.TryGetValue(relativePath, out Timer? timer)) {
                _pendingDebounceDic.Remove(relativePath);
                timer.Dispose();
            }
        }

        if (_disposed || IsInternalWriteSuppressed(relativePath)) {
            return;
        }

        ExternalFileChangedEvt?.Invoke(relativePath);
    }

    private static bool IsWatchedTarget(string relSlashPath) {
        if (relSlashPath.EndsWith(".tmp", StringComparison.OrdinalIgnoreCase)) {
            return false;
        }

        if (relSlashPath.StartsWith(".git/", StringComparison.OrdinalIgnoreCase)
            || relSlashPath.StartsWith(".vibe/", StringComparison.OrdinalIgnoreCase)) {
            return false;
        }

        return relSlashPath.EndsWith(".md", StringComparison.OrdinalIgnoreCase)
            || relSlashPath.EndsWith(".mdset", StringComparison.OrdinalIgnoreCase)
            || relSlashPath.Equals("meta/comments.json", StringComparison.OrdinalIgnoreCase);
    }
}
