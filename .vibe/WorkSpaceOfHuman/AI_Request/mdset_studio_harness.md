# MDSet Studio — 原型审查与 Harness Agent 落地开发任务计划

> **版本**：v1.0
> **定位**：面向 Harness 自动化开发 Agent 的工程化执行蓝图
> **基准依赖**：`docs/MDSet_Studio_PRD.md`、`docs/reference_prototype.html`（`mdset_studio_md.html`）
> **新增范围**：Windows 系统托盘隐藏图标驻留、全局热键唤起速记小窗（Quick Note）

---

## 1. 原型与代码审查（`mdset_studio_md.html` 审计）

当前前端原型的 Fluent 2 色彩令牌、悬浮圆角 Ribbon 卡片、四区固定视口布局、右侧旁路批注流以及底部状态栏节奏均达到高还原度，**其 CSS 变量与界面几何比例直接作为生产前端的唯一视觉基准**。

从“单页 HTML 原型”走向“可交付的桌面应用”，必须修复以下 **6 个架构缺口**：

1. **宿主路线必须锁定为 `WPF (.NET 8) + WebView2`**：新增“系统托盘驻留”与“全局热键唤起速记小窗”后，纯 Photino.NET 缺乏原生 Win32 托盘、全局热键与多窗口焦点管理能力；采用 C# WPF 托管 WebView2 可原生接管消息循环与多窗口生命周期。
2. **所见即所得画布目前为只读渲染**：原型中 `#wysiwyg-article` 仅通过正则把 Markdown 渲染为静态 HTML，无法直接打字编辑；生产版必须替换为 TipTap（ProseMirror）或 Milkdown 内核。
3. **旁路批注高亮存在破坏 DOM 风险**：原型采用 `html.replace(qEsc, ...)` 字符串替换渲染批注，跨标签或重复词句会错位；生产版需改为 ProseMirror `DecorationSet` + `prefix / quote / suffix` 上下文定位。
4. **导出/恢复逻辑仅为前端模拟**：原型的 `exportArchive` 导出的是纯 JSON 伪装成 `.mdset.zip`，解密校验为硬编码口令；生产版需全部下沉至 C# 实现真实 `ZipArchive` 与 `PBKDF2-SHA256 + AES-256-GCM` 认证加密及 Zip Slip 路径防穿越。
5. **外部 CDN 与内存资产协议不符合离线规范**：原型依赖 `unpkg.com` 拉取 Lucide 图标且图片走 `data:` URI；生产版需全部本地 Vite 打包，通过 WebView2 虚拟主机映射前端，并通过 `mdset://assets/...` 自定义拦截安全供给本地图片。
6. **交互闭环细节缺失**：`视图` 中隐藏左侧页面导航栏后缺少左上角悬浮展开按钮；页面树拖拽仅支持平铺重排，且缺少节点右键菜单（重命名、删除、在资源管理器定位）。

---

## 2. 新增桌面级需求规范（托盘驻留 + 速记小窗）

### 2.1 系统托盘驻留（进入隐藏图标区）

* **关闭即驻留**：点击主窗口关闭按钮默认隐藏主窗体进入系统托盘隐藏图标区（不结束进程），仅通过托盘右键菜单的“退出 MDSet Studio”彻底释放进程、注销全局热键并清理 `%TEMP%` 临时只读预览目录；设置中保留“关闭主窗口行为：最小化到托盘 / 直接退出”开关。
* **单实例守护（Single Instance）**：使用全局 `Mutex` + `NamedPipeServerStream`。应用已驻留托盘时，再次运行 exe 或双击 `.mdset` / `*.mdset.zip` 不产生重复托盘图标，而是把文件路径经管道发给已有实例并激活主窗口。
* **托盘交互规范**：
  * 左键单击：唤起主窗口（可配置为单击唤起小窗、双击唤起主窗）。
  * 右键菜单：`唤起快速笔记小窗 (Alt+Shift+N)`、`打开主窗口`、`最近工作区 >`、`开机自启动`（读写当前用户注册表 `Run` 项）、`退出`。

### 2.2 全局唤起快速笔记小窗（Quick Note）

