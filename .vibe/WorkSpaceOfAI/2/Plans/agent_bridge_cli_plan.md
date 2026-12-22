# MDSet Studio Agent 协作桥（`mdset` CLI）实施方案（已审批）

> **负责干员**：墨桥 (MoQiao) · 员工 ID `2`
> **审批决策**：全部采用推荐项 `A`
> 1. 全局命令入口：发布至 `dist/MDSetCli/mdset.exe`，并在 `%VIBE_BIN%` 放置轻量 `mdset.cmd` 包装器。
> 2. 默认工作区定位：`--workspace` > `MDSET_WORKSPACE` > `settings.json` 最近打开工作区。
> 3. 第一页目录默认形态：简洁嵌套相对链接树（跳过目录页自身），可选 `--with-summary` / `--with-headings` / `--include-self`。
> 4. 页面变动联动：第一页已存在 `<!-- mdset:toc:start -->` 锚块时自动静默同步（支持 `--no-sync-toc` 关闭或 `--sync-toc` 强制初始化）。

## 核心交付范围
1. **`MDSet.Core` 扩展**：新增 `AgentBridgeModels.cs`、`PageTreeHelper.cs`、`TocSyncHelper.cs`、`WorkspaceDiscoveryHelper.cs`。
2. **`MDSet.Cli`（`mdset.exe`）**：零第三方依赖 `net8.0` 命令行桥，提供 `ws` / `page` / `toc` / `asset` / `comment` / `archive` / `help --for-agent` 全套子命令与统一 UTF-8 JSON 信封 / `--path-only` 模式。
3. **桌面端热同步**：补齐 `src/mdset-web/src/stores/useStudioStore.ts` 中 `handleExternalFileChanged` 对 `*.mdset` 与 `meta/comments.json` 的外部变更刷新。
4. **测试与技能**：新增 `AgentBridgeCoreTests.cs` 与 `tests/MDSet.Cli.Tests/CliEndToEndTests.cs`，蒸馏 `.vibe/AI_Skill/mdset-agent-cli-bridge/SKILL.md` 并注册索引。
