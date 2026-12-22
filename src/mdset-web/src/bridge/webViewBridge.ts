import type {
  BacklinkEntry,
  CommentThread,
  DataRootInfo,
  DesktopSettings,
  ExportArchiveOptions,
  ExportArchiveResult,
  IWorkspaceBridge,
  PersistedUiPreferences,
  ProjectManifest,
  QuickNoteContextInfo,
  QuickNoteDeliveryResult,
  QuickNoteStashItem,
  SaveAssetResult,
  WorkspaceAssetInfo,
  WorkspaceHealthReport,
  WorkspaceOpenResult,
} from '../types/workspace';

declare global {
  interface Window {
    chrome?: {
      webview?: {
        postMessage(message: unknown): void;
        addEventListener(type: 'message', listener: (ev: { data: any }) => void): void;
        removeEventListener(type: 'message', listener: (ev: { data: any }) => void): void;
      };
    };
  }
}

export class RpcError extends Error {
  readonly code: string;
  constructor(message: string, code = 'INTERNAL_ERROR') {
    super(message);
    this.code = code;
  }
}

/** 生产态 WebView2 异步 JSON-RPC 桥接（基于 Promise/ID 映射，零端口依赖） */
export class WebView2WorkspaceBridge implements IWorkspaceBridge {
  readonly isDesktopHost = true;
  private seq = 1;
  private pending = new Map<string, { resolve: (v: any) => void; reject: (e: Error) => void; timer: number }>();
  private eventListeners = new Map<string, Set<(payload: any) => void>>();

  constructor() {
    window.chrome?.webview?.addEventListener('message', (ev) => {
      const msg = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
      if (!msg || typeof msg !== 'object') return;

      if (msg.event) {
        const set = this.eventListeners.get(msg.event);
        if (set) {
          for (const fn of set) {
            try {
              fn(msg.payload);
            } catch (err) {
              console.error('[MDSet IPC event error]', err);
            }
          }
        }
        return;
      }

      if (msg.id && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        window.clearTimeout(entry.timer);
        if (msg.ok) {
          entry.resolve(msg.result);
        } else {
          entry.reject(new RpcError(msg.error || 'IPC 调用失败', msg.errorCode || 'INTERNAL_ERROR'));
        }
      }
    });
  }

