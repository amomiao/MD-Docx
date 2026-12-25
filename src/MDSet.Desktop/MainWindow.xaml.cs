using System.ComponentModel;
using System.Windows;
using System.Windows.Interop;
using Microsoft.Web.WebView2.Core;
using MDSet.Desktop.Agents;
using MDSet.Desktop.Helpers;

namespace MDSet.Desktop;

/// <summary> 主编辑器窗口（保留 Windows 原生标题栏，完整支持 Aero Snap 拖拉贴边与标准最大化） </summary>
public partial class MainWindow : Window {
    private readonly DesktopAppContext _context;
    private bool _webViewInitialized;
    private WindowState _lastRestoredState = WindowState.Normal;

    public MainWindow(DesktopAppContext context) {
        _context = context;
        InitializeComponent();
        Closing += OnMainWindowClosing;
        StateChanged += OnMainWindowStateChanged;
    }

    /// <summary> 使用共享 CoreWebView2Environment 初始化主窗口前端 </summary>
    public async Task InitializeWebViewAsync() {
        if (_webViewInitialized) {
            return;
        }

        CoreWebView2Environment env = await WebViewEnvironmentHelper.GetOrCreateSharedEnvironmentAsync(_context.SettingsAgent.WebView2CacheDir);
        await MainWebView.EnsureCoreWebView2Async(env);
        WebViewEnvironmentHelper.ConfigureWebViewHost(MainWebView.CoreWebView2, () => _context.BridgeController.ActiveWorkspaceRoot);
        _context.BridgeController.AttachWebView(MainWebView.CoreWebView2);

        MainWebView.CoreWebView2.Navigate(WebViewEnvironmentHelper.ResolveEntryUrl(string.Empty));
        _webViewInitialized = true;
    }

    /// <summary> 从托盘或最小化态唤起并置前主窗口（保持原有 Normal/Maximized 状态，不再强制还原） </summary>
    public void ShowAndActivate() {
        if (!IsVisible) {
            Show();
        }

        if (WindowState == WindowState.Minimized) {
            WindowState = _lastRestoredState;
        }

        Activate();
        IntPtr hwnd = new WindowInteropHelper(this).Handle;
        GlobalHotKeyAgent.BringWindowToForeground(hwnd);
        MainWebView.Focus();
    }

    private void OnMainWindowStateChanged(object? sender, EventArgs e) {
        if (WindowState != WindowState.Minimized) {
            _lastRestoredState = WindowState;
        }
    }

    /// <summary> 动态同步原生 Windows 标题栏文字（如 "架构手册 — MDSet Studio"） </summary>
    public void UpdateNativeTitle(string title) {
        Title = string.IsNullOrWhiteSpace(title) ? "MDSet Studio" : $"{title} — MDSet Studio";
    }

    private void OnMainWindowClosing(object? sender, CancelEventArgs e) {
        if (_context.IsShuttingDown) {
            return;
        }

        if (_context.SettingsAgent.Current.CloseToTray) {
            e.Cancel = true;
            Hide();
            return;
        }

        _context.ExitApplication();
    }
}
