# Skill 与命令行桥（`mdset` CLI）

详细介绍面向 AI Agent 的 `mdset` 命令行协作桥、环境变量配置方式、全局 Skill 库登记位置以及外部项目管理命令。

## 一、环境变量与全局命令配置

要让任意终端、脚本或 AI Agent 直接执行 `mdset` 命令，建议按以下方式配置系统环境变量：

1. **将命令入口加入系统 `PATH`**（二选一）：
   - **推荐（VIBE 体系）**：确认系统 `PATH` 已包含 `%VIBE_BIN%`（其中已放置轻量包装器 `mdset.cmd` 指向 `dist\MDSetCli\mdset.exe`）。
   - **独立使用**：直接将发布目录 `dist\MDSetCli` 加入系统 `PATH`。
2. **可选辅助环境变量**：
   - `MDSET_WORKSPACE`：指定默认工作区目录或 `.mdset` 文件路径（优先级：`--workspace/-w` > `MDSET_WORKSPACE` > 桌面端 `settings.json` 最近打开工作区）。
   - `MDSET_STUDIO_EXE`：指定 `MDSetStudio.exe` 绝对路径，供 `mdset ws open` 一键唤起桌面端（若 `dist/MDSetCli` 与 `dist/MDSetStudio` 同级目录则自动发现）。

验证环境是否就绪：

```powershell
mdset --version
mdset help --for-agent
```

## 二、全局 Skill 库入口

本工具的标准化 AI 技能文档已同步沉淀至项目本地与公共全局 Skill 库，AI Agent 读取后即可零成本掌握完整工作流：
- **全局 Skill 库（权威真源）**：`%VIBE_SKILL_LIBRARY%\Laster\MDSetStudio\mdset-agent-cli-bridge.skill.md`（已在 `%VIBE_SKILL_LIBRARY%\Laster\index.md` 单开 **MDSet Studio 文档协作** 章节登记）。
- **项目本地镜像**：`.vibe/AI_Skill/mdset-agent-cli-bridge/SKILL.md`。

## 三、Agent 黄金三步协作流

1. **CLI 管结构并取绝对路径**：使用 `mdset page list` / `mdset page path` / `mdset page create` 操作目录树，获取返回的 `absolutePath`、`linkFromToc` 与 `assetsRelPrefix`。
2. **原生工具直写纯净 `.md`**：直接调用 Agent 原生 `read_file` / `edit_file` / `write_file` 读写 `absolutePath`，彻底避免 Windows Shell 多行转义与编码破坏。
3. **首页目录同步与体检**：执行 `mdset toc sync --with-summary --with-headings` 与 `mdset ws health --strict` 确认 0 死链、0 漂移。

## 四、外部项目维护常用命令

```powershell
# 1. 一键在任意目录创建标准工作区或官方 QuickStart 样板，并注册进桌面端最近列表
mdset ws create --dir "D:\Docs\ProjectDocs" --title "项目文档" --with-toc --register-recent
mdset ws create --dir "D:\Docs\QuickStart" --quickstart --with-toc --register-recent

# 2. 将已有外部工作区登记到桌面端最近列表
mdset ws register "D:\Docs\ExistingWorkspace"

# 3. 查看或修改工作区配置（标题 / 主题 / 栏宽 / 资产目录）
mdset ws config --title "新名称" --theme academic --layout-width wide

# 4. 命令行一键导出整套工作区为单个合并 Markdown
mdset ws export-md --out "D:\Exports\AllInOne.md"

# 5. 直接在桌面端 MDSetStudio.exe 中打开当前工作区
mdset ws open
```