  private call<T = any>(method: string, params: Record<string, unknown> = {}, timeoutMs = 30000): Promise<T> {
    const webview = window.chrome?.webview;
    if (!webview) {
      return Promise.reject(new RpcError('WebView2 通道不可用', 'NO_WEBVIEW'));
    }

    const id = `rpc-${this.seq++}-${Date.now()}`;
    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        if (this.pending.delete(id)) {
          reject(new RpcError(`IPC 调用超时: ${method}`, 'TIMEOUT'));
        }
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      webview.postMessage({ id, method, params });
    });
  }

  openProject(mdsetPath?: string): Promise<WorkspaceOpenResult> {
    return this.call('workspace.openProject', mdsetPath ? { mdsetPath } : {});
  }

  openQuickStart(): Promise<WorkspaceOpenResult> {
    return this.call('workspace.openQuickStart');
  }

  createWorkspace(targetDir: string, title: string): Promise<WorkspaceOpenResult> {
    return this.call('workspace.create', { targetDir, title });
  }

  async saveManifest(manifest: ProjectManifest): Promise<void> {
    await this.call('workspace.saveManifest', { manifest });
  }

  async readPage(relativePath: string): Promise<string> {
    const res = await this.call<{ markdown: string }>('workspace.readPage', { relativePath });
    return res.markdown;
  }

  async savePage(relativePath: string, markdown: string): Promise<void> {
    await this.call('workspace.savePage', { relativePath, markdown });
  }

  async deletePage(relativePath: string): Promise<void> {
    await this.call('workspace.deletePage', { relativePath });
  }

  saveAsset(fileName: string, base64: string): Promise<SaveAssetResult> {
    return this.call('workspace.saveAsset', { fileName, base64 });
  }

  loadComments(pageId?: string): Promise<CommentThread[]> {
    return this.call('workspace.loadComments', pageId ? { pageId } : {});
  }

  async saveComments(pageId: string, threads: CommentThread[]): Promise<void> {
    await this.call('workspace.saveComments', { pageId, threads });
  }

  scanHealth(): Promise<WorkspaceHealthReport> {
    return this.call('workspace.scanHealth');
  }

  async cleanOrphanAssets(): Promise<number> {
    const res = await this.call<{ deletedCount: number }>('workspace.cleanOrphanAssets');
    return res.deletedCount;
  }

  listAssets(): Promise<WorkspaceAssetInfo[]> {
    return this.call('workspace.listAssets');
  }

  findBacklinks(relativePath: string): Promise<BacklinkEntry[]> {
    return this.call('workspace.findBacklinks', { relativePath });
  }

  async revealInExplorer(relativePath?: string): Promise<void> {
    await this.call('workspace.revealInExplorer', relativePath ? { relativePath } : {});
  }

  async openExternalFile(relativePath: string): Promise<void> {
    await this.call('workspace.openExternalFile', { relativePath });
  }

  async setWindowTitle(title: string): Promise<void> {
    await this.call('window.setTitle', { title });
  }

  async openQuickNoteWindow(): Promise<void> {
    await this.call('window.openQuickNote');
  }

  exportArchive(options: ExportArchiveOptions): Promise<ExportArchiveResult> {
    return this.call('archive.export', { options }, 120000);
  }

  async isEncryptedArchive(zipPath: string): Promise<boolean> {
    const res = await this.call<{ isEncrypted: boolean }>('archive.isEncrypted', { zipPath });
    return res.isEncrypted;
  }

  restoreArchive(zipPath: string, targetParentDir: string, password?: string) {
    return this.call<{ mdsetPath: string; workspace: WorkspaceOpenResult }>('archive.restore', {
      zipPath,
      targetParentDir,
      password,
    }, 120000);
  }

  openArchivePreview(zipPath: string, password?: string): Promise<WorkspaceOpenResult> {
    return this.call('archive.openPreview', { zipPath, password }, 120000);
  }

  async pickMdsetFile(): Promise<string | null> {
    const res = await this.call<{ path: string | null }>('dialog.pickMdsetFile', {}, 300000);
    return res.path;
  }

  async pickArchiveFile(): Promise<string | null> {
    const res = await this.call<{ path: string | null }>('dialog.pickArchiveFile', {}, 300000);
    return res.path;
  }

  async pickSaveArchive(defaultName: string): Promise<string | null> {
    const res = await this.call<{ path: string | null }>('dialog.pickSaveArchive', { defaultName }, 300000);
    return res.path;
  }

  async pickSaveFile(defaultName: string, filterLabel: string, extension: string): Promise<string | null> {
    const res = await this.call<{ path: string | null }>('dialog.pickSaveFile', { defaultName, filterLabel, extension }, 300000);
    return res.path;
  }

  writeExportFile(targetPath: string, content: string, isBase64: boolean): Promise<{ outputPath: string; bytes: number }> {
    return this.call('workspace.writeExportFile', { targetPath, content, isBase64 }, 60000);
  }

  exportSingleMarkdown(
    targetPath: string,
    includeToc: boolean,
    pageRelativePath?: string
  ): Promise<{ outputPath: string; bytes: number; pageCount: number }> {
    return this.call('workspace.exportSingleMarkdown', { targetPath, includeToc, pageRelativePath }, 60000);
  }

  async pickFolder(description?: string): Promise<string | null> {
    const res = await this.call<{ path: string | null }>('dialog.pickFolder', { description }, 300000);
    return res.path;
  }

  getDesktopSettings(): Promise<{ settings: DesktopSettings; autoStart: boolean; dataRoot?: DataRootInfo }> {
    return this.call('desktop.getSettings');
  }

  async saveDesktopSettings(patch: { closeToTray?: boolean; trayLeftClickAction?: string; autoStart?: boolean }): Promise<void> {
    await this.call('desktop.saveSettings', patch);
  }

  async removeRecentWorkspace(mdsetPath: string): Promise<string[]> {
    const res = await this.call<{ recentWorkspaces: string[] }>('desktop.removeRecentWorkspace', { mdsetPath });
    return res.recentWorkspaces ?? [];
  }

  setDataRootDir(targetDir: string, migrateExisting: boolean): Promise<DataRootInfo> {
    return this.call('desktop.setDataRootDir', { targetDir, migrateExisting }, 60000);
  }

  resetDataRootDir(migrateExisting: boolean): Promise<DataRootInfo> {
    return this.call('desktop.resetDataRootDir', { migrateExisting }, 60000);
  }

  async openDirectory(path: string): Promise<void> {
    await this.call('desktop.openDirectory', { path });
  }

  async restartApp(): Promise<void> {
    await this.call('desktop.restartApp');
  }

  async getUiPreferences(): Promise<PersistedUiPreferences | null> {
    const res = await this.call<{ preferences?: PersistedUiPreferences | null }>('desktop.getUiPreferences');
    return res.preferences ?? null;
  }

  async saveUiPreferences(preferences: PersistedUiPreferences): Promise<void> {
    await this.call('desktop.saveUiPreferences', { preferences });
  }

  getQuickNoteContext(): Promise<QuickNoteContextInfo> {
    return this.call('quickNote.getContext');
  }

  saveQuickNoteAsset(fileName: string, base64: string, useDefaultVault: boolean): Promise<SaveAssetResult> {
    return this.call('quickNote.saveAsset', { fileName, base64, useDefaultVault });
  }

  deliverQuickNote(markdown: string, strategy: 'appendDaily' | 'newDraft', useDefaultVault: boolean): Promise<QuickNoteDeliveryResult> {
    return this.call('quickNote.deliver', { markdown, strategy, useDefaultVault });
  }

  async openQuickNoteInMain(mdsetPath?: string, relativePath?: string): Promise<void> {
    await this.call('quickNote.openInMain', { mdsetPath, relativePath });
  }

  async hideQuickNote(): Promise<void> {
    await this.call('quickNote.hide');
  }

  async setQuickNoteTopmost(topmost: boolean): Promise<void> {
    await this.call('quickNote.setTopmost', { topmost });
  }

  async startQuickNoteDrag(): Promise<void> {
    await this.call('quickNote.startDrag');
  }

  async toggleQuickNoteMini(mini?: boolean): Promise<boolean> {
    const res = await this.call<{ mini: boolean }>('quickNote.toggleMini', typeof mini === 'boolean' ? { mini } : {});
    return Boolean(res.mini);
  }

  async getQuickNoteStash(): Promise<QuickNoteStashItem[]> {
    const res = await this.call<{ items?: QuickNoteStashItem[] | null }>('quickNote.getStash');
    return Array.isArray(res.items) ? res.items : [];
  }

  async saveQuickNoteStash(items: QuickNoteStashItem[]): Promise<void> {
    await this.call('quickNote.saveStash', { items });
  }

  onHostEvent(eventName: string, handler: (payload: any) => void): () => void {
    let set = this.eventListeners.get(eventName);
    if (!set) {
      set = new Set();
      this.eventListeners.set(eventName, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
    };
  }
}

