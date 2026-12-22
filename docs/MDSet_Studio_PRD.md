# MDSet Studio（`.md文件集` 编辑器）产品需求规格说明书 (PRD)

> **版本**：v1.0  
> **定位**：基于现代 Microsoft Word（Fluent 2）交互结构、以纯净 Markdown 文件集为核心的桌面端文档编辑器  
> **适用范围**：前端 Task 模式开发、UI/UX 样式还原、前后端接口联调

---

## 1. 产品背景与核心原则

### 1.1 背景痛点
* **Microsoft Word / WPS**：Ribbon 交互成熟、单窗口体验优秀，但受制于真实世界打印需求，画面被死板锁定在 `竖 A4` 物理分页，且富文本内联样式容易导致排版混乱、观感欠佳。
* **传统 Markdown 编辑器**：语义干净、排版美观，但缺乏图片自动托管（外链易碎）、多文件组织松散、缺乏直观的审阅批注机制，对普通用户门槛较高。

### 1.2 四大核心架构原则（开发红线）
1. **逻辑分页替代物理分页**：每一“页”对应一个独立的 `.md` 文件，画布高度无限延伸，彻底抛弃 A4 物理断页。
2. **样式与内容彻底分离**：禁止在工具栏提供局部字号、字体颜色、文字底纹等富文本微调按钮；视觉观感通过**全局 CSS 主题样式库**统一控制。
3. **工作区与归档包彻底分离**：
   * **编辑态（工作区）**：普通本地目录 + 项目关联文件（`*.mdset`），保证高频 `Ctrl+S` 零延迟落盘、兼容 Git 与外部工具。
   * **传输态（分发包）**：带有双后缀的压缩包（`*.mdset.zip`），支持可选密码加密；导入时执行“恢复到本地目录”或“临时只读预览”。
4. **旁路元数据不污染正文**：审阅批注存放在 `meta/comments.json`，正文 `.md` 始终保持 100% 标准纯文本。

---

## 2. 技术栈与前端选型

### 2.1 行业标杆参考
* **Microsoft Word（桌面版）**：Win32 C++ + 自研 UI（NetUI/DirectUI），新面板逐步迁往 Fluent UI / WinUI + WebView2。
* **Microsoft Word（网页版）**：TypeScript + React + **Fluent UI（Fluent 2 设计系统）** + 定制虚拟化渲染引擎。
* **WPS Office（桌面版）**：C++ + 深度定制 Qt（Qt Widgets + QSS）+ 内嵌 CEF 承载动态面板。

### 2.2 本项目推荐技术栈（C# 宿主 + Web 前端混合架构）
| 层级 | 推荐方案 | 说明 |
| :--- | :--- | :--- |
| **桌面宿主 & 后端** | **C#（Photino.NET 或 WPF + WebView2）** | 负责文件系统监听、自定义协议拦截（`mdset://`）、ZIP 打包与 AES-GCM 加密 |
| **UI 外壳 & 样式** | **React + TypeScript + Fluent UI React v9**（可辅以 Tailwind CSS） | 与现代 Office 同源的设计系统，自带悬浮圆角卡片、阴影层级与浅色/暗黑 Token |
| **Markdown 画布** | **TipTap（基于 ProseMirror）** 或 **Milkdown** | 原生支持单画布所见即所得、自定义块节点及无污染的 `Decoration` 批注高亮 |

---

## 3. 工作区与归档包数据规范

### 3.1 本地工作区目录结构
```text
MyBook/
├── MyBook.mdset              # 项目关联文件：页面树、标题、主题配置、托管规则
├── pages/                    # 纯净的 Markdown 正文，不塞入非标准私有语法
│   ├── intro.md
│   └── arch.md
├── assets/                   # 软件自动托管的图片与附件（内容哈希前缀防重名）
│   └── 8f3a1c_diagram.png
└── meta/                     # 旁路元数据（与正文隔离，不污染 .md）
    ├── comments.json         # 审阅批注与锚点定位
    └── workspace.local.json  # 本地视图状态（光标、缩放、上次打开页），不随导出打包
```

> **死规则**：项目内所有路径（`.mdset` 的 `path`、`.md` 的图片引用 `../assets/xxx.png`）**必须强制使用 `/` 分隔的相对路径**，严禁写入盘符绝对路径。

