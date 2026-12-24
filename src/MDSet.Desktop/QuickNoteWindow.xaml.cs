using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Input;
using System.Windows.Interop;
using Microsoft.Web.WebView2.Core;
using MDSet.Desktop.Agents;
using MDSet.Desktop.Helpers;

namespace MDSet.Desktop;

/// <summary> 极简悬浮速记小窗（后台预热 + Win32 原生无感拖拉 + 双击顶栏折叠为 58x58 迷你便签块） </summary>
public partial class QuickNoteWindow : Window {
    private const int WmNcLButtonDown = 0x00A1;
    private const int HtCaption = 0x0002;
    private const double MiniCubeSize = 58;

    [DllImport("user32.dll")]
    private static extern bool ReleaseCapture();

    [DllImport("user32.dll")]
    private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

    private readonly DesktopAppContext _context;
    private bool _preWarmed;
    private bool _isMiniCube;
    private double _expandedWidth = 420;
    private double _expandedHeight = 520;

    public QuickNoteWindow(DesktopAppContext context) {
        _context = context;
        InitializeComponent();

        Width = _context.SettingsAgent.Current.QuickNoteWidth;
        Height = _context.SettingsAgent.Current.QuickNoteHeight;
        Topmost = _context.SettingsAgent.Current.QuickNoteTopmost;

        SourceInitialized += (_, _) => {
            IntPtr hwnd = new WindowInteropHelper(this).Handle;
            GlobalHotKeyAgent.ApplyWin11RoundedCorners(hwnd);
        };

        Closing += OnQuickNoteClosing;
        PreviewKeyDown += (_, e) => {
            if (e.Key == Key.Escape) {
                e.Handled = true;
                HideQuickNote();
            }
        };
    }

    /// <summary> 后台隐形预热：短暂屏外 Show 触发 WebView2 共享环境加载 /quick-note，完成后立即 Hide 待命 </summary>
    public async Task PreWarmHiddenAsync() {
        if (_preWarmed) {
            return;
        }

        double savedOpacity = Opacity;
        Opacity = 0;
        Left = -32000;
        Top = -32000;
        Show();

        try {
            CoreWebView2Environment env = await WebViewEnvironmentHelper.GetOrCreateSharedEnvironmentAsync(_context.SettingsAgent.WebView2CacheDir);
            await QuickNoteWebView.EnsureCoreWebView2Async(env);
            WebViewEnvironmentHelper.ConfigureWebViewHost(
                QuickNoteWebView.CoreWebView2,
                () => _context.BridgeController.ActiveWorkspaceRoot,
                () => _context.SettingsAgent.DefaultQuickVaultDir);
            _context.BridgeController.AttachWebView(QuickNoteWebView.CoreWebView2);

            TaskCompletionSource<bool> navDone = new();
            void OnNavCompleted(object? s, CoreWebView2NavigationCompletedEventArgs e) {
                QuickNoteWebView.CoreWebView2.NavigationCompleted -= OnNavCompleted;
                navDone.TrySetResult(true);
            }

            QuickNoteWebView.CoreWebView2.NavigationCompleted += OnNavCompleted;
            QuickNoteWebView.CoreWebView2.Navigate(WebViewEnvironmentHelper.ResolveEntryUrl("#/quick-note"));

            await Task.WhenAny(navDone.Task, Task.Delay(3000));
            _preWarmed = true;
        }
        finally {
            Hide();
            RestoreScreenPosition();
            Opacity = savedOpacity <= 0 ? 1 : savedOpacity;
        }
    }

    /// <summary> 瞬时弹出并执行三级聚焦接力（Win32 置前 -> WebView2 Focus -> 前端 TipTap 自动聚焦） </summary>
    public void ShowAndFocus() {
        RestoreScreenPosition();
        Topmost = _context.SettingsAgent.Current.QuickNoteTopmost;
        Opacity = 1;
        Show();
        Activate();

        IntPtr hwnd = new WindowInteropHelper(this).Handle;
        GlobalHotKeyAgent.BringWindowToForeground(hwnd);
        QuickNoteWebView.Focus();

        _context.BridgeController.BroadcastEvent("quickNoteFocus", new {
            workspaceTitle = _context.BridgeController.ActiveWorkspaceTitle ?? "QuickVault 默认速记库",
            hasActiveWorkspace = !string.IsNullOrWhiteSpace(_context.BridgeController.ActiveWorkspaceRoot),
            topmost = Topmost
        });
    }