/** 浏览器独立调试用 MockWorkspaceBridge（无 WebView2 时自动启用） */
export class MockWorkspaceBridge implements IWorkspaceBridge {
  readonly isDesktopHost = false;
  private manifest: ProjectManifest;
  private pages = new Map<string, string>();
  private assets = new Map<string, string>();
  private comments: CommentThread[] = [];
  private listeners = new Map<string, Set<(payload: any) => void>>();
  private isReadOnlyPreview = false;

  constructor() {
    const svgDiagram = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="220" viewBox="0 0 640 220"><rect width="640" height="220" rx="10" fill="#F3F8FD" stroke="#B4D6FA"/><text x="320" y="114" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="18" fill="#0F548C" font-weight="600">MDSet Studio · 纯净本地 Markdown 文件集架构</text></svg>`
    )}`;
    this.assets.set('assets/8f3a1c2d_arch.svg', svgDiagram);
    this.assets.set('assets/dead9901_orphan.png', svgDiagram);

    this.manifest = {
      schemaVersion: 1,
      projectId: 'mock-mdset-01',
      title: 'MDSet Studio 架构手册',
      theme: 'modern',
      layoutWidth: 'standard',
      assetsDir: 'assets',
      pages: [
        {
          id: 'p-intro',
          title: '产品理念与设计红线',
          path: 'pages/intro.md',
          status: 'ok',
          children: [
            { id: 'p-arch', title: '存储规范与加密归档', path: 'pages/arch.md', status: 'ok' },
          ],
        },
        { id: 'p-syntax', title: '语法与图表能力演示', path: 'pages/syntax.md', status: 'ok' },
        { id: 'p-missing', title: '丢失文件演示节点', path: 'pages/missing_demo.md', status: 'missing' },
      ],
    };

    this.pages.set(
      'pages/intro.md',
      `# MDSet Studio 产品理念

欢迎使用 **MDSet Studio** —— 基于现代 Microsoft Word (Fluent 2) 交互结构、以纯净 Markdown 文件集为核心的桌面文档编辑器。

> [!INFO]
> 每一“页”对应一个独立纯净的 \`.md\` 文件，画布高度无限延伸，彻底告别竖 A4 物理断页。

## 四大架构原则

- [x] **逻辑分页替代物理分页**：专注写作心流，不受物理纸张割裂
- [x] **样式与内容彻底分离**：全集视觉由全局 CSS 主题统一控制
- [x] **工作区与归档包分离**：编辑态零延迟落盘，传输态一键打包加密
- [x] **旁路元数据不污染正文**：审阅批注隔离存储于 \`meta/comments.json\`

![系统架构图](../assets/8f3a1c2d_arch.svg)

支持 ==高亮标记==、行内代码 \`mdset://assets/...\` 以及所见即所得与源码的双向无损编辑。
`
    );

    this.pages.set(
      'pages/arch.md',
      `# 存储规范与加密归档

| 层次 | 落盘路径 | 说明 |
| --- | --- | --- |
| 项目清单 | \`*.mdset\` | 页面树顺序、标题与主题配置 |
| 正文页面 | \`pages/*.md\` | 100% 纯净标准 Markdown |
| 托管图片 | \`assets/{hash8}_{name}\` | 内容哈希防重名 |
| 旁路批注 | \`meta/comments.json\` | 上下文三元组锚点 |

> [!WARNING]
> 严禁在清单或正文中写入盘符绝对路径，所有路径强制使用 \`/\` 相对路径。
`
    );

    this.pages.set(
      'pages/syntax.md',
      `# 语法与图表能力演示

\`\`\`mermaid
flowchart LR
  A[WPF 宿主] --> B[WebView2 共享环境]
  B --> C[TipTap 所见即所得]
  B --> D[CodeMirror 6 源码]
\`\`\`

块级公式示例：

\`\`\`math
E = mc^2 + \\sum_{i=1}^{n} x_i^2
\`\`\`
`
    );

    this.pages.set('pages/unfiled_draft.md', `# 未归档草稿笔记\n\n这是在磁盘 \`pages/\` 目录下发现、尚未拖入正式页面树的 Markdown 文件。\n`);

    this.comments = [
      {
        id: 'c-demo-1',
        pageId: 'p-intro',
        anchor: {
          quote: '旁路元数据不污染正文',
          prefix: '- [x] **',
          suffix: '**：审阅批注隔离存储于',
          fromOffset: 160,
          toOffset: 170,
        },
        resolved: false,
        items: [
          {
            id: 'ci-1',
            author: '架构审阅',
            content: '基于 ProseMirror DecorationSet 渲染，正文 .md 零污染。',
            createdAt: '2026-12-21 10:00',
          },
        ],
      },
    ];
  }