### 3.2 `*.mdset.zip` 导出与恢复策略
* **导出（Pack）**：
  * 自动排除 `meta/workspace.local.json`、`.git/` 及临时缓存。
  * 支持勾选自动剔除未被任何页面引用的“孤儿图片”。
  * 分类型压缩：图片等媒体文件设为 `NoCompression`（纯整合零耗时），`.md`/`.json` 文本设为 `Fastest`。
  * 可选密码加密（推荐 WinZip AES-256 或零依赖 `PBKDF2 + AES-256-GCM` 套壳）。
* **恢复（Restore）**：
  * 防路径穿越（Zip Slip）校验；默认在用户所选父目录下新建独立子目录解压。
  * 双击 `*.mdset.zip` 支持先静默解压至临时目录进入**只读预览模式**，顶部提供一键“恢复到本地工作目录并编辑”。

---

## 4. 视觉设计规范（Fluent 2 现代 Office 风格）

界面采用**悬浮圆角白底 Ribbon 卡片 + 浅灰工作区底色 + 高对比度纯白文档画布**的轻盈现代风格。

### 4.1 设计令牌（Design Tokens）
| Token 类别 | 浅色模式（Default Light） | 暗黑模式（Dark） | 用途说明 |
| :--- | :--- | :--- | :--- |
| `--bg-app-chrome` | `#F5F5F5` | `#1A1A1A` | 顶部标题栏、Ribbon 外围底色、底部状态栏背景 |
| `--bg-canvas-backdrop` | `#F3F2F1` | `#141414` | 中央编辑区画布外围的留白底色 |
| `--bg-surface-elevated` | `#FFFFFF` | `#242424` | 悬浮 Ribbon 卡片、正文流式画布卡片、侧边栏卡片 |
| `--border-subtle` | `#E1DFDD` | `#333333` | 卡片描边、区域分隔线 |
| `--border-divider` | `#D1D1D1` | `#3D3D3D` | Ribbon 内部功能组之间的竖向分隔线 |
| `--brand-primary` | `#0F6CBD`（悬停 `#115EA3`） | `#479EF5` | 顶部激活 Tab 下划线、主行动按钮（导出/共享）、选中态 |
| `--text-primary` | `#242424` | `#F3F3F3` | 正文、主图标与主要标签 |
| `--text-secondary` | `#616161` | `#ADADAD` | Ribbon 底部小组名称、状态栏统计文字、占位提示 |
| `--shadow-ribbon` | `0 2px 6px rgba(0,0,0,0.06), 0 0 1px rgba(0,0,0,0.08)` | `0 2px 8px rgba(0,0,0,0.4)` | Ribbon 悬浮卡片投影 |
| `--shadow-paper` | `0 1px 4px rgba(0,0,0,0.08), 0 0 1px rgba(0,0,0,0.06)` | `0 1px 6px rgba(0,0,0,0.5)` | 正文流式文档卡片微投影 |

### 4.2 字体与圆角
* **UI 字体**：`"Segoe UI Variable", "Segoe UI", "Microsoft YaHei UI", system-ui, sans-serif`（基准 `12px`，Ribbon 分组标签 `11px`，正文 `15px–16px`，行高 `1.75`）。
* **代码字体**：`"Cascadia Code", "JetBrains Mono", Consolas, monospace`。
* **圆角**：悬浮 Ribbon 卡片 `8px`，按钮/下拉项 `4px`，样式预览卡片 `6px`，正文画布 `6px`（全宽模式 `0px`）。

---

## 5. 整体窗口布局架构（四区结构）

应用占满 `100vw × 100vh`，禁止外层全局滚动条，仅内部面板独立滚动：

```text
+-----------------------------------------------------------------------------------+
| [1] 顶部栏 (Height: 40px)                                                          |
|  [应用图标] 文档集标题 [已保存/未保存点] |  [全局命令与内容搜索框 (Alt+Q)]  | [批注] [模式v] [导出包] |
+-----------------------------------------------------------------------------------+
| [2] Tab 导航栏 (Height: 32px): 文件 | 开始 | 插入 | 布局 | 引用 | 审阅 | 视图       |
|  +-----------------------------------------------------------------------------+  |
|  | [悬浮圆角 Ribbon 工具栏卡片 (Height: 84px，支持右侧折叠为单行精简模式)]        |  |
|  +-----------------------------------------------------------------------------+  |
+-----------------------------------------------------------------------------------+
| [3] 主工作区 (Flex: 1, min-height: 0)                                              |
|  +------------------+  +------------------------------------+  +---------------+  |
|  | 左侧导航栏        |  | 中央流式文档画布区 (独立垂直滚动)    |  | 右侧旁路面板   |  |
|  | (240px~360px可拖) |  |  [可选: 只读预览/文件冲突横幅]      |  | (可折叠 300px) |  |
|  |  - [页面树]       |  |  +------------------------------+ |  |  - 审阅批注流  |  |
|  |  - [当前页大纲]    |  |  |  无限高度流式 Markdown 卡片    | |  |  - 资源检查器  |  |
|  |  - [未归档 .md]   |  |  |  (宽度可切换: 窄/标准/全宽)     | |  |               |  |
|  +------------------+  +------------------------------------+  +---------------+  |
+-----------------------------------------------------------------------------------+
| [4] 底部状态栏 (Height: 26px)                                                      |
|  第 2 页，共 12 页 | 本页 842 字 / 整集 14,200 字 | 磁盘监听正常 | [所见/源码/分栏] [- ○ + 100%] [栏宽] |
+-----------------------------------------------------------------------------------+
```

