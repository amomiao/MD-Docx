# MDSet Studio Phase 1–4 工程交付回执与人工验收表

> **交付员工**：1 号员工（砚舟）
> **交付日期**：2026-12-21
> **技术栈基线**：`MDSet.Core (net8.0)` + `MDSet.Desktop (WPF net8.0-windows + WebView2)` + `mdset-web (React 18 + TS + Vite + TipTap + CodeMirror 6 + Zustand)`
> **可执行产物**：`dist/MDSetStudio/MDSetStudio.exe`（支持双击根目录 `StartApp.bat` 一键启动）

---

## 一、 自动化验证实测结果

| 验证项 | 执行命令 | 实测结果 |
| :--- | :--- | :--- |
| 后端核心单测 | `dotnet test tests/MDSet.Core.Tests/MDSet.Core.Tests.csproj` | **12/12 通过**（0 失败，0 跳过） |
| 解决方案编译 | `dotnet build MDSetStudio.sln` | **0 警告，0 错误** |
| 前端类型检查 | `npm run typecheck` (`tsc --noEmit`) | **0 错误** |
| 前端往返与批注门禁 | `npm test` (`vitest run`) | **4/4 通过**（152ms） |
| 前端离线构建 | `npm run build` (`vite build`) | **通过**（`wwwroot/index.html` 零外部 CDN 链接；主包 `35.46 kB` gzip） |
| Release 打包发布 | `dotnet publish -c Release -r win-x64` | **通过**（输出 `dist/MDSetStudio/MDSetStudio.exe` 及完整 `wwwroot/`） |

---

## 二、 交付物与资产索引

* **本地蒸馏专项 Skill**：`.vibe/AI_Skill/tiptap-markdown-roundtrip-and-sidecar-annotation-drift-remedy/SKILL.md`（已登记至 `.vibe/AI_Skill/index.md`）
* **核心引擎**：`src/MDSet.Core/`（`WorkspaceModels.cs`、`PathGuardHelper.cs`、`HealthScannerHelper.cs`、`WorkspaceController.cs`、`ArchiveController.cs`、`WorkspaceWatcherAgent.cs`）
* **桌面宿主**：`src/MDSet.Desktop/`（`DesktopAppContext.cs`、`DesktopSettingsAgent.cs`、`SingleInstanceAgent.cs`、`GlobalHotKeyAgent.cs`、`TrayIconAgent.cs`、`WebViewEnvironmentHelper.cs`、`WorkspaceBridgeController.cs`、`MainWindow`、`QuickNoteWindow`）
* **前端工程**：`src/mdset-web/`（1:1 抽离 `prototype.css`、`markdownCodec.ts`、`annotationAnchor.ts`、`WysiwygEditor.tsx`、`SourceCodeEditor.tsx`、`RibbonBar.tsx`、`LeftSidebar.tsx`、`RightSidecarPanel.tsx`、`BackstageAndModals.tsx`、`MainStudioApp.tsx`、`QuickNoteApp.tsx`）
* **工程脚本**：`scripts/check-env.ps1`、`FastVerify.bat`、`BuildRelease.bat`、`StartApp.bat`

---

## 三、 模块交付人工验收表

### 1. 视觉外观与桌面宿主（托盘 / 单实例 / 全局热键）

| 编号 | 验收原子项 | 预期表现 | 人工验收 | 用户批注栏 |
| :--- | :--- | :--- | :--- | :--- |
| 1.1 | 离线启动与 Fluent 2 还原 | 双击 `StartApp.bat` 启动，断网下四区布局、悬浮圆角 Ribbon、Light/Sepia/Dark 与四套文档主题与原型一致 | `[ ]通过 [ ]待改` | |
| 1.2 | 关闭缩入托盘与单实例 | 点击主窗 `×` 隐藏至托盘隐藏图标区；再次运行 exe 仅激活原实例且无重复图标 | `[ ]通过 [ ]待改` | |
| 1.3 | 热键 `<100ms` 唤起速记小窗 | 在其他窗口前台按 `Alt+Shift+N`，无边框圆角速记小窗瞬时置顶弹出且光标自动聚焦输入区，按 `Esc` 隐藏 | `[ ]通过 [ ]待改` | |
| 1.4 | 速记双模式无感同步 | 速记小窗粘贴截图并 `Ctrl+Enter` 落盘，主窗静默同步或出现在未归档列表，不误弹冲突横幅 | `[ ]通过 [ ]待改` | |

### 2. 编辑内核、页面树与旁路批注

| 编号 | 验收原子项 | 预期表现 | 人工验收 | 用户批注栏 |
| :--- | :--- | :--- | :--- | :--- |
| 2.1 | 真 WYSIWYG 与源码/分栏 | 所见即所得直接编辑标题/表格/任务列表/Callout/Mermaid/LaTeX/贴图，切源码与分栏无失真且 `.md` 100% 纯净无 `mdset://` 泄漏 | `[ ]通过 [ ]待改` | |
| 2.2 | 页面树多级拖拽与右键菜单 | 支持拖入子节点、排序、左侧栏收起后左上角悬浮展开按钮、右键重命名/新建子页/资源管理器定位/删除 | `[ ]通过 [ ]待改` | |
| 2.3 | 旁路批注 Decoration 联动 | 划选文字新建批注，正文淡黄高亮与右侧卡片联动；修改正文不漂移，删文安全降级孤立批注，批注仅落盘 `meta/comments.json` | `[ ]通过 [ ]待改` | |
| 2.4 | 外部冲突检测与 Diff | 外部记事本改写当前未保存 `.md` 时弹出琥珀色冲突横幅，可查看 Diff 并选择采纳磁盘新版或保留修改 | `[ ]通过 [ ]待改` | |

### 3. 加密归档与恢复闭环

| 编号 | 验收原子项 | 预期表现 | 人工验收 | 用户批注栏 |
| :--- | :--- | :--- | :--- | :--- |
| 3.1 | 加密导出 `*.mdset.zip` | 勾选剔除孤儿图片与密码加密成功导出，自动排除 `workspace.local.json` | `[ ]通过 [ ]待改` | |
| 3.2 | 错口令拦截与解密恢复 | 导入时输错口令显示红字抖动提示；输对口令恢复至新独立子目录并正常打开 | `[ ]通过 [ ]待改` | |
| 3.3 | 临时只读预览一键解锁 | 点击“临时只读预览”进入蓝色横幅只读态，点击一键恢复后可正常编辑保存；退出应用后临时目录自动清理 | `[ ]通过 [ ]待改` | |