  private getUnfiled(): string[] {
    const reg = new Set<string>();
    const walk = (nodes: ProjectManifest['pages']) => {
      for (const n of nodes) {
        reg.add(n.path);
        if (n.children) walk(n.children);
      }
    };
    walk(this.manifest.pages);
    return [...this.pages.keys()].filter((k) => !reg.has(k)).sort();
  }

  async openProject(): Promise<WorkspaceOpenResult> {
    return {
      rootDir: 'D:/Workspaces/MDSet_Demo',
      mdsetPath: 'D:/Workspaces/MDSet_Demo/MDSet_Demo.mdset',
      manifest: structuredClone(this.manifest),
      unfiledPaths: this.getUnfiled(),
      isReadOnlyPreview: this.isReadOnlyPreview,
      previewSourceArchive: this.isReadOnlyPreview ? 'MyBook_Release.mdset.zip' : null,
    };
  }

  async openQuickStart(): Promise<WorkspaceOpenResult> {
    return this.openProject();
  }

  async createWorkspace(_targetDir: string, title: string): Promise<WorkspaceOpenResult> {
    this.manifest.title = title;
    this.isReadOnlyPreview = false;
    return this.openProject();
  }

  async saveManifest(manifest: ProjectManifest): Promise<void> {
    this.manifest = structuredClone(manifest);
  }

