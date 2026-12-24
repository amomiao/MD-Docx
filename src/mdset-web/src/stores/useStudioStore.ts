import { create } from 'zustand';
import { MockWorkspaceBridge, getWorkspaceBridge } from '../bridge/webViewBridge';
import type {
  AppearanceMode,
  BacklinkEntry,
  CommentAnchor,
  CommentThread,
  DataRootInfo,
  DesktopSettings,
  DocTheme,
  EditorViewMode,
  ExportArchiveOptions,
  FontPreset,
  LayoutWidth,
  PageNode,
  PersistedUiPreferences,
  ProjectManifest,
  RibbonMode,
  UiScaleConfig,
  WorkspaceAssetInfo,
  WorkspaceHealthReport,
  WorkspaceOpenResult,
} from '../types/workspace';

export const DEFAULT_UI_SCALE: UiScaleConfig = {
  uiScale: 100,
  iconSize: 16,
  ribbonScale: 100,
  sidebarFontSize: 12.5,
  editorFontSize: 15.5,
};

const UI_SCALE_STORAGE_KEY = 'mdset_ui_scale_v1';

function loadSavedUiScale(): UiScaleConfig {
  try {
    const raw = window.localStorage.getItem(UI_SCALE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_UI_SCALE };
    const parsed = JSON.parse(raw);
    return {
      uiScale: Number(parsed.uiScale) || DEFAULT_UI_SCALE.uiScale,
      iconSize: Number(parsed.iconSize) || DEFAULT_UI_SCALE.iconSize,
      ribbonScale: Number(parsed.ribbonScale) || DEFAULT_UI_SCALE.ribbonScale,
      sidebarFontSize: Number(parsed.sidebarFontSize) || DEFAULT_UI_SCALE.sidebarFontSize,
      editorFontSize: Number(parsed.editorFontSize) || DEFAULT_UI_SCALE.editorFontSize,
    };
  } catch {
    return { ...DEFAULT_UI_SCALE };
  }
}

export function applyUiScaleToDom(cfg: UiScaleConfig) {
  const root = document.documentElement;
  root.style.setProperty('--ui-scale', String(cfg.uiScale / 100));
  root.style.setProperty('--icon-size', `${cfg.iconSize}px`);
  root.style.setProperty('--ribbon-scale', String(cfg.ribbonScale / 100));
  root.style.setProperty('--sidebar-font-size', `${cfg.sidebarFontSize}px`);
  root.style.setProperty('--editor-font-size', `${cfg.editorFontSize}px`);
}

export type RibbonTabId = 'file' | 'home' | 'insert' | 'layout' | 'reference' | 'review' | 'view';

export function findPageById(nodes: PageNode[], id: string): PageNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    if (node.children) {
      const hit = findPageById(node.children, id);
      if (hit) return hit;
    }
  }
  return null;
}

export function findPageByPath(nodes: PageNode[], relPath: string): PageNode | null {
  for (const node of nodes) {
    if (node.path.toLowerCase() === relPath.toLowerCase()) return node;
    if (node.children) {
      const hit = findPageByPath(node.children, relPath);
      if (hit) return hit;
    }
  }
  return null;
}