* **瞬时唤起架构（Pre-warm & Hide）**：主窗与速记小窗共享同一个 `CoreWebView2Environment`。程序启动驻留托盘后在后台预热隐藏态的小窗实例；按下全局热键（默认 `Alt+Shift+N`，可在设置修改）或点击托盘菜单时直接 `Show() + Activate()` 并自动聚焦输入框；关闭或按 `Esc` 仅执行 `Hide()`，唤起延迟控制在 `< 100ms`。
* **极简悬浮窗形态**：默认 `420 × 520 px` 无边框圆角 Fluent 2 窗口（支持拖拽移动与尺寸记忆），移除 Ribbon 与左右侧栏；顶部仅保留：**投递目标下拉框**、**窗口置顶图钉（Topmost）**、**在主窗口展开**、**隐藏按钮**；编辑区支持基础 Markdown 快捷键与 `Ctrl+V` 截图粘贴自动入库 `assets/`。
* **双模式落盘与主窗无感联动**：
  * **落盘策略 1（默认 — 追加至今日速记）**：向目标工作区的 `pages/quick-notes/YYYY-MM-DD.md` 追加带时间戳小节（如 `### 14:35`）的记录。
  * **落盘策略 2（存为独立草稿页）**：生成 `pages/note_YYYYMMDD_HHmmss.md`，主窗口左侧“未归档页面”分组即时可见。
  * **无工作区兜底**：当前未打开任何项目时，自动投递至内置默认速记库 `%LocalAppData%\MDSetStudio\QuickVault\`（标准 `.mdset` 工作区结构）。
  * **自写防冲突标记**：小窗写入磁盘前向后端 `FileSystemWatcher` 注册短暂的内部写入白名单，主窗口若正好打开同一页面则静默刷新，绝不误弹“外部编辑器冲突横幅”。

---

## 3. 仓库结构与技术栈锁定

```text
MDSetStudio/
├── src/
│   ├── MDSet.Core/              # 纯 C# (.NET 8) 类库：Manifest模型、路径校验、资产扫描、ZIP/AES-GCM归档、Watch防抖
│   ├── MDSet.Desktop/           # C# WPF (.NET 8) + WebView2 宿主：托盘、单实例管道、全局热键、主窗与小窗管理、IPC路由
│   └── mdset-web/               # Vite + React + TypeScript：主编辑器路由 (/) 与速记小窗路由 (/quick-note)
├── tests/
│   └── MDSet.Core.Tests/        # xUnit 单元测试（对账、孤儿扫描、加解密、Zip Slip 防护）
└── docs/
    ├── MDSet_Studio_PRD.md
    ├── MDSet_Studio_Harness_Plan.md
    └── reference_prototype.html # 唯一视觉基准
```

**技术约束**：
* 桌面宿主：`WPF (.NET 8) + Microsoft.Web.WebView2`
* 系统托盘：`H.NotifyIcon.Wpf`（或内置 `System.Windows.Forms.NotifyIcon`）
* 前端工程：`React 18 + TypeScript + Vite + TipTap (ProseMirror) + lucide-react`
* 严禁引入 Electron 或任何在线 CDN 资源

---

## 4. 分阶段开发任务计划（Harness Agent 执行序列）

### Phase 1：C# 核心域层（`MDSet.Core`）与全量单测

* **目标**：完成不依赖任何 UI 的工作区引擎与归档加密内核。
* **核心任务**：
  1. 实现 `ProjectManifest`、`PageNode`、`CommentThread` 强类型模型与 JSON 序列化（强制 `/` 分隔相对路径，拒绝盘符绝对路径）。
  2. 实现 `WorkspaceService`：初始化标准目录（`*.mdset`、`pages/`、`assets/`、`meta/`）、双向目录对账（缺失节点 `status=missing` 与 `pages/` 下未归档 `.md`）、图片写入（`SHA256[0..8]` 哈希前缀防重名）。
  3. 实现 `HealthScanner`：扫描全集 `.md` 提取相对图片引用与跨页链接，输出 `brokenLinks` 与 `orphanAssets`。
  4. 实现 `ArchiveService`：导出 `*.mdset.zip`（跳过 `workspace.local.json` 与 `.git/`，可选剔除孤儿图片；图片 `NoCompression`、文本 `Fastest`；可选 `PBKDF2-SHA256 + AES-256-GCM` 加密套壳）；恢复解压时执行严格 `Path.GetFullPath` Zip Slip 校验，支持解压至 `%TEMP%` 只读预览目录。
  5. 实现 `WorkspaceWatcher`：带 300ms 防抖与“内部自写白名单时间窗”的 `FileSystemWatcher`。
* **验收标准（DoD）**：`dotnet test` 全绿，覆盖加密导出→错误口令抛认证异常→正确口令还原、恶意 `../evil.txt` 拦截、孤儿图剔除、自写文件不误触发外部冲突事件。

### Phase 2：WPF 桌面宿主、托盘驻留与速记小窗调度（`MDSet.Desktop`）

* **目标**：搭建双窗口桌面外壳、系统托盘隐藏图标驻留、单实例调度与前后端 IPC 通道。
* **核心任务**：
  1. **单实例与文件关联**：启动争抢全局 `Mutex`；若已存在实例，通过 `NamedPipeClientStream` 转发命令行参数（`.mdset` / `*.mdset.zip`）后立即退出。
  2. **系统托盘模块**：关闭主窗默认隐藏至托盘隐藏图标区；实现左键唤起与完整右键菜单（唤起小窗、打开主窗、最近工作区、开机自启、彻底退出）。
  3. **全局热键与速记小窗宿主**：Win32 `RegisterHotKey` 注册默认 `Alt+Shift+N`（处理热键冲突提示）；实现无边框圆角可拖拽 `QuickNoteWindow`（支持 Topmost 与坐标记忆），与 `MainWindow` 共享 `CoreWebView2Environment` 并采用“后台预热 + Hide/Show 复用”。
  4. **资源拦截与 IPC 路由**：注册虚拟主机映射前端构建产物，拦截 `mdset://assets/...` 安全返回本地图片流；暴露强类型 JSON-RPC 桥接，对接 `IWorkspaceBridge` 与新增 `IQuickNoteBridge`。