  async readPage(relativePath: string): Promise<string> {
    return this.pages.get(relativePath) ?? '';
  }

  async savePage(relativePath: string, markdown: string): Promise<void> {
    this.pages.set(relativePath, markdown);
  }

  async deletePage(relativePath: string): Promise<void> {
    this.pages.delete(relativePath);
  }

  async saveAsset(fileName: string, base64: string): Promise<SaveAssetResult> {
    const hash = Math.abs(fileName.length * 2654435761).toString(16).slice(0, 8);
    const rel = `assets/${hash}_${fileName.replace(/\s+/g, '_')}`;
    const dataUrl = `data:image/png;base64,${base64}`;
    this.assets.set(rel, dataUrl);
    return { relativePath: rel, previewUrl: dataUrl, bytes: base64.length };
  }

  resolveMockAsset(relOrMdset: string): string | undefined {
    const rel = relOrMdset.replace(/^mdset:\/\//, '').replace(/^\.\.\//, '');
    return this.assets.get(rel);
  }

  async loadComments(pageId?: string): Promise<CommentThread[]> {
    return structuredClone(pageId ? this.comments.filter((c) => c.pageId === pageId) : this.comments);
  }

  async saveComments(pageId: string, threads: CommentThread[]): Promise<void> {
    this.comments = [...this.comments.filter((c) => c.pageId !== pageId), ...structuredClone(threads)];
  }

  async scanHealth(): Promise<WorkspaceHealthReport> {
    const allContent = [...this.pages.values()].join('\n');
    const orphans = [...this.assets.keys()].filter((k) => !allContent.includes(k));
    return {
      brokenLinks: [],
      orphanAssets: orphans,
      totalPages: this.pages.size,
      missingPages: 1,
      totalAssets: this.assets.size,
      totalAssetBytes: 184320,
    };
  }

  async cleanOrphanAssets(): Promise<number> {
    const h = await this.scanHealth();
    for (const o of h.orphanAssets) this.assets.delete(o);
    return h.orphanAssets.length;
  }

  async listAssets(): Promise<WorkspaceAssetInfo[]> {
    const h = await this.scanHealth();
    const orphans = new Set(h.orphanAssets);
    return [...this.assets.entries()].map(([rel, url]) => ({
      relativePath: rel,
      fileName: rel.split('/').pop() || rel,
      previewUrl: url,
      bytes: url.length,
      isOrphan: orphans.has(rel),
    }));
  }

  async findBacklinks(relativePath: string): Promise<BacklinkEntry[]> {
    const fileName = relativePath.split('/').pop() || relativePath;
    const out: BacklinkEntry[] = [];
    for (const [p, content] of this.pages.entries()) {
      if (p === relativePath) continue;
      if (content.includes(fileName)) {
        out.push({
          sourcePageId: '',
          sourcePageTitle: p.split('/').pop()?.replace(/\.md$/, '') || p,
          sourceRelativePath: p,
          snippet: content.slice(0, 80).replace(/\n/g, ' '),
        });
      }
    }
    return out;
  }

  async revealInExplorer(): Promise<void> {}
  async openExternalFile(): Promise<void> {}
  async setWindowTitle(): Promise<void> {}
  async openQuickNoteWindow(): Promise<void> {}

  async exportArchive(options: ExportArchiveOptions): Promise<ExportArchiveResult> {
    return {
      outputPath: options.targetZipPath || 'MDSet_Demo.mdset.zip',
      totalBytes: 42810,
      entryCount: this.pages.size + this.assets.size,
      excludedOrphanCount: options.excludeOrphanAssets ? 1 : 0,
      isEncrypted: Boolean(options.password),
    };
  }

  async isEncryptedArchive(): Promise<boolean> {
    return true;
  }

  async restoreArchive(_zipPath: string, _targetParentDir: string, password?: string) {
    if (password && password !== 'mdset2026') {
      throw new RpcError('口令错误，AES-256-GCM 认证失败，请重试。', 'AUTH_FAILED');
    }
    this.isReadOnlyPreview = false;
    const workspace = await this.openProject();
    return { mdsetPath: workspace.mdsetPath, workspace };
  }

  async openArchivePreview(_zipPath: string, password?: string): Promise<WorkspaceOpenResult> {
    if (password && password !== 'mdset2026') {
      throw new RpcError('口令错误，AES-256-GCM 认证失败，请重试。', 'AUTH_FAILED');
    }
    this.isReadOnlyPreview = true;
    return this.openProject();
  }

  async pickMdsetFile() { return 'D:/Workspaces/MDSet_Demo/MDSet_Demo.mdset'; }
  async pickArchiveFile() { return 'D:/Downloads/MyBook_Release.mdset.zip'; }
  async pickSaveArchive(defaultName: string) { return `D:/Exports/${defaultName}`; }
  async pickSaveFile(defaultName: string) { return `D:/Exports/${defaultName}`; }
  async writeExportFile(targetPath: string, content: string, isBase64: boolean) {
    const bytes = isBase64 ? Math.floor((content.length * 3) / 4) : new Blob([content]).size;
    return { outputPath: targetPath, bytes };
  }
  async exportSingleMarkdown(targetPath: string, _includeToc: boolean, pageRelativePath?: string) {
    const count = pageRelativePath ? 1 : this.pages.size;
    return { outputPath: targetPath, bytes: 4096 * count, pageCount: count };
  }
  async pickFolder() { return 'D:/Workspaces/Restored_MDSet'; }

  async getDesktopSettings() {
    return {
      settings: {
        closeToTray: true,
        trayLeftClickAction: 'main' as const,
        quickNoteHotKeyLabel: 'Alt+Shift+N',
        quickNoteTopmost: true,
        recentWorkspaces: ['D:/Workspaces/MDSet_Demo/MDSet_Demo.mdset'],
      },
      autoStart: false,
      dataRoot: {
        dataRootDir: 'C:/Users/Demo/Documents/MDSetStudio',
        defaultDataRootDir: 'C:/Users/Demo/Documents/MDSetStudio',
        configDir: 'C:/Users/Demo/Documents/MDSetStudio/config',
        cacheDir: 'C:/Users/Demo/Documents/MDSetStudio/cache',
        workspacesDir: 'C:/Users/Demo/Documents/MDSetStudio/workspaces',
        defaultQuickVaultDir: 'C:/Users/Demo/Documents/MDSetStudio/workspaces/QuickVault',
        appBinaryDir: 'F:/App/MDSetStudio',
        isCustomLocation: false,
        restartRequiredForCache: false,
      },
    };
  }

  async saveDesktopSettings(): Promise<void> {}
  async removeRecentWorkspace(): Promise<string[]> { return []; }
  async setDataRootDir(targetDir: string): Promise<DataRootInfo> {
    return {
      dataRootDir: targetDir,
      defaultDataRootDir: 'C:/Users/Demo/Documents/MDSetStudio',
      configDir: `${targetDir}/config`,
      cacheDir: `${targetDir}/cache`,
      workspacesDir: `${targetDir}/workspaces`,
      defaultQuickVaultDir: `${targetDir}/workspaces/QuickVault`,
      appBinaryDir: 'F:/App/MDSetStudio',
      isCustomLocation: true,
      restartRequiredForCache: true,
    };
  }
  async resetDataRootDir(): Promise<DataRootInfo> {
    return this.setDataRootDir('C:/Users/Demo/Documents/MDSetStudio');
  }
  async openDirectory(): Promise<void> {}
  async restartApp(): Promise<void> {}
  async getUiPreferences() { return null; }
  async saveUiPreferences(): Promise<void> {}

  async getQuickNoteContext(): Promise<QuickNoteContextInfo> {
    return {
      hasActiveWorkspace: true,
      workspaceTitle: this.manifest.title,
      workspaceRoot: 'D:/Workspaces/MDSet_Demo',
      topmost: true,
      hotKeyLabel: 'Alt+Shift+N',
    };
  }

  async saveQuickNoteAsset(fileName: string, base64: string): Promise<SaveAssetResult> {
    return this.saveAsset(fileName, base64);
  }

  async deliverQuickNote(markdown: string, strategy: 'appendDaily' | 'newDraft', useDefaultVault: boolean): Promise<QuickNoteDeliveryResult> {
    const today = new Date().toISOString().slice(0, 10);
    const rel = strategy === 'appendDaily' ? `pages/quick-notes/${today}.md` : `pages/note_${Date.now()}.md`;
    const prev = this.pages.get(rel) ?? '';
    this.pages.set(rel, prev ? `${prev}\n\n---\n\n${markdown}` : markdown);
    return {
      workspaceRoot: 'D:/Workspaces/MDSet_Demo',
      mdsetPath: 'D:/Workspaces/MDSet_Demo/MDSet_Demo.mdset',
      relativePath: rel,
      createdNewFile: !prev,
      addedToDefaultVault: useDefaultVault,
    };
  }

  async openQuickNoteInMain(): Promise<void> {}
  async hideQuickNote(): Promise<void> {}
  async setQuickNoteTopmost(): Promise<void> {}
  async startQuickNoteDrag(): Promise<void> {}
  async toggleQuickNoteMini(mini?: boolean): Promise<boolean> { return Boolean(mini); }
  async getQuickNoteStash(): Promise<QuickNoteStashItem[]> { return []; }
  async saveQuickNoteStash(): Promise<void> {}

  onHostEvent(eventName: string, handler: (payload: any) => void): () => void {
    let set = this.listeners.get(eventName);
    if (!set) {
      set = new Set();
      this.listeners.set(eventName, set);
    }
    set.add(handler);
    return () => set?.delete(handler);
  }

  emitMockExternalChange(relativePath: string) {
    const set = this.listeners.get('externalFileChanged');
    if (set) {
      for (const fn of set) fn({ relativePath });
    }
  }
}

let singletonBridge: IWorkspaceBridge | null = null;

export function getWorkspaceBridge(): IWorkspaceBridge {
  if (!singletonBridge) {
    singletonBridge = window.chrome?.webview ? new WebView2WorkspaceBridge() : new MockWorkspaceBridge();
  }
  return singletonBridge;
}
