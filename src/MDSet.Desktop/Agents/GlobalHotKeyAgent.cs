using System.Runtime.InteropServices;
using System.Windows.Interop;

namespace MDSet.Desktop.Agents;

/// <summary> Win32 全局热键与窗口置前辅助代理（RegisterHotKey + DWM Win11 圆角） </summary>
public sealed class GlobalHotKeyAgent : IDisposable {
    private const int WmHotKey = 0x0312;
    private const uint ModNoRepeat = 0x4000;
    private const int HotKeyId = 0x514E; // 'QN'
    private const int DwmwaWindowCornerPreference = 33;
    private const int DwmwcpRound = 2;

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool UnregisterHotKey(IntPtr hWnd, int id);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hWnd);

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

    private HwndSource? _hwndSource;
    private bool _registered;
    private bool _disposed;

    public string? LastError { get; private set; }

    public event Action? QuickNoteHotKeyPressedEvt;

    /// <summary> 为指定 WPF 窗口启用 Win11 原生 DWM 圆角 </summary>
    public static void ApplyWin11RoundedCorners(IntPtr hwnd) {
        if (hwnd == IntPtr.Zero) {
            return;
        }

        try {
            int preference = DwmwcpRound;
            _ = DwmSetWindowAttribute(hwnd, DwmwaWindowCornerPreference, ref preference, sizeof(int));
        }
        catch {
            // Win10 下忽略 DWMWA_WINDOW_CORNER_PREFERENCE
        }
    }

    /// <summary> 强力将窗口置前；仅在窗口确实处于最小化图标态时才调用 SW_RESTORE，避免将已最大化窗口向下还原 </summary>
    public static void BringWindowToForeground(IntPtr hwnd) {
        if (hwnd == IntPtr.Zero) {
            return;
        }

        if (IsIconic(hwnd)) {
            const int swRestore = 9;
            _ = ShowWindow(hwnd, swRestore);
        }

        _ = SetForegroundWindow(hwnd);
    }

    /// <summary> 绑定隐藏消息宿主 HWND 并注册全局热键 </summary>
    public bool Register(uint modifiers, uint vk) {
        EnsureMessageWindow();
        Unregister();

        if (_hwndSource == null) {
            LastError = "无法创建 Win32 热键消息窗口。";
            return false;
        }

        bool ok = RegisterHotKey(_hwndSource.Handle, HotKeyId, modifiers | ModNoRepeat, vk);
        _registered = ok;
        LastError = ok ? null : $"全局热键注册失败（可能已被其他程序占用，Win32 错误码: {Marshal.GetLastWin32Error()}）。";
        return ok;
    }

    /// <summary> 注销已注册的全局热键 </summary>
    public void Unregister() {
        if (_registered && _hwndSource != null && _hwndSource.Handle != IntPtr.Zero) {
            _ = UnregisterHotKey(_hwndSource.Handle, HotKeyId);
            _registered = false;
        }
    }

    public void Dispose() {
        if (_disposed) {
            return;
        }

        _disposed = true;
        Unregister();
        if (_hwndSource != null) {
            _hwndSource.RemoveHook(WndProc);
            _hwndSource.Dispose();
            _hwndSource = null;
        }
    }

    private void EnsureMessageWindow() {
        if (_hwndSource != null) {
            return;
        }

        HwndSourceParameters parameters = new("MDSetStudio_HotKeyHost") {
            Width = 0,
            Height = 0,
            WindowStyle = 0
        };
        _hwndSource = new HwndSource(parameters);
        _hwndSource.AddHook(WndProc);
    }

    private IntPtr WndProc(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled) {
        if (msg == WmHotKey && wParam.ToInt32() == HotKeyId) {
            QuickNoteHotKeyPressedEvt?.Invoke();
            handled = true;
        }

        return IntPtr.Zero;
    }
}
