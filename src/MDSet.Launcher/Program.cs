using System.Diagnostics;
using System.Windows.Forms;

namespace MDSet.Launcher;

/// <summary> 零黑框桌面启动器（替代 StartApp.bat，供 Windows 文件默认关联唤起 *.mdset / *.mdset.zip） </summary>
public static class Program {
    [STAThread]
    public static int Main(string[] args) {
        string baseDir = AppContext.BaseDirectory;
        string? targetExe = ResolveTargetExecutable(baseDir);

        if (string.IsNullOrWhiteSpace(targetExe) || !File.Exists(targetExe)) {
            MessageBox.Show(
                "未找到 MDSetStudio.exe。\n\n请先运行仓库根目录下的 BuildRelease.bat 构建发布程序。\n\n期望路径：\n"
                + Path.Combine(baseDir, "dist", "MDSetStudio", "MDSetStudio.exe"),
                "MDSet Studio 启动器",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning);
            return 1;
        }

        try {
            ProcessStartInfo psi = new() {
                FileName = targetExe,
                WorkingDirectory = Path.GetDirectoryName(targetExe) ?? baseDir,
                UseShellExecute = false
            };

            for (int i = 0; i < args.Length; i++) {
                psi.ArgumentList.Add(args[i]);
            }

            Process.Start(psi);
            return 0;
        }
        catch (Exception ex) {
            MessageBox.Show(
                $"启动 MDSet Studio 失败：\n{ex.Message}",
                "MDSet Studio 启动器",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
            return 1;
        }
    }

    private static string? ResolveTargetExecutable(string baseDir) {
        string[] candidates = new[] {
            Path.Combine(baseDir, "dist", "MDSetStudio", "MDSetStudio.exe"),
            Path.Combine(baseDir, "MDSetStudio", "MDSetStudio.exe"),
            Path.Combine(baseDir, "MDSetStudio.exe")
        };

        for (int i = 0; i < candidates.Length; i++) {
            if (File.Exists(candidates[i])) {
                return Path.GetFullPath(candidates[i]);
            }
        }

        return null;
    }
}