---

## 6. Ribbon 功能区详细重映射清单

### 6.1 `文件`（Backstage 全屏/抽屉视图）
* 新建文档集、打开本地 `.mdset` 工作区、最近打开列表。
* 导入/恢复归档包（`*.mdset.zip`，支持输入密码与临时只读打开）。
* 导出分发包（`*.mdset.zip`，支持孤儿图片清理与密码加密）。
* 文档集健康维护（孤儿图片清理、查看磁盘绝对路径）。

### 6.2 `开始`（默认激活）
* **剪贴板组**：粘贴（智能粘贴图片自动入库 `assets/`）、复制为纯 Markdown、复制为富文本 HTML。
* **行内语义组**：加粗（`B`）、斜体（`I`）、删除线（`S`）、行内代码（`</>`）、高亮标记（`==`）、行内链接、清除格式。
* **段落与结构组**：标题级别下拉（正文 / H1–H6）、无序列表、有序列表、任务待办（Checkbox）、块引用、增加/减少缩进。
* **全局样式库（替代 Word 样式卡）**：横向排列 3–4 个主题缩略卡（`现代简约`、`学术论文`、`技术文档`、`极客暗黑`），点击即时切换整集渲染 CSS。
* **编辑组**：本页查找/替换、跨页全局查找替换、撤销/重做。

### 6.3 `插入`
* **媒体与资产组**：插入本地图片（自动托管入库）、插入本地附件链接。
* **结构化块组**：表格（悬浮网格行列选择器）、代码块（语言下拉）、分割线、Callout 提示框（Info/Tip/Warning/Danger）。
* **专业图表组**：Mermaid 流程图/时序图、LaTeX 块级/行内公式。
* **页面组**：新建同级页、新建子页、插入跨页链接。

### 6.4 `布局`
* **画布宽度组**：专注窄栏（`720px`）、标准文档（`920px`）、全宽画布（`100%`）。
* **界面外观组**：浅色模式、护眼纸张（Sepia）、暗黑模式。
* **排版预设组**：无衬线现代、衬线阅读、等宽技术；行距档位（`1.5` / `1.75` / `2.0`）。
* **导出排版组**：仅在导出 PDF/打印时生效的分页规则（每个 `.md` 强制另起一页、页眉页脚、自动封面）。

### 6.5 `引用`
* **导航与索引组**：插入当前页目录（`[TOC]`）、插入整集目录汇总页。
* **知识关联组**：跨页锚点引用、脚注、打开反向链接（Backlinks）面板。

### 6.6 `审阅`
* **批注组**：新建旁路批注、上一条/下一条批注、展开/收起右侧批注面板、显示/隐藏已解决批注。
* **校验组**：死链检查、孤儿图片扫描。
* **统计组**：按页字数分布、图片总数与占用体积统计卡。

### 6.7 `视图`
* **编辑模式组**：所见即所得（默认）、纯 Markdown 源码（带行号高亮）、左右分栏对比。
* **界面显隐组**：左侧页面导航栏开关、右侧批注栏开关、沉浸专注模式。
* **缩放组**：`100%` 重置、适应栏宽。

---

## 7. 核心交互与状态流

1. **左侧页面树管理**：
   * 支持多级嵌套与拖拽排序/调级（仅更新 `.mdset` 清单顺序，不重命名磁盘文件）。
   * **双向对账态**：清单有记录但磁盘缺失的节点显示灰色斜体 + 黄色警告图标；磁盘 `pages/` 中多出的未登记 `.md` 自动聚合到底部**“未归档页面”**分组，支持一键拖入正式树。
