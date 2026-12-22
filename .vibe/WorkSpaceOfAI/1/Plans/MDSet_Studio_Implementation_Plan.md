# MDSet Studio 最终锁定实施计划（员工 1 · 砚舟）

> **决策锁定日期**：2026-12-21
> **已拍板核心决策**：
> 1. **参考仓定向蒸馏**：准许拉取（采用无 `.git` 归档拉取至 `.vibe/WorkSpaceOfAI/1/scratch/distill/`，蒸馏沉淀至 `.vibe/AI_Skill/`）。
> 2. **目标框架**：`net8.0`（`MDSet.Core` / `MDSet.Core.Tests`）与 `net8.0-windows`（`MDSet.Desktop` WPF + WebView2），使用本机 `.NET SDK 9.0.316` 向下兼容编译并在本机 `.NET 8.0.29 WindowsDesktop` 运行时执行。
> 3. **加密归档封装**：方案 A — 零第三方依赖 `PBKDF2-SHA256 + AES-256-GCM` 外层认证套壳（`MDSE` 魔数头 + version + salt + iterations + nonce + tag + ciphertext；未加密归档保持 100% 标准 ZIP）。
> 4. **排期边界**：方案 A — Phase 1–4 严格闭环 Harness 核心 DoD（核心工作区引擎 + WPF/WebView2 托盘/热键/预热速记小窗 + TipTap/CodeMirror 6 双引擎 + 旁路批注 Decoration + 真实加解密归档 + 一键构建）；导出 PDF、反向链接深度索引、跨页全局替换归入 Phase 5。

## 最终技术栈锁定
* **MDSet.Core**：纯 C# (`net8.0`) 类库（脱离 UI 框架，无 DI 容器、无 Tuple，遵循 `AICodeStyle.skill.md`），`xUnit` 单元测试。
* **MDSet.Desktop**：`WPF (net8.0-windows)` + `Microsoft.Web.WebView2` + `System.Windows.Forms.NotifyIcon`（内置零第三方托盘依赖，或按需接入 `H.NotifyIcon.Wpf`）+ Win32 `RegisterHotKey` + `Mutex / NamedPipeServerStream` 单实例 + 共享 `CoreWebView2Environment` + `mdset://` 自定义安全协议拦截 + `TaskCompletionSource` 异步 JSON-RPC。
* **mdset-web**：`React 18` + `TypeScript` + `Vite` + 1:1 抽离 `mdset_studio_md.html` 的 Fluent 2 Light/Sepia/Dark CSS Tokens + `Zustand` + `lucide-react` + `TipTap (ProseMirror)` + `CodeMirror 6` + 懒加载 `mermaid` / `katex` + `Vitest` + `Biome`。

## 分阶段执行序列
* **Phase 0**：VIBE 初始化 + 定向拉取与蒸馏 `tiptap-markdown-roundtrip-and-sidecar-annotations` 专项 Skill。
* **Phase 1**：`MDSet.Core` 与 `MDSet.Core.Tests`（`dotnet test` 全绿）。
* **Phase 2**：`MDSet.Desktop` WPF 双窗宿主、系统托盘、单实例管道、全局热键预热小窗、自定义协议与 JSON-RPC 桥接。
* **Phase 3**：`mdset-web` 主窗口（`/`），先通 Vitest Markdown Round-Trip 与旁路批注锚点单测，再完成 1:1 视觉迁移、TipTap WYSIWYG、CodeMirror 6 源码/分栏、DecorationSet 批注与页面树/右键菜单。
* **Phase 4**：`/quick-note` 速记小窗前端、双窗静默联动防误报、Backstage 真实加密归档验收、`scripts/check-env.ps1` / `FastVerify.bat` / `BuildRelease.bat` 一键脚本与 `vibe-record finish` 闭环。