    /// <summary> 隐藏小窗并记忆坐标与尺寸 </summary>
    public void HideQuickNote() {
        SaveBoundsIfVisible();
        Hide();
    }

    /// <summary> 响应前端自定义标题栏或迷你便签块发起 Win32 原生无感窗口拖拽 </summary>
    public void BeginWindowDrag() {
        try {
            IntPtr hwnd = new WindowInteropHelper(this).Handle;
            if (hwnd != IntPtr.Zero) {
                ReleaseCapture();
                _ = SendMessage(hwnd, WmNcLButtonDown, new IntPtr(HtCaption), IntPtr.Zero);
                SaveBoundsIfVisible();
                return;
            }

            DragMove();
            SaveBoundsIfVisible();
        }
        catch {
            // 忽略非鼠标左键按下态触发的拖拽
        }
    }

    /// <summary> 双击顶栏切换为 58x58 迷你方形暂存便签块 / 还原完整编辑窗 </summary>
    public bool ToggleMiniCubeMode(bool? forceMini = null) {
        bool targetMini = forceMini ?? !_isMiniCube;
        if (targetMini == _isMiniCube) {
            return _isMiniCube;
        }

        if (targetMini) {
            _expandedWidth = ActualWidth > 200 ? ActualWidth : Width;
            _expandedHeight = ActualHeight > 200 ? ActualHeight : Height;
            MinWidth = MiniCubeSize;
            MinHeight = MiniCubeSize;
            ResizeMode = ResizeMode.NoResize;
            Width = MiniCubeSize;
            Height = MiniCubeSize;
            Topmost = true;
            _isMiniCube = true;
        }
        else {
            ResizeMode = ResizeMode.CanResize;
            MinWidth = 340;
            MinHeight = 360;
            Width = Math.Max(340, _expandedWidth);
            Height = Math.Max(360, _expandedHeight);
            Topmost = _context.SettingsAgent.Current.QuickNoteTopmost;
            _isMiniCube = false;
        }

        _context.BridgeController.BroadcastEvent("quickNoteMiniChanged", new { mini = _isMiniCube });
        return _isMiniCube;
    }

    private void OnQuickNoteClosing(object? sender, CancelEventArgs e) {
        if (_context.IsShuttingDown) {
            return;
        }

        e.Cancel = true;
        HideQuickNote();
    }

    private void RestoreScreenPosition() {
        Rect workArea = SystemParameters.WorkArea;
        double? savedLeft = _context.SettingsAgent.Current.QuickNoteLeft;
        double? savedTop = _context.SettingsAgent.Current.QuickNoteTop;

        if (savedLeft.HasValue && savedTop.HasValue
            && savedLeft.Value >= workArea.Left - 80
            && savedLeft.Value <= workArea.Right - 120
            && savedTop.Value >= workArea.Top - 40
            && savedTop.Value <= workArea.Bottom - 120) {
            Left = savedLeft.Value;
            Top = savedTop.Value;
        }
        else {
            Left = workArea.Right - Width - 28;
            Top = workArea.Bottom - Height - 28;
        }
    }

    private void SaveBoundsIfVisible() {
        if (Left < -10000 || Top < -10000 || _isMiniCube) {
            return;
        }

        _context.SettingsAgent.Current.QuickNoteLeft = Left;
        _context.SettingsAgent.Current.QuickNoteTop = Top;
        _context.SettingsAgent.Current.QuickNoteWidth = ActualWidth > 200 ? ActualWidth : Width;
        _context.SettingsAgent.Current.QuickNoteHeight = ActualHeight > 200 ? ActualHeight : Height;
        _context.SettingsAgent.Save();
    }
}