2. **图片自动托管**：拦截粘贴或拖拽图片，写入 `assets/{hash8}_{name}.png`，正文写入相对路径，渲染层走 `mdset://assets/...` 协议。
3. **旁路批注联动**：选中文字新建批注 -> 正文渲染淡黄高亮，右侧卡片自动聚焦并支持回复/解决；原文变更导致锚点漂移时标记为“孤立批注”，内容不丢失。
4. **顶部上下文横幅**：
   * **只读预览横幅（蓝色）**：打开临时解压的 `*.mdset.zip` 时展示，提供一键“恢复到本地工作目录并编辑”。
   * **外部变动冲突横幅（琥珀色）**：磁盘 `.md` 被外部修改且当前页有未保存内容时弹出，提供“加载磁盘新版 / 保留我的修改 / 查看 Diff”。
5. **导出与解密弹窗**：
   * 导出弹窗展示页面数、有效图片数、孤儿图片数及“启用密码加密”开关。
   * 解密弹窗支持内联红字抖动提示密码错误。

---

## 8. 前后端解耦契约（TypeScript 接口）

前端开发阶段通过 `MockWorkspaceBridge` 独立跑通全部 UI 与交互；后端就绪后仅需替换为 WebView2/Photino 的 IPC 实现。

```typescript
/** 文档集清单模型 (对应根目录 *.mdset) */
export interface ProjectManifest {
  schemaVersion: number;
  projectId: string;
  title: string;
  theme: 'modern' | 'academic' | 'tech' | 'dark';
  layoutWidth: 'narrow' | 'standard' | 'full';
  assetsDir: string;
  pages: PageNode[];
}

/** 页面树节点 */
export interface PageNode {
  id: string;
  title: string;
  path: string; // 强制使用 '/' 分隔的相对路径，例如 "pages/arch.md"
  status?: 'ok' | 'missing';
  children?: PageNode[];
}

/** 旁路批注模型 (对应 meta/comments.json) */
export interface CommentThread {
  id: string;
  pageId: string;
  anchor: {
    quote: string;
    prefix: string;
    suffix: string;
    fromOffset: number;
    toOffset: number;
  };
  resolved: boolean;
  orphaned?: boolean;
  items: Array<{
    id: string;
    author: string;
    content: string;
    createdAt: string;
  }>;
}

/** 导出配置参数 */
export interface ExportArchiveOptions {
  targetZipPath: string;
  excludeOrphanAssets: boolean;
  password?: string;
}

/** 前后端通信桥接契约 */
export interface IWorkspaceBridge {
  openProject(mdsetPath?: string): Promise<{ manifest: ProjectManifest; unfiledPaths: string[]; isReadOnlyPreview: boolean }>;
  saveManifest(manifest: ProjectManifest): Promise<void>;
  readPage(relativePath: string): Promise<string>;
  savePage(relativePath: string, markdown: string): Promise<void>;
  saveAsset(fileName: string, base64OrBytes: Uint8Array): Promise<{ relativePath: string; previewUrl: string }>;
  loadComments(pageId: string): Promise<CommentThread[]>;
  saveComments(pageId: string, threads: CommentThread[]): Promise<void>;
  scanHealth(): Promise<{ brokenLinks: Array<{ pageId: string; target: string }>; orphanAssets: string[] }>;
  exportArchive(options: ExportArchiveOptions): Promise<{ outputPath: string; totalBytes: number }>;
  restoreArchive(zipPath: string, targetParentDir: string, password?: string): Promise<{ mdsetPath: string }>;
  onExternalFileChanged(callback: (relativePath: string) => void): () => void;
}
```

---

## 9. Task 模式分阶段执行里程碑

1. **Milestone 1（视觉定调与外壳骨架）**：搭建 `React + TypeScript + Fluent UI v9` 工程，还原顶部标题栏、搜索框、**悬浮圆角白底 Ribbon 卡片**（含全部业务 Tab 与折叠模式）、可拖拽左侧栏、底部状态栏及浅色/暗黑两套 Design Tokens。
2. **Milestone 2（流式编辑画布与核心交互）**：接入 `TipTap` / `Milkdown` 所见即所得 Markdown 编辑器，打通全局样式库即时换肤、三档画布宽度切换、左侧页面树拖拽排序与“未归档页面”分组、以及右侧旁路批注面板联动（配合 `MockWorkspaceBridge` 预置示例数据）。
3. **Milestone 3（Backstage 与归档业务弹窗）**：补全 `文件` Backstage 视图、导出 `*.mdset.zip` 弹窗（含孤儿图片清理与加密选项）、加密包解密恢复弹窗、只读预览横幅与外部文件冲突横幅。