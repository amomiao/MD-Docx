# Q7 交付回执 — MDSet Studio Agent 协作桥（`mdset` CLI）

- **负责干员**：墨桥 (MoQiao) · 员工 ID `2`
- **日期**：2026-12-22
- **状态**：PASSED（全量测试与发布产物验证通过）

## 1. 核心交付物
1. **`MDSet.Core` 内核能力扩展**（零第三方依赖，可被 CLI 与桌面端复用）：
   - `src/MDSet.Core/Models/AgentBridgeModels.cs`：页面树详情、创建/重命名/移动/删除/纳管、目录同步与巡检、工作区发现 DTO。
   - `src/MDSet.Core/Helpers/WorkspaceDiscoveryHelper.cs`：只读兼容 `%LocalAppData%\MDSetStudio\bootstrap.json` → `<DataRootDir>\config\settings.json`，实现 `--workspace` > `MDSET_WORKSPACE` > `LastWorkspacePath` 三级自动发现及最近列表注册。
   - `src/MDSet.Core/Helpers/PageTreeHelper.cs`：支持按 `pageId` / 相对路径 / 唯一文件名 / 唯一标题定位节点；语义化防碰撞文件名；树层级移动环路守卫；级联删除保护；`--rename-file` 全工作区相对链接自动重写；未归档 `.md` 自动提取 H1 纳管。
   - `src/MDSet.Core/Helpers/TocSyncHelper.cs`：第一页目录受控锚块（`<!-- mdset:toc:start --> ... <!-- mdset:toc:end -->`），100% 保留锚块外手写内容，支持首段简介（`--with-summary`）、二级标题导览（`--with-headings`）与目录漂移/死链巡检（`toc check`）。
2. **`MDSet.Cli`（`mdset.exe`）命令行桥**：
   - `src/MDSet.Cli/`（`net8.0`，零 NuGet 依赖，接入 `MDSetStudio.sln`）：覆盖 `ws`、`page`、`toc`、`asset`、`comment`、`archive`、`help --for-agent` 全 7 组子命令。
   - 统一 UTF-8 无 BOM 紧凑 JSON 信封（支持 `--pretty` 与 `--path-only` 纯路径单行输出），确定性退出码（`0`/`1`/`2`/`3`/`4`）。
   - 页面变更默认在第一页已存在目录锚块时自动静默同步 TOC（支持 `--no-sync-toc` 关闭或 `--sync-toc` 强制初始化）。
   - 发布产物：`dist/MDSetCli/mdset.exe`，并在 `%VIBE_BIN%\mdset.cmd` 安装全局调用包装器。
3. **桌面端热同步增强**：
   - `src/mdset-web/src/stores/useStudioStore.ts`：`handleExternalFileChanged` 补齐 `*.mdset` 清单变动与 `meta/comments.json` 旁路批注变动的实时刷新，重新构建前端并发布 `dist/MDSetStudio/MDSetStudio.exe`。
4. **配套 Agent Skill**：
   - `.vibe/AI_Skill/mdset-agent-cli-bridge/SKILL.md` 并登记至 `.vibe/AI_Skill/index.md`。

## 2. 验证结果
- `dotnet test MDSetStudio.sln`：**18/18 PASSED**（`MDSet.Core.Tests` 16/16 + `MDSet.Cli.Tests` 2/2 真实子进程 E2E）。
- `src/mdset-web`：`tsc --noEmit` 0 错误、Vitest **6/6 PASSED**、`vite build` 成功。
- Release 发布：`dist/MDSetCli/mdset.exe` 与 `dist/MDSetStudio/MDSetStudio.exe` 均 0 警告 0 错误。
- 全局命令实机冒烟：`mdset --version`、`mdset ws list --pretty`、`mdset ws current`、`mdset toc inspect` 均成功识别自定义数据根目录与当前活跃工作区。
