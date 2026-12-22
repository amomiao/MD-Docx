---
name: mdset-agent-cli-bridge
description: Use this skill when an AI Agent needs to create, register, configure, read, edit, export, or maintain MDSet Studio (*.mdset) document workspaces via the `mdset` CLI bridge while editing pure `.md` files natively by absolute path and keeping the Page 1 Table of Contents synchronized.
---

# MDSet Studio Agent 协作桥（`mdset` CLI）标准操作手册

## 一、环境准备与项目拉取（首次使用必看）

### 0. 检查本地是否存在项目 / CLI（**必做交互**）
> **重要约定**：在准备拉取或重建前，Agent **必须先明确告知用户「本地是否已存在项目 / `mdset` 命令」，并询问用户「是否要拉取仓库及目标目录」**；严禁未经用户确认擅自 `git clone` 或覆写本地现有目录。

快速探测方式：
```powershell
Get-Command mdset -ErrorAction SilentlyContinue
```
- **若本地已存在项目**：直接进入下方环境变量校验即可，无需重复拉取。
- **若本地不存在项目且用户确认拉取**，执行以下指令从远端拉取并发布 `mdset.exe`：
```powershell
git clone https://github.com/amomiao/MD-Docx.git <目标目录>
dotnet publish "<目标目录>\src\MDSet.Cli\MDSet.Cli.csproj" -c Release -o "<目标目录>\dist\MDSetCli"
```
如需同时构建并发布桌面端 `MDSetStudio.exe`，可直接运行仓库根目录的 `BuildRelease.bat`。

### 1. 命令行入口加入 `PATH`（二选一）
   - **推荐**：将 `VIBE_BIN`（内含 `mdset.cmd` 包装器）或 `dist\MDSetCli\`（内含 `mdset.exe`）加入系统 `PATH`。
   - 校验：`mdset --version` 应返回 `{"ok":true,"command":"version","data":{"name":"mdset","version":"1.0.0"}}`。
2. **可选环境变量**：
   - `MDSET_WORKSPACE`：默认目标工作区目录或 `.mdset` 文件路径（优先级仅次于 `--workspace/-w`；省略时自动读取桌面端 `settings.json` 的 `LastWorkspacePath`）。
   - `MDSET_STUDIO_EXE`：`MDSetStudio.exe` 绝对路径（供 `mdset ws open` 唤起桌面端；若 `dist/MDSetCli` 与 `dist/MDSetStudio` 同级则自动发现，无需手动配置）。

---

## 二、核心协作范式（3 步黄金工作流）
MDSet Studio 严守 **100% 纯净 `.md` 正文 + `/` 相对路径清单（`*.mdset`）+ 旁路批注（`meta/comments.json`）** 红线。**严禁直接手改 `*.mdset` JSON 或把大段 Markdown 塞进 Shell 参数**：

1. **结构定位 / 建页拿绝对路径**：调用 `mdset page list` / `mdset page path` / `mdset page create` 完成结构 CRUD，获取返回的 `absolutePath`、`linkFromToc` 与 `assetsRelPrefix`。
2. **原生直写纯净 `.md`**：直接用 Agent 原生文件工具（`read_file` / `edit_file` / `write_file`）读写 `absolutePath` 指向的标准 `.md` 文件。
3. **目录同步与健康体检**：收尾执行 `mdset toc sync [--with-summary]` 与 `mdset ws health --strict` 确保第一页目录与全库链接 0 漂移、0 死链。

> 正在运行的 `MDSetStudio.exe` 会自动热同步 `.md`、`*.mdset` 与 `meta/comments.json`，无需重启桌面端。

---

## 三、全量命令速查

### 1. 外部项目管理与工作区生命周期（`ws`）
```powershell
# 查看全部可用工作区与当前默认工作区
mdset ws list
mdset ws current --path-only

# 创建标准工作区 或 一键拉起官方 QuickStart 样板工作区
mdset ws create --dir "D:\Docs\MyManual" --title "产品手册" --with-toc --register-recent
mdset ws create --dir "D:\Docs\QuickStart" --quickstart --with-toc --register-recent

# 将已有工作区注册进桌面端最近列表
mdset ws register "D:\Docs\ExistingWorkspace"

# 读取或修改工作区配置（标题、主题、栏宽、资产目录）
mdset ws config
mdset ws config --title "新标题" --theme academic --layout-width wide

# 合并导出整套工作区（或单页）为独立单文件 Markdown
mdset ws export-md --out "D:\Exports\Manual.md"
mdset ws export-md --out "D:\Exports\Intro.md" --page p-intro --no-toc

# 在桌面端 MDSetStudio.exe 中打开当前工作区
mdset ws open

# 查看工作区概览与严格健康体检（死链/缺失页/孤儿图）
mdset ws info
mdset ws health --strict
```

### 2. 页面树 CRUD（`page`，均返回 `pageId` / `relativePath` / `absolutePath` / `assetsRelPrefix`）
```powershell
mdset page list --flat
mdset page path "系统架构" --path-only
mdset page create --title "接口规范" --parent p-xxxx
mdset page create --title "迁移指南" --from-file ".\draft.md" --sync-toc
mdset page rename p-xxxx --title "新标题" --rename-file
mdset page move p-xxxx --parent root --after p-intro
mdset page delete p-xxxx --recursive
mdset page adopt --all
```

### 3. 第一页目录专项辅助（`toc`）
第一页（默认 `manifest.Pages[0]`）支持零污染 HTML 注释受控锚块 `<!-- mdset:toc:start --> ... <!-- mdset:toc:end -->`，锚块外手写正文 100% 保留：
```powershell
mdset toc inspect
mdset toc sync --with-summary --with-headings
mdset toc check   # 不同步时返回退出码 4
```

### 4. 图片资产、旁路批注与加密归档（`asset` / `comment` / `archive`）
```powershell
mdset asset add "C:\temp\arch.png" --from-page p-xxxx --alt "架构图"
mdset asset list --orphans-only
mdset asset clean --dry-run

mdset comment add --page p-xxxx --quote "原文片段" --content "审校建议" --author "Agent"
mdset comment list --page p-xxxx --unresolved-only
mdset comment reply --thread c-xxxx --content "已修订"
mdset comment resolve --thread c-xxxx

mdset archive export --out "D:\Exports\Book.mdset.zip" --password "secret"
mdset archive restore --in "D:\Exports\Book.mdset.zip" --dir "D:\Restored" --password "secret"
```

---

## 四、退出码契约
- `0`：成功（stdout 输出 UTF-8 JSON `{ok, command, workspace, data}`，或 `--path-only` 单行路径）
- `2`：参数/命令格式错误
- `3`：目标工作区、页面或批注不存在
- `4`：路径安全拦截、树环路/未加 `--recursive` 冲突，或 `toc check` / `ws health --strict` 校验未通过
- `1`：其他运行时错误

> 随时可运行 `mdset help --for-agent` 获取单次压缩版速查。
