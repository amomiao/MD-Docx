# MDSet Studio (`MD-Docx`)

一款融合现代 **Microsoft Office（Fluent 2）** 交互结构与 **VS Code** 高频效用的纯文本 Markdown 文件集桌面编辑器，配套零依赖 **AI Agent 命令行协作桥（`mdset` CLI）**。

> **核心理念**：逻辑分页、样式与内容彻底分离、磁盘 `.md` 100% 纯净无私有语法污染、零外部 CDN 全离线运行。

---

## 核心特性

- **双引擎无缝编辑**：TipTap 所见即所得实时排版 + CodeMirror 6 源码对照；所见即所得复制自动携带纯净 Markdown；支持 VS Code 风格 `Ctrl + 点击` 跨页跳转与中文相对路径自动解码。
- **纯净文件集工作区（`*.mdset`）**：每一页对应磁盘上一个独立 `.md` 文件，图片经 SHA-256 去重托管于 `assets/`，审校批注独立存于旁路 `meta/comments.json`，绝不污染 `.md` 正文。
- **高效交互与快捷体验**：
  - 仿 AFFiNE 不抢焦点的 `/` 斜杠插入与跨页链接菜单
  - 轻按 `Alt` 切换全界面 2~3 字极简功能微标签
  - `F1` 快捷常用参数面板、Chrome 风格悬浮 `Ctrl+F/H` 查找替换
  - 系统托盘常驻 + `Alt+Shift+N` 预热速记小窗（支持折叠为迷你方形便签块与临时便签库）
  - 5 域独立 DPI 缩放与 APP 本体 / 增量数据物理分离
- **可扩展多格式导出**：内置 `IWorkspaceExporter` 插件注册表，默认支持：
  - **MDSet 分发包（`*.mdset.zip`）**：自动剔除孤儿图片 + 零依赖 `PBKDF2-SHA256 + AES-256-GCM` 认证加密
  - **单文件 Markdown（`*.md`）**：按页面树合并整套文档集（附目录）或导出当前页
  - **PNG 长图（`*.png`）**：离线 2x/1x 高清长图导出
- **AI Agent 命令行协作桥（`mdset` CLI）**：
  - 提供 `ws` / `page` / `toc` / `asset` / `comment` / `archive` / `help --for-agent` 全套命令
  - CLI 负责结构 CRUD 并返回 `absolutePath`，Agent 直接使用原生文件工具编辑纯净 `.md`
  - 第一页受控目录锚块（`<!-- mdset:toc:start/end -->`）自动同步且在 WYSIWYG 往返中无损保留
  - 支持 `cwd` 向上探测本地 `.vibe/Corpus/*.mdset` 与 `--require-local` 防跨项目串台

---

## 仓库结构

```text
MDSetStudio.sln
├── src/
│   ├── MDSet.Core/           # 零外部依赖 net8.0 业务内核（清单/路径守卫/健康扫描/归档/目录引擎/单MD导出）
│   ├── MDSet.Desktop/        # net8.0-windows WPF + WebView2 桌面宿主（单实例/托盘/热键/JSON-RPC桥）
│   ├── MDSet.Cli/            # net8.0 零依赖命令行协作桥（mdset.exe）
│   ├── MDSet.Launcher/       # 零黑框单文件 Windows 启动器（MDSetLauncher.exe，用于文件默认关联唤起）
│   └── mdset-web/            # React 18 + TypeScript + Vite + TipTap + CodeMirror 6 + Zustand 前端
├── tests/
│   ├── MDSet.Core.Tests/     # xUnit 内核单元测试
│   └── MDSet.Cli.Tests/      # xUnit CLI 真实子进程端到端集成测试
├── QuickStart/               # 官方样板与使用指南工作区（可直接用 MDSet Studio 打开 QuickStart.mdset）
├── docs/                     # PRD 与 Harness 架构规格文档
├── BuildRelease.bat          # 一键构建离线前端、桌面端、CLI 与单文件启动器
└── FastVerify.bat            # 快速回归校验脚本
```

---

## 快速构建与运行

### 环境要求
- Windows 10 / 11（已内置或安装 Microsoft Edge WebView2 Runtime）
- [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0)（或 .NET 9 SDK）
- [Node.js 20+](https://nodejs.org/)

### 一键发布
```powershell
.\BuildRelease.bat
```
产物输出：
- 桌面端：`dist\MDSetStudio\MDSetStudio.exe`
- 文件关联启动器（根目录零黑框单文件）：`MDSetLauncher.exe`
- Agent CLI 桥：`dist\MDSetCli\mdset.exe`

### 运行全量自动化测试
```powershell
# 前端 Lint、类型检查与 Vitest 单元测试
Push-Location src\mdset-web
npm install
npm run lint
npm run typecheck
npm test
Pop-Location

# 后端 Core + CLI 端到端测试
dotnet test MDSetStudio.sln
```

---

## `mdset` CLI 快速上手

将 `dist\MDSetCli` 加入系统 `PATH` 后，即可在任意终端或 AI Agent 中调用：

```powershell
# 查看面向 AI Agent 的压缩速查
mdset help --for-agent

# 初始化官方 QuickStart 样板或 VIBE 五大分类语料库
mdset ws create --dir ".\MyDocs" --title "产品手册" --with-toc --register-recent
mdset ws create --dir ".vibe\Corpus" --title "项目语料库" --preset vibe-corpus --register-recent

# 创建页面并获取绝对路径（Agent 原生编辑 .md 正文后自动同步首页目录）
mdset --require-local page create --title "系统架构" --path-only
mdset --require-local toc sync --with-summary --with-headings
mdset --require-local ws health --strict
```

更多操作指南、快捷键一览与二次开发说明，请直接用 MDSet Studio 打开仓库内官方样板 [QuickStart/QuickStart.mdset](./QuickStart/QuickStart.mdset)。
