using System.Windows;
using MDSet.Desktop.Agents;
using MDSet.Desktop.Controllers;

namespace MDSet.Desktop;

/// <summary> 桌面应用显式装配上下文（遵循 VIBE 规约：零 DI 容器、零反射、全生命周期确定掌控） </summary>
public sealed class DesktopAppContext : IDisposable {
    public DesktopSettingsAgent SettingsAgent { get; }
    public SingleInstanceAgent SingleInstanceAgent { get; }
    public GlobalHotKeyAgent HotKeyAgent { get; }
    public WorkspaceBridgeController BridgeController { get; }
    public TrayIconAgent TrayAgent { get; }

    public MainWindow? MainWindow { get; private set; }
    public QuickNoteWindow? QuickNoteWindow { get; private set; }
    public bool IsShuttingDown { get; private set; }

    public DesktopAppContext(SingleInstanceAgent singleInstanceAgent) {
        SingleInstanceAgent = singleInstanceAgent;
        SettingsAgent = new DesktopSettingsAgent();
        HotKeyAgent = new GlobalHotKeyAgent();
        BridgeController = new WorkspaceBridgeController(SettingsAgent);
        TrayAgent = new TrayIconAgent(
            SettingsAgent,
            openMainHandler: ShowMainWindow,
            openQuickNoteHandler: ShowQuickNoteWindow,
            openRecentHandler: OpenRecentWorkspace,
            exitAppHandler: ExitApplication);

        BridgeController.ShowMainWindowHandler = ShowMainWindow;
        BridgeController.HideQuickNoteHandler = HideQuickNoteWindow;
        BridgeController.ShowQuickNoteHandler = ShowQuickNoteWindow;
        BridgeController.UpdateMainWindowTitleHandler = title => {
            System.Windows.Application.Current.Dispatcher.BeginInvoke(() => MainWindow?.UpdateNativeTitle(title));
        };
        BridgeController.RestartAppHandler = RestartApplication;
        BridgeController.SetQuickNoteTopmostHandler = topmost => {
            System.Windows.Application.Current.Dispatcher.BeginInvoke(() => {
                if (QuickNoteWindow != null) {
                    QuickNoteWindow.Topmost = topmost;
                }
            });
        };
        BridgeController.StartQuickNoteDragHandler = () => {
            System.Windows.Application.Current.Dispatcher.BeginInvoke(() => {
                QuickNoteWindow?.BeginWindowDrag();
            });
        };
        BridgeController.ToggleQuickNoteMiniHandler = forceMini => {
            bool result = false;
            System.Windows.Application.Current.Dispatcher.Invoke(() => {
                result = QuickNoteWindow?.ToggleMiniCubeMode(forceMini) ?? false;
            });
            return result;
        };
        BridgeController.RefreshTrayMenuHandler = () => {
            System.Windows.Application.Current.Dispatcher.BeginInvoke(() => TrayAgent.RebuildMenu());
        };
    }

    /// <summary> 启动宿主生命周期：托盘、全局热键、主窗口与后台预热速记小窗 </summary>
    public async Task StartAsync(string[] args) {
        TrayAgent.Initialize();

        SingleInstanceAgent.ActivationReceivedEvt += forwardedArgs => {
            System.Windows.Application.Current.Dispatcher.BeginInvoke(() => {
                ShowMainWindow();
                if (forwardedArgs.Length > 0) {
                    BridgeController.HandleShellOpenPath(forwardedArgs[0]);
                }
            });
        };

        HotKeyAgent.QuickNoteHotKeyPressedEvt += () => {
            System.Windows.Application.Current.Dispatcher.BeginInvoke(ToggleQuickNoteWindow);
        };

        bool hkOk = HotKeyAgent.Register(
            SettingsAgent.Current.QuickNoteHotKeyModifiers,
            SettingsAgent.Current.QuickNoteHotKeyVk);
        if (!hkOk && !string.IsNullOrWhiteSpace(HotKeyAgent.LastError)) {
            TrayAgent.ShowBalloon("全局热键冲突提醒", HotKeyAgent.LastError);
        }

        MainWindow = new MainWindow(this);
        QuickNoteWindow = new QuickNoteWindow(this);

        bool startInTray = args.Any(a => string.Equals(a, "--tray", StringComparison.OrdinalIgnoreCase));
        if (!startInTray) {
            MainWindow.Show();
        }

        await MainWindow.InitializeWebViewAsync();

        // 后台预热速记小窗（使其共享 CoreWebView2Environment 并预先完成路由加载，确保后续 <100ms 瞬时弹出）
        await QuickNoteWindow.PreWarmHiddenAsync();

        string? fileArg = args.FirstOrDefault(a => !a.StartsWith("-", StringComparison.Ordinal));
        if (!string.IsNullOrWhiteSpace(fileArg)) {
            BridgeController.HandleShellOpenPath(fileArg);
        }
    }

    /// <summary> 唤起并置前主窗口 </summary>
    public void ShowMainWindow() {
        System.Windows.Application.Current.Dispatcher.BeginInvoke(() => {
            MainWindow?.ShowAndActivate();
        });
    }

    /// <summary> 切换或瞬时唤起速记小窗 </summary>
    public void ToggleQuickNoteWindow() {
        if (QuickNoteWindow == null) {
            return;
        }

        if (QuickNoteWindow.IsVisible && QuickNoteWindow.IsActive) {
            QuickNoteWindow.HideQuickNote();
        }
        else {
            ShowQuickNoteWindow();
        }
    }

    /// <summary> 瞬时唤起速记小窗并自动聚焦输入框 </summary>
    public void ShowQuickNoteWindow() {
        System.Windows.Application.Current.Dispatcher.BeginInvoke(() => {
            QuickNoteWindow?.ShowAndFocus();
        });
    }

    /// <summary> 隐藏速记小窗（驻留内存以保持下一次 <100ms 唤起） </summary>
    public void HideQuickNoteWindow() {
        System.Windows.Application.Current.Dispatcher.BeginInvoke(() => {
            QuickNoteWindow?.HideQuickNote();
        });
    }

    /// <summary> 从托盘最近工作区列表直接打开指定文档集 </summary>
    public void OpenRecentWorkspace(string mdsetPath) {
        ShowMainWindow();
        BridgeController.HandleShellOpenPath(mdsetPath);
    }

    /// <summary> 彻底退出应用：注销热键、销毁托盘、清理临时预览目录 </summary>
    public void ExitApplication() {
        if (IsShuttingDown) {
            return;
        }

        IsShuttingDown = true;
        System.Windows.Application.Current.Dispatcher.BeginInvoke(() => {
            Dispose();
            System.Windows.Application.Current.Shutdown();
        });
    }

    /// <summary> 安全重启应用（先释放单实例互斥锁与句柄，再拉起新进程使新缓存目录生效） </summary>
    public void RestartApplication() {
        if (IsShuttingDown) {
            return;
        }

        IsShuttingDown = true;
        string? exePath = Environment.ProcessPath;
        System.Windows.Application.Current.Dispatcher.BeginInvoke(() => {
            Dispose();
            if (!string.IsNullOrWhiteSpace(exePath)) {
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(exePath) {
                    UseShellExecute = true
                });
            }

            System.Windows.Application.Current.Shutdown();
        });
    }

    public void Dispose() {
        HotKeyAgent.Dispose();
        TrayAgent.Dispose();
        BridgeController.Dispose();
        SingleInstanceAgent.Dispose();
    }
}
