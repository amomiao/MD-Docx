using System.IO;
using Microsoft.Web.WebView2.Core;
using MDSet.Core.Helpers;

namespace MDSet.Desktop.Helpers;

/// <summary> 共享 CoreWebView2Environment 与免端口虚拟主机 / mdset:// 安全资产拦截门面 </summary>
public static class WebViewEnvironmentHelper {
    public const string VirtualHostName = "app.mdset.local";

    private static readonly SemaphoreSlim InitGate = new(1, 1);
    private static CoreWebView2Environment? _sharedEnv;

    /// <summary> 获取或创建主窗与速记小窗共享的单一 CoreWebView2Environment（缓存隔离至用户数据根目录 cache/WebView2Data） </summary>
    public static async Task<CoreWebView2Environment> GetOrCreateSharedEnvironmentAsync(string? customUserDataDir = null) {
        if (_sharedEnv != null) {
            return _sharedEnv;
        }

        await InitGate.WaitAsync();
        try {
            if (_sharedEnv != null) {
                return _sharedEnv;
            }

            string userDataDir = string.IsNullOrWhiteSpace(customUserDataDir)
                ? Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "MDSetStudio",
                    "WebView2Data")
                : Path.GetFullPath(customUserDataDir);
            Directory.CreateDirectory(userDataDir);

            string trustedOrigin = $"https://{VirtualHostName}";
            CoreWebView2CustomSchemeRegistration mdsetScheme = new("mdset") {
                TreatAsSecure = true,
                HasAuthorityComponent = true,
                AllowedOrigins = { trustedOrigin }
            };

            string? devUrl = Environment.GetEnvironmentVariable("MDSET_DEV_URL");
            if (!string.IsNullOrWhiteSpace(devUrl) && Uri.TryCreate(devUrl, UriKind.Absolute, out Uri? devUri)) {
                mdsetScheme.AllowedOrigins.Add(devUri.GetLeftPart(UriPartial.Authority));
            }

            CoreWebView2EnvironmentOptions options = new(
                additionalBrowserArguments: null,
                language: "zh-CN",
                targetCompatibleBrowserVersion: null,
                allowSingleSignOnUsingOSPrimaryAccount: false,
                customSchemeRegistrations: new List<CoreWebView2CustomSchemeRegistration> { mdsetScheme });

            _sharedEnv = await CoreWebView2Environment.CreateAsync(
                browserExecutableFolder: null,
                userDataFolder: userDataDir,
                options: options);
            return _sharedEnv;
        }
        finally {
            InitGate.Release();
        }
    }

    /// <summary> 解析前端静态构建目录（支持 Release 单输出目录与开发调试期自动回溯） </summary>
    public static string ResolveWwwRootDir() {
        string baseDir = AppContext.BaseDirectory;
        string[] candidates = {
            Path.Combine(baseDir, "wwwroot"),
            Path.GetFullPath(Path.Combine(baseDir, "..", "..", "..", "wwwroot")),
            Path.GetFullPath(Path.Combine(baseDir, "..", "..", "..", "..", "mdset-web", "dist"))
        };

        for (int i = 0; i < candidates.Length; i++) {
            if (Directory.Exists(candidates[i]) && File.Exists(Path.Combine(candidates[i], "index.html"))) {
                return candidates[i];
            }
        }

        string fallback = Path.Combine(baseDir, "wwwroot");
        Directory.CreateDirectory(fallback);
        return fallback;
    }

    /// <summary> 解析前端入口 URL（存在 MDSET_DEV_URL 环境变量时直连 Vite HMR，否则走免端口虚拟主机） </summary>
    public static string ResolveEntryUrl(string hashRoute) {
        string? devUrl = Environment.GetEnvironmentVariable("MDSET_DEV_URL");
        string suffix = string.IsNullOrWhiteSpace(hashRoute) ? string.Empty : hashRoute;
        if (!string.IsNullOrWhiteSpace(devUrl)) {
            return devUrl.TrimEnd('/') + "/" + suffix;
        }

        return $"https://{VirtualHostName}/index.html{suffix}";
    }

    /// <summary> 为 WebView2 绑定免端口静态资源映射与 mdset:// 本地图片资产拦截（支持备选根目录兜底，如速记小窗 QuickVault） </summary>
    public static void ConfigureWebViewHost(
        CoreWebView2 coreWebView,
        Func<string?> currentWorkspaceRootProvider,
        Func<string?>? fallbackWorkspaceRootProvider = null) {
        coreWebView.Settings.AreDefaultContextMenusEnabled = false;
        coreWebView.Settings.IsStatusBarEnabled = false;
        coreWebView.Settings.AreBrowserAcceleratorKeysEnabled = true;

#if DEBUG
        coreWebView.Settings.AreDevToolsEnabled = true;
#else
        coreWebView.Settings.AreDevToolsEnabled = false;
#endif

        string wwwRoot = ResolveWwwRootDir();
        coreWebView.SetVirtualHostNameToFolderMapping(
            VirtualHostName,
            wwwRoot,
            CoreWebView2HostResourceAccessKind.Allow);

        coreWebView.AddWebResourceRequestedFilter("mdset://*", CoreWebView2WebResourceContext.All);
        coreWebView.WebResourceRequested += (_, args) => {
            HandleMdsetSchemeRequest(
                coreWebView,
                args,
                currentWorkspaceRootProvider(),
                fallbackWorkspaceRootProvider?.Invoke());
        };
    }

    private static void HandleMdsetSchemeRequest(
        CoreWebView2 coreWebView,
        CoreWebView2WebResourceRequestedEventArgs args,
        string? primaryRootDir,
        string? fallbackRootDir) {
        string uriStr = args.Request.Uri;
        if (!uriStr.StartsWith("mdset://", StringComparison.OrdinalIgnoreCase)) {
            return;
        }

        string trustedOrigin = ResolveTrustedCorsOrigin();
        if (string.IsNullOrWhiteSpace(primaryRootDir) && string.IsNullOrWhiteSpace(fallbackRootDir)) {
            args.Response = coreWebView.Environment.CreateWebResourceResponse(null, 404, "Not Found", $"Access-Control-Allow-Origin: {trustedOrigin}");
            return;
        }

        try {
            string stripped = uriStr.Substring("mdset://".Length);
            int queryIdx = stripped.IndexOfAny(new[] { '?', '#' });
            if (queryIdx >= 0) {
                stripped = stripped.Substring(0, queryIdx);
            }

            string decodedRel = Uri.UnescapeDataString(stripped).TrimStart('/');
            string? fullPath = TryResolveExistingAsset(primaryRootDir, decodedRel)
                ?? TryResolveExistingAsset(fallbackRootDir, decodedRel);

            if (string.IsNullOrEmpty(fullPath)) {
                args.Response = coreWebView.Environment.CreateWebResourceResponse(null, 404, "Not Found", $"Access-Control-Allow-Origin: {trustedOrigin}");
                return;
            }

            byte[] bytes = File.ReadAllBytes(fullPath);
            MemoryStream mem = new(bytes);
            string contentType = ResolveMimeType(fullPath);
            string headers = $"Content-Type: {contentType}\r\nCache-Control: no-cache\r\nAccess-Control-Allow-Origin: {trustedOrigin}";
            args.Response = coreWebView.Environment.CreateWebResourceResponse(mem, 200, "OK", headers);
        }
        catch {
            args.Response = coreWebView.Environment.CreateWebResourceResponse(null, 403, "Forbidden", $"Access-Control-Allow-Origin: {trustedOrigin}");
        }
    }

    private static string? TryResolveExistingAsset(string? rootDir, string decodedRel) {
        if (string.IsNullOrWhiteSpace(rootDir)) {
            return null;
        }

        try {
            string candidate = PathGuardHelper.ResolveSafePath(rootDir, decodedRel);
            return File.Exists(candidate) ? candidate : null;
        }
        catch {
            return null;
        }
    }

    private static string ResolveTrustedCorsOrigin() {
        string? devUrl = Environment.GetEnvironmentVariable("MDSET_DEV_URL");
        if (!string.IsNullOrWhiteSpace(devUrl) && Uri.TryCreate(devUrl, UriKind.Absolute, out Uri? devUri)) {
            return devUri.GetLeftPart(UriPartial.Authority);
        }

        return $"https://{VirtualHostName}";
    }

    private static string ResolveMimeType(string filePath) {
        string ext = Path.GetExtension(filePath).ToLowerInvariant();
        return ext switch {
            ".png" => "image/png",
            ".jpg" or ".jpeg" => "image/jpeg",
            ".gif" => "image/gif",
            ".webp" => "image/webp",
            ".svg" => "image/svg+xml",
            ".bmp" => "image/bmp",
            ".ico" => "image/x-icon",
            ".pdf" => "application/pdf",
            _ => "application/octet-stream"
        };
    }
}
