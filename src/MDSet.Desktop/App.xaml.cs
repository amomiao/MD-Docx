using System.Windows;
using MDSet.Desktop.Agents;

namespace MDSet.Desktop;

/// <summary> WPF 宿主入口：单实例守护 + 全局异常守卫 + 显式 DesktopAppContext 启动 </summary>
public partial class App : System.Windows.Application {
    private DesktopAppContext? _appContext;

    protected override async void OnStartup(StartupEventArgs e) {
        base.OnStartup(e);

        AppDomain.CurrentDomain.UnhandledException += (_, args) => {
            if (args.ExceptionObject is Exception ex) {
                System.Windows.MessageBox.Show($"MDSet Studio 发生未处理异常:\n{ex.Message}", "MDSet Studio", MessageBoxButton.OK, MessageBoxImage.Error);
            }
        };

        SingleInstanceAgent singleInstance = new();
        if (!singleInstance.TryAcquireOrForward(e.Args)) {
            singleInstance.Dispose();
            Shutdown(0);
            return;
        }

        _appContext = new DesktopAppContext(singleInstance);
        await _appContext.StartAsync(e.Args);
    }

    protected override void OnExit(ExitEventArgs e) {
        _appContext?.Dispose();
        base.OnExit(e);
    }
}
