export type DocTheme = 'modern' | 'academic' | 'tech' | 'dark';
export type LayoutWidth = 'narrow' | 'standard' | 'full';
export type AppearanceMode = 'light' | 'eyecare' | 'sepia' | 'dark';
export type FontPreset = 'sans' | 'serif' | 'mono';
export type EditorViewMode = 'wysiwyg' | 'source' | 'split';
export type RibbonMode = 'classic' | 'compact';

/** 多域独立 UI / DPI 缩放配置 */
export interface UiScaleConfig {
  /** 全局界面文字与密度 (%) 85~135 */
  uiScale: number;
  /** 顶栏/功能区/底栏小图标尺寸 (px) 14~22 */
  iconSize: number;
  /** 功能区 Ribbon 独立缩放 (%) 85~125 */
  ribbonScale: number;
  /** 左右侧边栏字号 (px) 11~16 */
  sidebarFontSize: number;
  /** 正文画布字号 (px) 13~22 */
  editorFontSize: number;
}

export interface ProjectManifest {
  schemaVersion: number;
  projectId: string;
  title: string;
  theme: DocTheme;
  layoutWidth: LayoutWidth;
  assetsDir: string;
  pages: PageNode[];
}

export interface PageNode {
  id: string;
  title: string;
  path: string; // 强制 '/' 分隔相对路径，例如 "pages/arch.md"
  status?: 'ok' | 'missing';
  children?: PageNode[];
}

export interface CommentAnchor {
  quote: string;
  prefix: string;
  suffix: string;
  fromOffset: number;
  toOffset: number;
}

export interface CommentItem {
  id: string;
  author: string;
  content: string;
  createdAt: string;
}

export interface CommentThread {
  id: string;
  pageId: string;
  anchor: CommentAnchor;
  resolved: boolean;
  orphaned?: boolean;
  items: CommentItem[];
}

export interface WorkspaceOpenResult {
  rootDir: string;
  mdsetPath: string;
  manifest: ProjectManifest;
  unfiledPaths: string[];
  isReadOnlyPreview: boolean;
  previewSourceArchive?: string | null;
}

export interface SaveAssetResult {
  relativePath: string;
  previewUrl: string;
  fullPath?: string;
  bytes?: number;
}

export interface BrokenLinkEntry {
  pagePath: string;
  pageId: string;
  target: string;
  kind: 'link' | 'image';
}

export interface WorkspaceHealthReport {
  brokenLinks: BrokenLinkEntry[];
  orphanAssets: string[];
  totalPages: number;
  missingPages: number;
  totalAssets: number;
  totalAssetBytes: number;
}

export interface WorkspaceAssetInfo {
  relativePath: string;
  fileName: string;
  previewUrl: string;
  bytes: number;
  isOrphan: boolean;
}

export interface BacklinkEntry {
  sourcePageId: string;
  sourcePageTitle: string;
  sourceRelativePath: string;
  snippet: string;
}

export interface ExportArchiveOptions {
  targetZipPath: string;
  excludeOrphanAssets: boolean;
  password?: string;
}

export interface ExportArchiveResult {
  outputPath: string;
  totalBytes: number;
  entryCount: number;
  excludedOrphanCount: number;
  isEncrypted: boolean;
}

export interface DesktopSettings {
  closeToTray: boolean;
  trayLeftClickAction: 'main' | 'quickNote';
  quickNoteHotKeyLabel: string;
  quickNoteTopmost: boolean;
  recentWorkspaces: string[];
}

export interface DataRootInfo {
  dataRootDir: string;
  defaultDataRootDir: string;
  configDir: string;
  cacheDir: string;
  workspacesDir: string;
  defaultQuickVaultDir: string;
  appBinaryDir: string;
  isCustomLocation: boolean;
  restartRequiredForCache: boolean;
}

export interface PersistedUiPreferences {
  uiScaleConfig?: UiScaleConfig;
  appearance?: AppearanceMode;
  ribbonMode?: RibbonMode;
  autoSaveEnabled?: boolean;
  fontPreset?: FontPreset;
  lineHeight?: number;
}

export interface QuickNoteContextInfo {
  hasActiveWorkspace: boolean;
  workspaceTitle: string;
  workspaceRoot?: string | null;
  topmost: boolean;
  hotKeyLabel: string;
}

