namespace MDSet.Cli.Helpers;

/// <summary> 解析后的 CLI 参数容器（零反射、强类型无 Tuple） </summary>
public sealed class ParsedCliArgs {
    public List<string> Positionals { get; } = new();
    public Dictionary<string, string> Options { get; } = new(StringComparer.OrdinalIgnoreCase);
    public HashSet<string> Flags { get; } = new(StringComparer.OrdinalIgnoreCase);

    public bool HasFlag(params string[] names) {
        for (int i = 0; i < names.Length; i++) {
            if (Flags.Contains(names[i])) {
                return true;
            }
        }

        return false;
    }

    public string? GetOption(params string[] names) {
        for (int i = 0; i < names.Length; i++) {
            if (Options.TryGetValue(names[i], out string? value)) {
                return value;
            }
        }

        return null;
    }

    public int? GetIntOption(params string[] names) {
        string? raw = GetOption(names);
        if (string.IsNullOrWhiteSpace(raw)) {
            return null;
        }

        if (!int.TryParse(raw.Trim(), out int parsed)) {
            throw new ArgumentException($"参数 {names[0]} 需要整数值，实际收到: {raw}");
        }

        return parsed;
    }
}

/// <summary> 轻量确定性命令行参数解析器（显式声明取值选项，杜绝布尔开关吞并位置参数） </summary>
public static class CliArgParserHelper {
    private static readonly HashSet<string> ValueTakingOptions = new(StringComparer.OrdinalIgnoreCase) {
        "--workspace", "-w",
        "--dir", "-d",
        "--title", "-t",
        "--parent", "-p",
        "--after",
        "--before",
        "--index",
        "--file", "-f",
        "--template",
        "--from-file",
        "--page",
        "--max-depth",
        "--from-page",
        "--alt",
        "--quote", "-q",
        "--content", "-c",
        "--author",
        "--thread",
        "--out", "-o",
        "--in", "-i",
        "--password",
        "--theme",
        "--layout-width",
        "--assets-dir",
        "--preset",
        "--from",
        "--subdir"
    };

    /// <summary> 解析原始命令行参数数组 </summary>
    public static ParsedCliArgs Parse(string[] args) {
        ParsedCliArgs result = new();
        bool endOfOptions = false;

        for (int i = 0; i < args.Length; i++) {
            string token = args[i];
            if (endOfOptions) {
                result.Positionals.Add(token);
                continue;
            }

            if (token == "--") {
                endOfOptions = true;
                continue;
            }

            if (token.StartsWith("--", StringComparison.Ordinal) || (token.StartsWith("-", StringComparison.Ordinal) && token.Length == 2)) {
                int eqIdx = token.IndexOf('=');
                if (eqIdx > 0) {
                    string key = token.Substring(0, eqIdx);
                    string val = token.Substring(eqIdx + 1);
                    result.Options[key] = val;
                    continue;
                }

                if (ValueTakingOptions.Contains(token)) {
                    if (i + 1 >= args.Length) {
                        throw new ArgumentException($"参数 {token} 缺少取值。");
                    }

                    result.Options[token] = args[++i];
                    continue;
                }

                result.Flags.Add(token);
                continue;
            }

            result.Positionals.Add(token);
        }

        return result;
    }
}