export function flattenPages(nodes: PageNode[]): PageNode[] {
  const out: PageNode[] = [];
  const walk = (list: PageNode[]) => {
    for (const n of list) {
      out.push(n);
      if (n.children) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

function removePageById(nodes: PageNode[], id: string): { removed: PageNode | null; next: PageNode[] } {
  let removed: PageNode | null = null;
  const next: PageNode[] = [];
  for (const node of nodes) {
    if (node.id === id) {
      removed = node;
      continue;
    }
    if (node.children) {
      const sub = removePageById(node.children, id);
      if (sub.removed) removed = sub.removed;
      next.push({ ...node, children: sub.next.length > 0 ? sub.next : undefined });
    } else {
      next.push(node);
    }
  }
  return { removed, next };
}

function isDescendant(root: PageNode, targetId: string): boolean {
  if (!root.children) return false;
  for (const child of root.children) {
    if (child.id === targetId || isDescendant(child, targetId)) return true;
  }
  return false;
}

function insertNodeRelative(
  nodes: PageNode[],
  targetId: string,
  nodeToInsert: PageNode,
  mode: 'before' | 'into'
): PageNode[] {
  const out: PageNode[] = [];
  for (const n of nodes) {
    if (n.id === targetId) {
      if (mode === 'before') {
        out.push(nodeToInsert);
        out.push(n);
      } else {
        out.push({ ...n, children: [...(n.children ?? []), nodeToInsert] });
      }
      continue;
    }
    if (n.children) {
      out.push({ ...n, children: insertNodeRelative(n.children, targetId, nodeToInsert, mode) });
    } else {
      out.push(n);
    }
  }
  return out;
}

function updateNodeTitle(nodes: PageNode[], id: string, title: string): PageNode[] {
  return nodes.map((n) => ({
    ...n,
    title: n.id === id ? title : n.title,
    children: n.children ? updateNodeTitle(n.children, id, title) : undefined,
  }));
}

export function countMarkdownWords(md: string): number {
  const cleaned = md.replace(/```[\s\S]*?```/g, ' ').replace(/[#>*`~\-\[\]()!|]/g, ' ');
  const cjk = (cleaned.match(/[\u4e00-\u9fa5]/g) || []).length;
  const latin = (cleaned.replace(/[\u4e00-\u9fa5]/g, ' ').match(/[A-Za-z0-9_]+/g) || []).length;
  return cjk + latin;
}

/** 轻量无损格式化 Markdown（清理行尾多余空白、规范标题空行与末尾单换行） */
export function tidyMarkdownText(md: string): string {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.trim().startsWith('```')) {
      inFence = !inFence;
      out.push(raw.trimEnd());
      continue;
    }
    if (inFence) {
      out.push(raw);
      continue;
    }
    const trimmedRight = raw.replace(/[ \t]+$/, '');
    if (/^#{1,6}\s+/.test(trimmedRight) && out.length > 0 && out[out.length - 1] !== '') {
      out.push('');
    }
    out.push(trimmedRight);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

interface StudioState {
  // Workspace
  rootDir: string;
  mdsetPath: string;
  manifest: ProjectManifest | null;
  unfiledPaths: string[];
  isReadOnlyPreview: boolean;
  previewSourceArchive: string | null;
  healthReport: WorkspaceHealthReport | null;
  assetsList: WorkspaceAssetInfo[];
  backlinks: BacklinkEntry[];
  desktopSettings: DesktopSettings | null;
  dataRootInfo: DataRootInfo | null;
  autoStart: boolean;
  uiScaleConfig: UiScaleConfig;

  // Active Document
  activePageId: string | null;
  activePagePath: string | null;
  diskMarkdown: string;
  currentMarkdown: string;
  lastEditOrigin: 'disk' | 'wysiwyg' | 'source';
  editorReloadToken: number;
  isDirty: boolean;
  isWysiwygDirty: boolean;
  externalConflict: { relativePath: string; diskMarkdown: string } | null;

  // Sidecar Comments
  comments: CommentThread[];
  activeThreadId: string | null;
  pendingCommentAnchor: CommentAnchor | null;
  orphanedThreadIds: string[];
  showResolvedComments: boolean;

  // Shell UI
  activeTab: RibbonTabId;
  ribbonMode: RibbonMode;
  autoSaveEnabled: boolean;
  altTipsVisible: boolean;
  splitSyncScroll: boolean;
  paragraphIndent: boolean;
  leftSidebarVisible: boolean;
  leftSidebarTab: 'tree' | 'outline';
  leftSidebarWidth: number;
  rightPanelVisible: boolean;
  rightPanelTab: 'comments' | 'assets' | 'backlinks';
  viewMode: EditorViewMode;
  appearance: AppearanceMode;
  fontPreset: FontPreset;
  lineHeight: number;
  zoomPercent: number;
  focusMode: boolean;
  findBarOpen: boolean;

  // Overlays & Modals
  backstageOpen: boolean;
  backstageView: 'home' | 'transfer' | 'export' | 'restore' | 'health' | 'display' | 'settings';
  exportModalOpen: boolean;
  restoreModalOpen: boolean;
  diffModalOpen: boolean;
  statsModalOpen: boolean;
  toastMessage: string | null;

  // Actions
  showToast: (msg: string) => void;
  initWorkspace: (mdsetPath?: string) => Promise<void>;
  applyOpenedWorkspace: (opened: WorkspaceOpenResult) => Promise<void>;
  selectPageById: (pageId: string) => Promise<void>;
  selectUnfiledPath: (relPath: string) => Promise<void>;
  updateMarkdownFromWysiwyg: (md: string) => void;
  updateMarkdownFromSource: (md: string) => void;
  saveCurrentPage: (silent?: boolean) => Promise<void>;
  formatCurrentMarkdown: () => void;
  createNewPage: (parentId?: string | null, customTitle?: string) => Promise<void>;
  renamePage: (pageId: string, newTitle: string) => Promise<void>;
  deletePage: (pageId: string, deleteFileOnDisk?: boolean) => Promise<void>;
  movePageNode: (sourceId: string, targetId: string, mode: 'before' | 'into') => Promise<void>;
  adoptUnfiledPage: (relPath: string) => Promise<void>;
  setDocTheme: (theme: DocTheme) => Promise<void>;
  setLayoutWidth: (width: LayoutWidth) => Promise<void>;
  setAppearance: (appearance: AppearanceMode) => void;
  cycleAppearance: () => void;
  setFontPreset: (preset: FontPreset) => void;
  setLineHeight: (lh: number) => void;
  setViewMode: (mode: EditorViewMode) => void;
  setZoomPercent: (pct: number) => void;
  setActiveTab: (tab: RibbonTabId) => void;
  setRibbonMode: (mode: RibbonMode) => void;
  toggleRibbonMode: () => void;
  updateUiScale: (patch: Partial<UiScaleConfig>) => void;
  resetUiScale: () => void;
  changeDataRootDir: (targetDir: string, migrateExisting: boolean) => Promise<void>;
  resetDataRootDir: (migrateExisting: boolean) => Promise<void>;
  removeRecentWorkspace: (mdsetPath: string) => Promise<void>;
  toggleAutoSave: () => void;
  setAltTipsVisible: (on: boolean) => void;
  toggleAltTips: () => void;
  toggleSplitSyncScroll: () => void;
  toggleParagraphIndent: () => void;
  toggleLeftSidebar: (tab?: 'tree' | 'outline') => void;
  setLeftSidebarTab: (tab: 'tree' | 'outline') => void;
  setLeftSidebarWidth: (w: number) => void;
  toggleRightPanel: (tab?: 'comments' | 'assets' | 'backlinks') => void;
  setRightPanelTab: (tab: 'comments' | 'assets' | 'backlinks') => void;
  setFocusMode: (on: boolean) => void;
  setFindBarOpen: (open: boolean) => void;
  openBackstage: (view?: 'home' | 'transfer' | 'export' | 'restore' | 'health' | 'display' | 'settings') => void;
  closeBackstage: () => void;
  setExportModalOpen: (open: boolean) => void;
  setRestoreModalOpen: (open: boolean) => void;
  setDiffModalOpen: (open: boolean) => void;
  setStatsModalOpen: (open: boolean) => void;

  // Comments
  setActiveThreadId: (id: string | null) => void;
  setPendingCommentAnchor: (anchor: CommentAnchor | null) => void;
  setOrphanedThreadIds: (ids: string[]) => void;
  toggleShowResolved: () => void;
  addCommentThread: (anchor: CommentAnchor, content: string, author?: string) => Promise<void>;
  replyCommentThread: (threadId: string, content: string, author?: string) => Promise<void>;
  toggleResolveThread: (threadId: string) => Promise<void>;
  deleteCommentThread: (threadId: string) => Promise<void>;

  // Health, Assets, Backlinks & Conflicts
  refreshHealth: () => Promise<WorkspaceHealthReport | null>;
  refreshAssets: () => Promise<void>;
  refreshBacklinks: () => Promise<void>;
  cleanOrphanAssets: () => Promise<number>;
  resolveExternalConflictUseDisk: () => void;
  resolveExternalConflictKeepMine: () => Promise<void>;
  handleExternalFileChanged: (relativePath: string) => Promise<void>;
  handleWorkspaceSynced: (payload: { relativePath: string; unfiledPaths: string[] }) => Promise<void>;
  exportArchive: (opts: ExportArchiveOptions) => Promise<void>;
  resolveAssetPreviewUrl: (mdSrc: string) => string;
}

let toastTimer: number | null = null;
let autoSaveTimer: number | null = null;
let uiPrefTimer: number | null = null;

function schedulePersistUiPreferences(getState: () => StudioState) {
  if (uiPrefTimer) window.clearTimeout(uiPrefTimer);
  uiPrefTimer = window.setTimeout(() => {
    const s = getState();
    const payload: PersistedUiPreferences = {
      uiScaleConfig: s.uiScaleConfig,
      appearance: s.appearance,
      ribbonMode: s.ribbonMode,
      autoSaveEnabled: s.autoSaveEnabled,
      fontPreset: s.fontPreset,
      lineHeight: s.lineHeight,
    };
    void getWorkspaceBridge().saveUiPreferences(payload).catch(() => {});
  }, 350);
}

function scheduleAutoSave(getState: () => StudioState) {
  if (autoSaveTimer) window.clearTimeout(autoSaveTimer);
  const s = getState();
  if (!s.autoSaveEnabled || s.isReadOnlyPreview) return;
  autoSaveTimer = window.setTimeout(() => {
    const latest = getState();
    if (latest.autoSaveEnabled && latest.isDirty && !latest.isReadOnlyPreview && !latest.externalConflict) {
      void latest.saveCurrentPage(true);
    }
  }, 1200);
}

export const useStudioStore = create<StudioState>((set, get) => ({
  rootDir: '',
  mdsetPath: '',
  manifest: null,
  unfiledPaths: [],
  isReadOnlyPreview: false,
  previewSourceArchive: null,
  healthReport: null,
  assetsList: [],
  backlinks: [],
  desktopSettings: null,
  dataRootInfo: null,
  autoStart: false,
  uiScaleConfig: loadSavedUiScale(),

  activePageId: null,
  activePagePath: null,
  diskMarkdown: '',
  currentMarkdown: '',
  lastEditOrigin: 'disk',
  editorReloadToken: 0,
  isDirty: false,
  isWysiwygDirty: false,
  externalConflict: null,

  comments: [],
  activeThreadId: null,
  pendingCommentAnchor: null,
  orphanedThreadIds: [],
  showResolvedComments: false,

  activeTab: 'home',
  ribbonMode: 'classic',
  autoSaveEnabled: true,
  altTipsVisible: false,
  splitSyncScroll: true,
  paragraphIndent: false,
  leftSidebarVisible: true,
  leftSidebarTab: 'tree',
  leftSidebarWidth: 252,
  rightPanelVisible: false,
  rightPanelTab: 'comments',
  viewMode: 'wysiwyg',
  appearance: 'light',
  fontPreset: 'sans',
  lineHeight: 1.75,
  zoomPercent: 100,
  focusMode: false,
  findBarOpen: false,

  backstageOpen: false,
  backstageView: 'home',
  exportModalOpen: false,
  restoreModalOpen: false,
  diffModalOpen: false,
  statsModalOpen: false,
  toastMessage: null,

  showToast: (msg) => {
    set({ toastMessage: msg });
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => set({ toastMessage: null }), 2600);
  },

  initWorkspace: async (mdsetPath) => {
    applyUiScaleToDom(get().uiScaleConfig);
    const bridge = getWorkspaceBridge();
    const opened = await bridge.openProject(mdsetPath);
    await get().applyOpenedWorkspace(opened);
    try {
      const [ds, savedPrefs] = await Promise.all([
        bridge.getDesktopSettings(),
        bridge.getUiPreferences(),
      ]);
      set({
        desktopSettings: ds.settings,
        autoStart: ds.autoStart,
        dataRootInfo: ds.dataRoot ?? null,
      });
      if (savedPrefs) {
        if (savedPrefs.uiScaleConfig) {
          const mergedScale = { ...DEFAULT_UI_SCALE, ...savedPrefs.uiScaleConfig };
          applyUiScaleToDom(mergedScale);
          set({ uiScaleConfig: mergedScale });
        }
        if (savedPrefs.appearance) {
          document.documentElement.setAttribute('data-appearance', savedPrefs.appearance);
          set({ appearance: savedPrefs.appearance });
        }
        if (savedPrefs.ribbonMode) set({ ribbonMode: savedPrefs.ribbonMode });
        if (typeof savedPrefs.autoSaveEnabled === 'boolean') set({ autoSaveEnabled: savedPrefs.autoSaveEnabled });
        if (savedPrefs.fontPreset) {
          document.documentElement.setAttribute('data-font-preset', savedPrefs.fontPreset);
          set({ fontPreset: savedPrefs.fontPreset });
        }
        if (typeof savedPrefs.lineHeight === 'number') {
          document.documentElement.style.setProperty('--doc-line-height', String(savedPrefs.lineHeight));
          set({ lineHeight: savedPrefs.lineHeight });
        }
      }
    } catch {
      // ignore in browser mock
    }
  },

  applyOpenedWorkspace: async (opened) => {
    const bridge = getWorkspaceBridge();
    set({
      rootDir: opened.rootDir,
      mdsetPath: opened.mdsetPath,
      manifest: opened.manifest,
      unfiledPaths: opened.unfiledPaths,
      isReadOnlyPreview: opened.isReadOnlyPreview,
      previewSourceArchive: opened.previewSourceArchive ?? null,
      externalConflict: null,
      isDirty: false,
      isWysiwygDirty: false,
    });

    document.documentElement.setAttribute('data-doc-theme', opened.manifest.theme || 'modern');

    const flat = flattenPages(opened.manifest.pages);
    const firstValid = flat.find((p) => p.status !== 'missing') ?? flat[0];
    if (firstValid) {
      await get().selectPageById(firstValid.id);
    } else if (opened.unfiledPaths.length > 0) {
      await get().selectUnfiledPath(opened.unfiledPaths[0]);
    } else {
      set({
        activePageId: null,
        activePagePath: null,
        diskMarkdown: '',
        currentMarkdown: '',
        comments: [],
        backlinks: [],
        editorReloadToken: get().editorReloadToken + 1,
      });
    }

    try {
      const [health, assets] = await Promise.all([bridge.scanHealth(), bridge.listAssets()]);
      set({ healthReport: health, assetsList: assets });
    } catch {
      // ignore
    }
  },

  selectPageById: async (pageId) => {
    const state = get();
    if (!state.manifest) return;
    if (state.isDirty && !state.isReadOnlyPreview) {
      await state.saveCurrentPage(true);
    }

    const node = findPageById(state.manifest.pages, pageId);
    if (!node) return;
    if (node.status === 'missing') {
      state.showToast(`文件 ${node.path} 在磁盘中已缺失，无法打开。`);
      return;
    }

    const bridge = getWorkspaceBridge();
    try {
      const [md, comments, backlinks] = await Promise.all([
        bridge.readPage(node.path),
        bridge.loadComments(node.id),
        bridge.findBacklinks(node.path).catch(() => [] as BacklinkEntry[]),
      ]);
      set({
        activePageId: node.id,
        activePagePath: node.path,
        diskMarkdown: md,
        currentMarkdown: md,
        lastEditOrigin: 'disk',
        isDirty: false,
        isWysiwygDirty: false,
        externalConflict: null,
        comments,
        backlinks,
        activeThreadId: null,
        editorReloadToken: get().editorReloadToken + 1,
      });
    } catch (err: any) {
      state.showToast(`读取页面失败: ${err?.message ?? err}`);
    }
  },

  selectUnfiledPath: async (relPath) => {
    const state = get();
    if (state.isDirty && !state.isReadOnlyPreview) {
      await state.saveCurrentPage(true);
    }
    const bridge = getWorkspaceBridge();
    try {
      const pseudoId = `unfiled:${relPath}`;
      const [md, comments, backlinks] = await Promise.all([
        bridge.readPage(relPath),
        bridge.loadComments(pseudoId),
        bridge.findBacklinks(relPath).catch(() => [] as BacklinkEntry[]),
      ]);
      set({
        activePageId: pseudoId,
        activePagePath: relPath,
        diskMarkdown: md,
        currentMarkdown: md,
        lastEditOrigin: 'disk',
        isDirty: false,
        isWysiwygDirty: false,
        externalConflict: null,
        comments,
        backlinks,
        activeThreadId: null,
        editorReloadToken: get().editorReloadToken + 1,
      });
    } catch (err: any) {
      state.showToast(`读取未归档页面失败: ${err?.message ?? err}`);
    }
  },

  updateMarkdownFromWysiwyg: (md) => {
    if (get().isReadOnlyPreview) return;
    set({ currentMarkdown: md, lastEditOrigin: 'wysiwyg', isDirty: true, isWysiwygDirty: true });
    scheduleAutoSave(get);
  },

  updateMarkdownFromSource: (md) => {
    if (get().isReadOnlyPreview) return;
    set({ currentMarkdown: md, lastEditOrigin: 'source', isDirty: true, isWysiwygDirty: false });
    scheduleAutoSave(get);
  },

  saveCurrentPage: async (silent = false) => {
    const state = get();
    if (state.isReadOnlyPreview) {
      if (!silent) state.showToast('当前为只读预览模式，请先恢复到本地目录后再保存。');
      return;
    }
    if (!state.activePagePath) return;
    await getWorkspaceBridge().savePage(state.activePagePath, state.currentMarkdown);
    set({ diskMarkdown: state.currentMarkdown, isDirty: false });
    if (!silent) state.showToast(`已保存 ${state.activePagePath}`);
  },

  formatCurrentMarkdown: () => {
    const state = get();
    if (state.isReadOnlyPreview) return;
    const formatted = tidyMarkdownText(state.currentMarkdown);
    if (formatted === state.currentMarkdown) {
      state.showToast('当前 Markdown 格式已整洁');
      return;
    }
    set({
      currentMarkdown: formatted,
      isDirty: true,
      editorReloadToken: state.editorReloadToken + 1,
    });
    scheduleAutoSave(get);
    state.showToast('已完成 Markdown 规范格式化');
  },

  createNewPage: async (parentId, customTitle) => {
    const state = get();
    if (!state.manifest || state.isReadOnlyPreview) return;
    const defaultTitle = `新建页面_${flattenPages(state.manifest.pages).length + 1}`;
    const prompted = customTitle ?? window.prompt('请输入新页面名称（将同步作为真实 .md 文件名）:', defaultTitle);
    if (prompted === null) return;
    const title = (prompted || defaultTitle).trim();
    const safeSlug = title
      .replace(/[\\/:*?"<>|\r\n]/g, '_')
      .replace(/\s+/g, '_')
      .replace(/^_+|_+$/g, '') || `page_${flattenPages(state.manifest.pages).length + 1}`;

    const existingPaths = new Set([
      ...flattenPages(state.manifest.pages).map((p) => p.path.toLowerCase()),
      ...state.unfiledPaths.map((p) => p.toLowerCase()),
    ]);
    let relPath = `pages/${safeSlug}.md`;
    let seq = 2;
    while (existingPaths.has(relPath.toLowerCase())) {
      relPath = `pages/${safeSlug}_${seq}.md`;
      seq++;
    }

    const id = `p-${Date.now().toString(36)}`;

    const bridge = getWorkspaceBridge();
    await bridge.savePage(relPath, `# ${title}\n\n`);

    const newNode: PageNode = { id, title, path: relPath, status: 'ok' };
    const nextPages = parentId
      ? insertNodeRelative(state.manifest.pages, parentId, newNode, 'into')
      : [...state.manifest.pages, newNode];

    const nextManifest: ProjectManifest = { ...state.manifest, pages: nextPages };
    await bridge.saveManifest(nextManifest);
    set({ manifest: nextManifest });
    await get().selectPageById(id);
    state.showToast(`已新建页面「${title}」(${relPath})`);
  },

  renamePage: async (pageId, newTitle) => {
    const state = get();
    if (!state.manifest || state.isReadOnlyPreview || !newTitle.trim()) return;
    const nextManifest: ProjectManifest = {
      ...state.manifest,
      pages: updateNodeTitle(state.manifest.pages, pageId, newTitle.trim()),
    };
    await getWorkspaceBridge().saveManifest(nextManifest);
    set({ manifest: nextManifest });
    state.showToast(`已重命名为「${newTitle.trim()}」`);
  },

  deletePage: async (pageId, deleteFileOnDisk = false) => {
    const state = get();
    if (!state.manifest || state.isReadOnlyPreview) return;
    const target = findPageById(state.manifest.pages, pageId);
    if (!target) return;

    const { next } = removePageById(state.manifest.pages, pageId);
    const nextManifest: ProjectManifest = { ...state.manifest, pages: next };
    const bridge = getWorkspaceBridge();
    await bridge.saveManifest(nextManifest);

    if (deleteFileOnDisk && target.status !== 'missing') {
      await bridge.deletePage(target.path);
    }

    const reopened = await bridge.openProject(state.mdsetPath);
    set({ manifest: reopened.manifest, unfiledPaths: reopened.unfiledPaths });
    if (state.activePageId === pageId) {
      const first = flattenPages(reopened.manifest.pages).find((p) => p.status !== 'missing');
      if (first) await get().selectPageById(first.id);
    }
    state.showToast(deleteFileOnDisk ? `已删除页面与磁盘文件 ${target.path}` : '已移出目录树（文件移入未归档）');
  },

  movePageNode: async (sourceId, targetId, mode) => {
    const state = get();
    if (!state.manifest || state.isReadOnlyPreview || sourceId === targetId) return;
    const sourceNode = findPageById(state.manifest.pages, sourceId);
    if (!sourceNode || isDescendant(sourceNode, targetId)) return;

    const { removed, next } = removePageById(state.manifest.pages, sourceId);
    if (!removed) return;

    const reordered = insertNodeRelative(next, targetId, removed, mode);
    const nextManifest: ProjectManifest = { ...state.manifest, pages: reordered };
    await getWorkspaceBridge().saveManifest(nextManifest);
    set({ manifest: nextManifest });
    state.showToast(mode === 'into' ? `已将「${removed.title}」移入子级` : '已调整页面树顺序');
  },

  adoptUnfiledPage: async (relPath) => {
    const state = get();
    if (!state.manifest || state.isReadOnlyPreview) return;
    const baseName = relPath.split('/').pop()?.replace(/\.md$/i, '') || '未命名页面';
    const newNode: PageNode = {
      id: `p-${Date.now().toString(36)}`,
      title: baseName,
      path: relPath,
      status: 'ok',
    };
    const nextManifest: ProjectManifest = {
      ...state.manifest,
      pages: [...state.manifest.pages, newNode],
    };
    await getWorkspaceBridge().saveManifest(nextManifest);
    set({
      manifest: nextManifest,
      unfiledPaths: state.unfiledPaths.filter((p) => p !== relPath),
    });
    await get().selectPageById(newNode.id);
    state.showToast(`已将 ${relPath} 归档至正式页面树`);
  },

  setDocTheme: async (theme) => {
    const state = get();
    document.documentElement.setAttribute('data-doc-theme', theme);
    if (!state.manifest) return;
    const nextManifest: ProjectManifest = { ...state.manifest, theme };
    set({ manifest: nextManifest });
    if (!state.isReadOnlyPreview) {
      await getWorkspaceBridge().saveManifest(nextManifest);
    }
  },

  setLayoutWidth: async (width) => {
    const state = get();
    if (!state.manifest) return;
    const nextManifest: ProjectManifest = { ...state.manifest, layoutWidth: width };
    set({ manifest: nextManifest });
    if (!state.isReadOnlyPreview) {
      await getWorkspaceBridge().saveManifest(nextManifest);
    }
  },

  setAppearance: (appearance) => {
    document.documentElement.setAttribute('data-appearance', appearance);
    set({ appearance });
    schedulePersistUiPreferences(get);
  },

  cycleAppearance: () => {
    const order: AppearanceMode[] = ['light', 'eyecare', 'sepia', 'dark'];
    const labels: Record<AppearanceMode, string> = {
      light: '浅色模式',
      eyecare: '护眼淡绿',
      sepia: '暖纸阅读',
      dark: '暗黑模式',
    };
    const next = order[(order.indexOf(get().appearance) + 1) % order.length];
    get().setAppearance(next);
    get().showToast(`已切换外观：${labels[next]}`);
  },

  setFontPreset: (fontPreset) => {
    document.documentElement.setAttribute('data-font-preset', fontPreset);
    set({ fontPreset });
  },

  setLineHeight: (lineHeight) => {
    document.documentElement.style.setProperty('--doc-line-height', String(lineHeight));
    set({ lineHeight });
  },

  setViewMode: (viewMode) => set({ viewMode }),
  setZoomPercent: (zoomPercent) => set({ zoomPercent: Math.max(75, Math.min(150, zoomPercent)) }),

  setActiveTab: (activeTab) => {
    if (activeTab === 'file') {
      set({ backstageOpen: true, backstageView: 'home' });
      return;
    }
    set({ activeTab, backstageOpen: false });
  },

  setRibbonMode: (ribbonMode) => {
    set({ ribbonMode });
    schedulePersistUiPreferences(get);
  },
  toggleRibbonMode: () => {
    const next: RibbonMode = get().ribbonMode === 'classic' ? 'compact' : 'classic';
    set({ ribbonMode: next });
    schedulePersistUiPreferences(get);
  },

  updateUiScale: (patch) => {
    const next: UiScaleConfig = { ...get().uiScaleConfig, ...patch };
    applyUiScaleToDom(next);
    try {
      window.localStorage.setItem(UI_SCALE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    set({ uiScaleConfig: next });
    schedulePersistUiPreferences(get);
  },

  resetUiScale: () => {
    const next = { ...DEFAULT_UI_SCALE };
    applyUiScaleToDom(next);
    try {
      window.localStorage.setItem(UI_SCALE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    set({ uiScaleConfig: next });
    schedulePersistUiPreferences(get);
    get().showToast('已恢复多域推荐缩放默认值');
  },

  changeDataRootDir: async (targetDir, migrateExisting) => {
    const info = await getWorkspaceBridge().setDataRootDir(targetDir, migrateExisting);
    set({ dataRootInfo: info });
    schedulePersistUiPreferences(get);
    get().showToast('已更新工作区与数据缓存根目录（与 APP 本体分离）');
  },

  resetDataRootDir: async (migrateExisting) => {
    const info = await getWorkspaceBridge().resetDataRootDir(migrateExisting);
    set({ dataRootInfo: info });
    schedulePersistUiPreferences(get);
    get().showToast('已恢复默认工作区数据目录');
  },

  removeRecentWorkspace: async (mdsetPath) => {
    const updated = await getWorkspaceBridge().removeRecentWorkspace(mdsetPath);
    const prev = get().desktopSettings;
    if (prev) {
      set({ desktopSettings: { ...prev, recentWorkspaces: updated } });
    }
    get().showToast('已从最近列表中移除（磁盘文件完好保留）');
  },

  toggleAutoSave: () => {
    const next = !get().autoSaveEnabled;
    set({ autoSaveEnabled: next });
    schedulePersistUiPreferences(get);
    get().showToast(next ? '自动保存已开启（1.2s 防抖落盘）' : '自动保存已暂停（请使用 Ctrl+S 手动保存）');
  },

  setAltTipsVisible: (on) => {
    document.documentElement.setAttribute('data-alt-tips', on ? 'on' : 'off');
    set({ altTipsVisible: on });
  },

  toggleAltTips: () => {
    get().setAltTipsVisible(!get().altTipsVisible);
  },

  toggleSplitSyncScroll: () => set((s) => ({ splitSyncScroll: !s.splitSyncScroll })),

  toggleParagraphIndent: () => {
    const next = !get().paragraphIndent;
    document.documentElement.setAttribute('data-indent', next ? 'on' : 'off');
    set({ paragraphIndent: next });
  },

  toggleLeftSidebar: (tab) =>
    set((s) => {
      if (tab) {
        if (!s.leftSidebarVisible || s.leftSidebarTab !== tab) {
          return { leftSidebarVisible: true, leftSidebarTab: tab };
        }
        return { leftSidebarVisible: false };
      }
      return { leftSidebarVisible: !s.leftSidebarVisible };
    }),

  setLeftSidebarTab: (leftSidebarTab) => set({ leftSidebarTab, leftSidebarVisible: true }),
  setLeftSidebarWidth: (w) => set({ leftSidebarWidth: Math.max(200, Math.min(400, w)) }),

  toggleRightPanel: (tab) =>
    set((s) => {
      if (tab) {
        if (!s.rightPanelVisible || s.rightPanelTab !== tab) {
          return { rightPanelVisible: true, rightPanelTab: tab };
        }
        return { rightPanelVisible: false };
      }
      return { rightPanelVisible: !s.rightPanelVisible };
    }),

  setRightPanelTab: (rightPanelTab) => set({ rightPanelTab, rightPanelVisible: true }),
  setFocusMode: (focusMode) => set({ focusMode }),
  setFindBarOpen: (findBarOpen) => set({ findBarOpen }),
  openBackstage: (view = 'home') =>
    set({
      backstageOpen: true,
      backstageView: view === 'export' || view === 'restore' ? 'transfer' : view,
    }),
  closeBackstage: () => set({ backstageOpen: false }),
  setExportModalOpen: (exportModalOpen) =>
    set(
      exportModalOpen
        ? { exportModalOpen: false, backstageOpen: true, backstageView: 'transfer' }
        : { exportModalOpen: false }
    ),
  setRestoreModalOpen: (restoreModalOpen) =>
    set(
      restoreModalOpen
        ? { restoreModalOpen: false, backstageOpen: true, backstageView: 'transfer' }
        : { restoreModalOpen: false }
    ),
  setDiffModalOpen: (diffModalOpen) => set({ diffModalOpen }),
  setStatsModalOpen: (statsModalOpen) => set({ statsModalOpen }),

  setActiveThreadId: (activeThreadId) => set({ activeThreadId }),
  setPendingCommentAnchor: (pendingCommentAnchor) =>
    set((s) => ({
      pendingCommentAnchor,
      rightPanelVisible: pendingCommentAnchor ? true : s.rightPanelVisible,
      rightPanelTab: pendingCommentAnchor ? 'comments' : s.rightPanelTab,
    })),
  setOrphanedThreadIds: (orphanedThreadIds) => set({ orphanedThreadIds }),
  toggleShowResolved: () => set((s) => ({ showResolvedComments: !s.showResolvedComments })),

  addCommentThread: async (anchor, content, author = '我') => {
    const state = get();
    if (!state.activePageId || state.isReadOnlyPreview) return;
    const thread: CommentThread = {
      id: `c-${Date.now().toString(36)}`,
      pageId: state.activePageId,
      anchor,
      resolved: false,
      items: [
        {
          id: `ci-${Date.now().toString(36)}`,
          author,
          content: content.trim(),
          createdAt: new Date().toLocaleString('zh-CN', { hour12: false }),
        },
      ],
    };
    const next = [...state.comments, thread];
    await getWorkspaceBridge().saveComments(state.activePageId, next);
    set({ comments: next, activeThreadId: thread.id, rightPanelVisible: true, rightPanelTab: 'comments' });
    state.showToast('已添加旁路批注（未污染 .md 正文）');
  },

  replyCommentThread: async (threadId, content, author = '我') => {
    const state = get();
    if (!state.activePageId || state.isReadOnlyPreview || !content.trim()) return;
    const next = state.comments.map((t) =>
      t.id === threadId
        ? {
            ...t,
            items: [
              ...t.items,
              {
                id: `ci-${Date.now().toString(36)}`,
                author,
                content: content.trim(),
                createdAt: new Date().toLocaleString('zh-CN', { hour12: false }),
              },
            ],
          }
        : t
    );
    await getWorkspaceBridge().saveComments(state.activePageId, next);
    set({ comments: next });
  },

  toggleResolveThread: async (threadId) => {
    const state = get();
    if (!state.activePageId || state.isReadOnlyPreview) return;
    const next = state.comments.map((t) => (t.id === threadId ? { ...t, resolved: !t.resolved } : t));
    await getWorkspaceBridge().saveComments(state.activePageId, next);
    set({ comments: next });
  },

  deleteCommentThread: async (threadId) => {
    const state = get();
    if (!state.activePageId || state.isReadOnlyPreview) return;
    const next = state.comments.filter((t) => t.id !== threadId);
    await getWorkspaceBridge().saveComments(state.activePageId, next);
    set({ comments: next, activeThreadId: state.activeThreadId === threadId ? null : state.activeThreadId });
  },

  refreshHealth: async () => {
    try {
      const bridge = getWorkspaceBridge();
      const [report, assets] = await Promise.all([bridge.scanHealth(), bridge.listAssets()]);
      set({ healthReport: report, assetsList: assets });
      return report;
    } catch {
      return null;
    }
  },

  refreshAssets: async () => {
    try {
      const assets = await getWorkspaceBridge().listAssets();
      set({ assetsList: assets });
    } catch {
      // ignore
    }
  },

  refreshBacklinks: async () => {
    const path = get().activePagePath;
    if (!path) return;
    try {
      const links = await getWorkspaceBridge().findBacklinks(path);
      set({ backlinks: links });
    } catch {
      // ignore
    }
  },

  cleanOrphanAssets: async () => {
    const deleted = await getWorkspaceBridge().cleanOrphanAssets();
    await get().refreshHealth();
    get().showToast(`已清理 ${deleted} 个未引用孤儿资产`);
    return deleted;
  },

  resolveExternalConflictUseDisk: () => {
    const conflict = get().externalConflict;
    if (!conflict) return;
    set({
      diskMarkdown: conflict.diskMarkdown,
      currentMarkdown: conflict.diskMarkdown,
      isDirty: false,
      isWysiwygDirty: false,
      externalConflict: null,
      diffModalOpen: false,
      editorReloadToken: get().editorReloadToken + 1,
    });
    get().showToast('已加载磁盘最新版本');
  },

  resolveExternalConflictKeepMine: async () => {
    set({ externalConflict: null, diffModalOpen: false });
    await get().saveCurrentPage();
  },

  handleExternalFileChanged: async (relativePath) => {
    const state = get();
    const bridge = getWorkspaceBridge();
    const normRel = relativePath.replace(/\\/g, '/').toLowerCase();

    if (normRel.endsWith('.mdset')) {
      if (!state.mdsetPath) return;
      try {
        const reopened = await bridge.openProject(state.mdsetPath);
        const activeNode = state.activePageId ? findPageById(reopened.manifest.pages, state.activePageId) : null;
        set({
          manifest: reopened.manifest,
          unfiledPaths: reopened.unfiledPaths,
          activePagePath: activeNode ? activeNode.path : state.activePagePath,
        });
        void get().refreshHealth();
        void get().refreshBacklinks();
        state.showToast('已同步外部目录清单更新');
      } catch {
        // ignore
      }
      return;
    }

    if (normRel === 'meta/comments.json') {
      if (!state.activePageId) return;
      try {
        const latestComments = await bridge.loadComments(state.activePageId);
        set({ comments: latestComments });
        state.showToast('已同步外部旁路批注更新');
      } catch {
        // ignore
      }
      return;
    }

    const activePathNorm = state.activePagePath?.replace(/\\/g, '/').toLowerCase();
    if (normRel.endsWith('.md') && normRel !== activePathNorm) {
      try {
        const reopened = await bridge.openProject(state.mdsetPath);
        set({ unfiledPaths: reopened.unfiledPaths, manifest: reopened.manifest });
        void get().refreshHealth();
      } catch {
        // ignore
      }
      return;
    }

    if (normRel !== activePathNorm) return;
    try {
      const latestDisk = await bridge.readPage(relativePath);
      if (latestDisk === state.currentMarkdown) return;
      if (!state.isDirty) {
        set({
          diskMarkdown: latestDisk,
          currentMarkdown: latestDisk,
          editorReloadToken: state.editorReloadToken + 1,
        });
        void get().refreshBacklinks();
        state.showToast(`已静默同步外部磁盘更新: ${relativePath}`);
      } else {
        set({ externalConflict: { relativePath, diskMarkdown: latestDisk } });
      }
    } catch {
      // ignore
    }
  },

  handleWorkspaceSynced: async (payload) => {
    const state = get();
    set({ unfiledPaths: payload.unfiledPaths });
    if (payload.relativePath.toLowerCase() === state.activePagePath?.toLowerCase()) {
      try {
        const latestDisk = await getWorkspaceBridge().readPage(payload.relativePath);
        set({
          diskMarkdown: latestDisk,
          currentMarkdown: latestDisk,
          isDirty: false,
          isWysiwygDirty: false,
          externalConflict: null,
          editorReloadToken: state.editorReloadToken + 1,
        });
        state.showToast('已静默同步速记小窗新增内容');
      } catch {
        // ignore
      }
    }
  },

  exportArchive: async (opts) => {
    const res = await getWorkspaceBridge().exportArchive(opts);
    set({ exportModalOpen: false });
    get().showToast(
      `已导出归档包 (${(res.totalBytes / 1024).toFixed(1)} KB${res.isEncrypted ? ' · AES-256-GCM 加密' : ''})`
    );
  },

  resolveAssetPreviewUrl: (mdSrc) => {
    const trimmed = mdSrc.trim();
    if (!trimmed) return trimmed;
    if (/^(https?:|data:|mdset:\/\/)/i.test(trimmed)) return trimmed;
    const bridge = getWorkspaceBridge();
    if (bridge instanceof MockWorkspaceBridge) {
      return bridge.resolveMockAsset(trimmed) ?? trimmed;
    }
    const cleanRel = trimmed.replace(/^(\.\.\/)+/, '').replace(/^\.\//, '');
    return `mdset://${cleanRel}`;
  },
}));
