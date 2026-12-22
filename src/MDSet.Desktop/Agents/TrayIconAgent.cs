using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Runtime.InteropServices;
using WinForms = System.Windows.Forms;

namespace MDSet.Desktop.Agents;

/// <summary> 系统托盘驻留代理（动态生成高清 Fluent 2 图标、左键唤起、完整右键菜单） </summary>
public sealed class TrayIconAgent : IDisposable {
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool DestroyIcon(IntPtr hIcon);

    private readonly DesktopSettingsAgent _settingsAgent;
    private readonly Action _openMainHandler;
    private readonly Action _openQuickNoteHandler;
    private readonly Action<string> _openRecentHandler;
    private readonly Action _exitAppHandler;

    private WinForms.NotifyIcon? _notifyIcon;
    private WinForms.ContextMenuStrip? _menu;
    private Icon? _generatedIcon;
    private bool _disposed;

    public TrayIconAgent(
        DesktopSettingsAgent settingsAgent,
        Action openMainHandler,
        Action openQuickNoteHandler,
        Action<string> openRecentHandler,
        Action exitAppHandler) {
        _settingsAgent = settingsAgent;
        _openMainHandler = openMainHandler;
        _openQuickNoteHandler = openQuickNoteHandler;
        _openRecentHandler = openRecentHandler;
        _exitAppHandler = exitAppHandler;
    }

    /// <summary> 初始化并显示系统托盘图标 </summary>
    public void Initialize() {
        _generatedIcon = CreateBrandIcon();
        _menu = new WinForms.ContextMenuStrip();
        RebuildMenu();

        _notifyIcon = new WinForms.NotifyIcon {
            Icon = _generatedIcon,
            Text = "MDSet Studio (.md文件集编辑器)",
            ContextMenuStrip = _menu,
            Visible = true
        };

        _notifyIcon.MouseClick += (_, e) => {
            if (e.Button != WinForms.MouseButtons.Left) {
                return;
            }

            if (string.Equals(_settingsAgent.Current.TrayLeftClickAction, "quickNote", StringComparison.OrdinalIgnoreCase)) {
                _openQuickNoteHandler();
            }
            else {
                _openMainHandler();
            }
        };

        _notifyIcon.MouseDoubleClick += (_, e) => {
            if (e.Button == WinForms.MouseButtons.Left) {
                _openMainHandler();
            }
        };
    }

    /// <summary> 刷新托盘右键菜单（更新最近工作区与开机自启勾选态） </summary>
    public void RebuildMenu() {
        if (_menu == null) {
            return;
        }

        _menu.Items.Clear();

        string hkLabel = _settingsAgent.Current.QuickNoteHotKeyLabel;
        WinForms.ToolStripMenuItem quickNoteItem = new($"唤起快速笔记小窗 ({hkLabel})");
        quickNoteItem.Font = new Font(quickNoteItem.Font, FontStyle.Bold);
        quickNoteItem.Click += (_, _) => _openQuickNoteHandler();
        _menu.Items.Add(quickNoteItem);

        WinForms.ToolStripMenuItem openMainItem = new("打开主窗口");
        openMainItem.Click += (_, _) => _openMainHandler();
        _menu.Items.Add(openMainItem);

        WinForms.ToolStripMenuItem recentRoot = new("最近工作区");
        List<string> recents = _settingsAgent.Current.RecentWorkspaces;
        if (recents.Count == 0) {
            WinForms.ToolStripMenuItem emptyItem = new("(暂无历史工作区)") { Enabled = false };
            recentRoot.DropDownItems.Add(emptyItem);
        }
        else {
            for (int i = 0; i < recents.Count; i++) {
                string path = recents[i];
                string name = Path.GetFileNameWithoutExtension(path);
                WinForms.ToolStripMenuItem sub = new($"{name}  ({Path.GetDirectoryName(path)})");
                sub.Click += (_, _) => _openRecentHandler(path);
                recentRoot.DropDownItems.Add(sub);
            }
        }

        _menu.Items.Add(recentRoot);
        _menu.Items.Add(new WinForms.ToolStripSeparator());

        WinForms.ToolStripMenuItem autoStartItem = new("开机自启动") {
            CheckOnClick = true,
            Checked = DesktopSettingsAgent.IsAutoStartEnabled()
        };
        autoStartItem.Click += (_, _) => {
            DesktopSettingsAgent.SetAutoStartEnabled(autoStartItem.Checked);
        };
        _menu.Items.Add(autoStartItem);

        _menu.Items.Add(new WinForms.ToolStripSeparator());

        WinForms.ToolStripMenuItem exitItem = new("退出 MDSet Studio");
        exitItem.Click += (_, _) => _exitAppHandler();
        _menu.Items.Add(exitItem);
    }

    /// <summary> 显示托盘气泡通知 </summary>
    public void ShowBalloon(string title, string text) {
        _notifyIcon?.ShowBalloonTip(2500, title, text, WinForms.ToolTipIcon.Info);
    }

    public void Dispose() {
        if (_disposed) {
            return;
        }

        _disposed = true;
        if (_notifyIcon != null) {
            _notifyIcon.Visible = false;
            _notifyIcon.Dispose();
            _notifyIcon = null;
        }

        _menu?.Dispose();
        _generatedIcon?.Dispose();
    }

    private static Icon CreateBrandIcon() {
        string icoPath = Path.Combine(AppContext.BaseDirectory, "Assets", "app.ico");
        if (File.Exists(icoPath)) {
            return new Icon(icoPath, 32, 32);
        }

        using Bitmap bmp = new(32, 32);
        using Graphics g = Graphics.FromImage(bmp);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.Clear(Color.Transparent);

        using GraphicsPath path = new();
        int r = 7;
        path.AddArc(1, 1, r * 2, r * 2, 180, 90);
        path.AddArc(31 - r * 2, 1, r * 2, r * 2, 270, 90);
        path.AddArc(31 - r * 2, 31 - r * 2, r * 2, r * 2, 0, 90);
        path.AddArc(1, 31 - r * 2, r * 2, r * 2, 90, 90);
        path.CloseFigure();

        using SolidBrush bgBrush = new(Color.FromArgb(15, 108, 189));
        g.FillPath(bgBrush, path);

        using Font font = new("Segoe UI", 11.5f, FontStyle.Bold, GraphicsUnit.Pixel);
        using SolidBrush textBrush = new(Color.White);
        StringFormat fmt = new() {
            Alignment = StringAlignment.Center,
            LineAlignment = StringAlignment.Center
        };
        g.DrawString("MD", font, textBrush, new RectangleF(0, 1, 32, 31), fmt);

        IntPtr hIcon = bmp.GetHicon();
        try {
            using Icon tmp = Icon.FromHandle(hIcon);
            return (Icon)tmp.Clone();
        }
        finally {
            _ = DestroyIcon(hIcon);
        }
    }
}