* **验收标准（DoD）**：主窗点 `×` 后进入系统托盘隐藏区，重复运行 exe 仅激活原实例；前台按下 `Alt+Shift+N` 后速记小窗 `< 100ms` 置顶弹出，按 `Esc` 隐藏且内存无泄漏。

### Phase 3：生产级前端移植（`mdset-web` 主窗口 `/`）

* **目标**：1:1 继承原型视觉风格，替换伪编辑器与伪批注为 ProseMirror/TipTap 内核，接入真实 IPC。
* **核心任务**：
  1. **样式无损迁移**：抽离 `reference_prototype.html` 中的 Fluent 2 Light / Sepia / Dark Tokens、悬浮圆角 Ribbon 卡片、四区布局与四套文档主题，图标改为本地 `lucide-react`。
  2. **真所见即所得内核**：用 TipTap 替换 `#wysiwyg-article`，支持标准 Markdown 双向序列化（表格、任务列表、代码块、Callout、Mermaid、LaTeX、跨页链接），拦截剪贴板粘贴与拖拽图片调用 `saveAsset()`。
  3. **旁路批注 Decoration 引擎**：基于 ProseMirror `DecorationSet` 实现正文高亮与右侧批注卡片双向联动，锚点采用 `prefix + quote + suffix` 定位并在失配时降级为“孤立批注”。
  4. **交互补齐**：补全左侧栏折叠后的左上角悬浮展开按钮、页面树多级父子拖拽排序与节点右键菜单；对接真实 `IWorkspaceBridge`（保留 `MockWorkspaceBridge` 仅用于浏览器独立调试）。
* **验收标准（DoD）**：断网环境下视觉与 `reference_prototype.html` 一致；所见即所得直接输入、贴图、加批注后，磁盘 `.md` 100% 纯净无私有污染，图片落在 `assets/`，批注落在 `meta/comments.json`。

### Phase 4：速记小窗前端（`/quick-note`）与全链路联调打包

* **目标**：完成速记小窗界面、Backstage 真实业务联调、异常横幅验证与独立部署包构建。
* **核心任务**：
  1. **速记小窗 UI (`/quick-note`)**：复用 Fluent 2 Token 与精简版 TipTap 编辑器；实现自定义拖拽标题栏、投递目标切换（今日速记追加 / 新建未归档页 / 默认速记库）、置顶图钉、“在主窗口打开”按钮及 `Ctrl+Enter` 保存隐藏 / `Esc` 隐藏。
  2. **双窗口同步联调**：验证小窗保存后主窗口静默更新、不误弹外部冲突横幅；外部编辑器修改同一文件时正常弹出琥珀色冲突横幅与 Diff 对比。
  3. **Backstage 与归档验收**：跑通真实加密导出 `*.mdset.zip` → 错误口令红字抖动 → 正确口令恢复至新目录 → 只读预览横幅一键解锁。
  4. **一键构建脚本**：先执行 `npm run build` 输出至 `MDSet.Desktop/wwwroot`，再执行 `dotnet publish`。
* **验收标准（DoD）**：完整跑通端到端冒烟测试：托盘驻留 → 热键唤起小窗贴图速记 → 主窗将笔记拖入正式树 → 添加旁路批注 → 清理孤儿图并加密导出 `*.mdset.zip` → 在新目录成功解密恢复打开。

---

## 5. 给 Harness Agent 的防越界守则

1. **红线禁止**：严禁在主工具栏添加局部字号、字体颜色、文字底纹按钮；严禁将批注或页面排序元数据写入 `.md` 正文。
2. **样式锁死**：前端组件的颜色、阴影、圆角、字号与四区尺寸必须直接复刻 `reference_prototype.html` 的 CSS 变量，不得擅自改版设计风格。
3. **契约先行**：严格按 Phase 1 → Phase 4 顺序推进；每完成一个 Phase 先跑通该阶段 DoD 并输出简短验收回执（变更文件列表 + 测试/运行结果），不得跳过测试堆叠下一阶段代码。