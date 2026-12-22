using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using MDSet.Core.Models;

namespace MDSet.Cli.Helpers;

/// <summary> CLI 统一出站 JSON 信封与退出码规范 </summary>
public static class CliOutputHelper {
    public const int ExitOk = 0;
    public const int ExitRuntimeError = 1;
    public const int ExitInvalidArgs = 2;
    public const int ExitNotFound = 3;
    public const int ExitPolicyOrValidationFailed = 4;

    private static readonly JsonSerializerOptions CompactJsonOptions = new() {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        WriteIndented = false
    };

    private static readonly JsonSerializerOptions PrettyJsonOptions = new() {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        WriteIndented = true
    };

    /// <summary> 输出成功响应（支持 --path-only 纯路径单行输出或统一 JSON 信封） </summary>
    public static int WriteSuccess(
        string command,
        WorkspaceOpenResult? ws,
        object data,
        bool pretty,
        bool pathOnly = false,
        string? pathOnlyValue = null,
        int exitCode = ExitOk,
        string? resolvedSource = null,
        string? warning = null) {
        if (pathOnly && !string.IsNullOrEmpty(pathOnlyValue)) {
            Console.Out.WriteLine(pathOnlyValue);
            return exitCode;
        }

        object? workspaceHeader = ws == null
            ? null
            : new {
                title = ws.Manifest.Title,
                rootDir = ws.RootDir,
                mdsetPath = ws.MdsetPath,
                resolvedSource,
                warning
            };

        object envelope = new {
            ok = exitCode == ExitOk,
            command,
            workspace = workspaceHeader,
            data
        };

        string json = JsonSerializer.Serialize(envelope, pretty ? PrettyJsonOptions : CompactJsonOptions);
        Console.Out.WriteLine(json);
        return exitCode;
    }

    /// <summary> 向 stderr 输出结构化错误 JSON 并返回明确退出码 </summary>
    public static int WriteError(string command, string errorCode, string message, int exitCode, bool pretty, object? details = null) {
        object envelope = new {
            ok = false,
            command,
            errorCode,
            error = message,
            details
        };

        string json = JsonSerializer.Serialize(envelope, pretty ? PrettyJsonOptions : CompactJsonOptions);
        Console.Error.WriteLine(json);
        return exitCode;
    }
}