export interface QuickNoteDeliveryResult {
  workspaceRoot: string;
  mdsetPath: string;
  relativePath: string;
  createdNewFile: boolean;
  addedToDefaultVault: boolean;
}

export interface QuickNoteStashItem {
  id: string;
  title: string;
  markdown: string;
  updatedAt: string;
}

export interface IWorkspaceBridge {
  readonly isDesktopHost: boolean;
  openProject(mdsetPath?: string): Promise<WorkspaceOpenResult>;
  openQuickStart(): Promise<WorkspaceOpenResult>;
  createWorkspace(targetDir: string, title: string): Promise<WorkspaceOpenResult>;
  saveManifest(manifest: ProjectManifest): Promise<void>;
  readPage(relativePath: string): Promise<string>;
  savePage(relativePath: string, markdown: string): Promise<void>;
  deletePage(relativePath: string): Promise<void>;
  saveAsset(fileName: string, base64: string): Promise<SaveAssetResult>;
  loadComments(pageId?: string): Promise<CommentThread[]>;
  saveComments(pageId: string, threads: CommentThread[]): Promise<void>;
  scanHealth(): Promise<WorkspaceHealthReport>;
  cleanOrphanAssets(): Promise<number>;
  listAssets(): Promise<WorkspaceAssetInfo[]>;
  findBacklinks(relativePath: string): Promise<BacklinkEntry[]>;
  revealInExplorer(relativePath?: string): Promise<void>;
  openExternalFile(relativePath: string): Promise<void>;
  setWindowTitle(title: string): Promise<void>;
  openQuickNoteWindow(): Promise<void>;
  exportArchive(options: ExportArchiveOptions): Promise<ExportArchiveResult>;
  isEncryptedArchive(zipPath: string): Promise<boolean>;
  restoreArchive(zipPath: string, targetParentDir: string, password?: string): Promise<{ mdsetPath: string; workspace: WorkspaceOpenResult }>;
  openArchivePreview(zipPath: string, password?: string): Promise<WorkspaceOpenResult>;
  pickMdsetFile(): Promise<string | null>;
  pickArchiveFile(): Promise<string | null>;
  pickSaveArchive(defaultName: string): Promise<string | null>;
  pickSaveFile(defaultName: string, filterLabel: string, extension: string): Promise<string | null>;
  writeExportFile(targetPath: string, content: string, isBase64: boolean): Promise<{ outputPath: string; bytes: number }>;
  exportSingleMarkdown(targetPath: string, includeToc: boolean, pageRelativePath?: string): Promise<{ outputPath: string; bytes: number; pageCount: number }>;
  pickFolder(description?: string): Promise<string | null>;
  getDesktopSettings(): Promise<{ settings: DesktopSettings; autoStart: boolean; dataRoot?: DataRootInfo }>;
  saveDesktopSettings(patch: { closeToTray?: boolean; trayLeftClickAction?: string; autoStart?: boolean }): Promise<void>;
  removeRecentWorkspace(mdsetPath: string): Promise<string[]>;
  setDataRootDir(targetDir: string, migrateExisting: boolean): Promise<DataRootInfo>;
  resetDataRootDir(migrateExisting: boolean): Promise<DataRootInfo>;
  openDirectory(path: string): Promise<void>;
  restartApp(): Promise<void>;
  getUiPreferences(): Promise<PersistedUiPreferences | null>;
  saveUiPreferences(preferences: PersistedUiPreferences): Promise<void>;
  // Quick Note
  getQuickNoteContext(): Promise<QuickNoteContextInfo>;
  saveQuickNoteAsset(fileName: string, base64: string, useDefaultVault: boolean): Promise<SaveAssetResult>;
  deliverQuickNote(markdown: string, strategy: 'appendDaily' | 'newDraft', useDefaultVault: boolean): Promise<QuickNoteDeliveryResult>;
  openQuickNoteInMain(mdsetPath?: string, relativePath?: string): Promise<void>;
  hideQuickNote(): Promise<void>;
  setQuickNoteTopmost(topmost: boolean): Promise<void>;
  startQuickNoteDrag(): Promise<void>;
  toggleQuickNoteMini(mini?: boolean): Promise<boolean>;
  getQuickNoteStash(): Promise<QuickNoteStashItem[]>;
  saveQuickNoteStash(items: QuickNoteStashItem[]): Promise<void>;
  // Push events
  onHostEvent(eventName: string, handler: (payload: any) => void): () => void;
}
