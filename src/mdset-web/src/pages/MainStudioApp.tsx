import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Columns2,
  Copy,
  ExternalLink,
  Eye,
  FileCode2,
  FolderOpen,
  HelpCircle,
  Images,
  Leaf,
  Link2,
  ListTree,
  Maximize2,
  MessageSquareText,
  Minimize2,
  Package,
  PanelLeft,
  PanelRight,
  Redo2,
  Save,
  Search,
  SlidersHorizontal,
  Undo2,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MockWorkspaceBridge, getWorkspaceBridge } from '../bridge/webViewBridge';
import { BackstageAndModals } from '../components/BackstageAndModals';
import { BrandLogo } from '../components/BrandLogo';
import { DrawingBoardModal } from '../components/DrawingBoardModal';
import { LeftSidebar } from '../components/LeftSidebar';
import { RibbonBar } from '../components/RibbonBar';
import { RightSidecarPanel } from '../components/RightSidecarPanel';
import { SourceCodeEditor } from '../components/SourceCodeEditor';
import {
  WysiwygEditor,
  type WysiwygEditorHandle,
  uploadImageViaBridge,
} from '../components/WysiwygEditor';
import {
  type RibbonTabId,
  countMarkdownWords,
  findPageByPath,
  flattenPages,
  useStudioStore,
} from '../stores/useStudioStore';
import type { CommentAnchor } from '../types/workspace';

const TABS: Array<{ id: RibbonTabId; label: string; isFile?: boolean }> = [
  { id: 'file', label: '文件', isFile: true },
  { id: 'home', label: '开始' },
  { id: 'insert', label: '插入' },
  { id: 'layout', label: '布局' },
  { id: 'reference', label: '引用' },
  { id: 'review', label: '审阅' },
  { id: 'view', label: '视图' },
];

const WIDTH_LABELS: Record<string, string> = {
  narrow: '窄栏',
  standard: '标准',
  full: '全宽',
};

export function MainStudioApp() {
  const {
    rootDir,
    manifest,
    activePageId,
    activePagePath,
    currentMarkdown,
    lastEditOrigin,
    editorReloadToken,
    isDirty,
    isReadOnlyPreview,
    previewSourceArchive,
    externalConflict,
    comments,
    activeThreadId,
    backlinks,
    activeTab,
    ribbonMode,
    appearance,
    uiScaleConfig,
    paragraphIndent,
    autoSaveEnabled,
    altTipsVisible,
    leftSidebarVisible,
    leftSidebarTab,
    rightPanelVisible,
    rightPanelTab,
    viewMode,
    zoomPercent,
    focusMode,
    findBarOpen,
    toastMessage,
    initWorkspace,
    selectPageById,
    selectUnfiledPath,
    updateMarkdownFromWysiwyg,
    updateMarkdownFromSource,
    saveCurrentPage,
    formatCurrentMarkdown,
    setActiveTab,
    setAppearance,
    setDocTheme,
    setViewMode,
    setZoomPercent,
    setLayoutWidth,
    cycleAppearance,
    toggleRibbonMode,
    toggleAutoSave,
    toggleParagraphIndent,
    updateUiScale,
    setAltTipsVisible,
    toggleAltTips,
    toggleLeftSidebar,
    toggleRightPanel,
    setFocusMode,
    setFindBarOpen,
    openBackstage,
    setExportModalOpen,
    setRestoreModalOpen,
    setDiffModalOpen,
    setActiveThreadId,
    setPendingCommentAnchor,
    setOrphanedThreadIds,
    cleanOrphanAssets,
    refreshHealth,
    resolveExternalConflictUseDisk,
    resolveExternalConflictKeepMine,
    handleExternalFileChanged,
    handleWorkspaceSynced,
    resolveAssetPreviewUrl,
    showToast,
  } = useStudioStore();

  const editorRef = useRef<WysiwygEditorHandle | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const hiddenImageInputRef = useRef<HTMLInputElement | null>(null);
  const altAloneRef = useRef(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [replaceExpanded, setReplaceExpanded] = useState(false);
  const [quickParamsOpen, setQuickParamsOpen] = useState(false);
  const [drawingBoardOpen, setDrawingBoardOpen] = useState(false);
  const findInputRef = useRef<HTMLInputElement | null>(null);

  // Bootstrap workspace & subscribe to host push events
  useEffect(() => {
    void initWorkspace();
    const bridge = getWorkspaceBridge();

    const unsubExt = bridge.onHostEvent('externalFileChanged', (payload: { relativePath: string }) => {
      if (payload?.relativePath) void handleExternalFileChanged(payload.relativePath);
    });
    const unsubSync = bridge.onHostEvent(
      'workspaceSynced',
      (payload: { relativePath: string; unfiledPaths: string[] }) => {
        if (payload?.relativePath) void handleWorkspaceSynced(payload);
      }
    );
    const unsubShell = bridge.onHostEvent('shellOpenPath', (payload: { path: string }) => {
      if (!payload?.path) return;
      if (payload.path.toLowerCase().endsWith('.mdset.zip')) {
        setRestoreModalOpen(true);
      } else {
        void initWorkspace(payload.path);
      }
    });
    const unsubOpenPage = bridge.onHostEvent(
      'openPageInMain',
      async (payload: { mdsetPath?: string; relativePath?: string }) => {
        if (payload?.mdsetPath && payload.mdsetPath !== useStudioStore.getState().mdsetPath) {
          await initWorkspace(payload.mdsetPath);
        }
        if (payload?.relativePath) {
          const curManifest = useStudioStore.getState().manifest;
          const node = curManifest ? findPageByPath(curManifest.pages, payload.relativePath) : null;
          if (node) await selectPageById(node.id);
          else await selectUnfiledPath(payload.relativePath);
        }
      }
    );
    return () => {
      unsubExt();
      unsubSync();
      unsubShell();
      unsubOpenPage();
    };
  }, [
    initWorkspace,
    handleExternalFileChanged,
    handleWorkspaceSynced,
    selectPageById,
    selectUnfiledPath,
    setRestoreModalOpen,
  ]);

  // Global keyboard shortcuts + Scheme 2A: Tap bare Alt toggles micro-label hints
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt' && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
        altAloneRef.current = true;
        return;
      }
      altAloneRef.current = false;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveCurrentPage();
      } else if (
        (e.altKey && e.key.toLowerCase() === 'q') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'p')
      ) {
        e.preventDefault();
        setSearchOpen(true);
        searchInputRef.current?.focus();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setReplaceExpanded(false);
        setFindBarOpen(true);
        window.setTimeout(() => findInputRef.current?.focus(), 20);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setReplaceExpanded(true);
        setFindBarOpen(true);
        window.setTimeout(() => findInputRef.current?.focus(), 20);
      } else if (e.key === 'F1' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        setQuickParamsOpen((v) => !v);
      } else if (e.key === 'Escape') {
        if (useStudioStore.getState().altTipsVisible) {
          setAltTipsVisible(false);
        } else if (quickParamsOpen) {
          setQuickParamsOpen(false);
        } else if (useStudioStore.getState().findBarOpen) {
          setFindBarOpen(false);
        } else if (useStudioStore.getState().backstageOpen) {
          useStudioStore.getState().closeBackstage();
        } else if (searchOpen) {
          setSearchOpen(false);
          searchInputRef.current?.blur();
        } else if (focusMode) {
          setFocusMode(false);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt' && altAloneRef.current) {
        e.preventDefault();
        altAloneRef.current = false;
        toggleAltTips();
      }
    };

    const onGlobalPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (useStudioStore.getState().altTipsVisible && !target?.closest('[data-keep-alt-toggle]')) {
        window.setTimeout(() => setAltTipsVisible(false), 60);
      }
      if (!target?.closest('.utb-center-search')) {
        setSearchOpen(false);
      }
      if (!target?.closest('.quick-params-popup, [data-quick-params-btn]')) {
        setQuickParamsOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mousedown', onGlobalPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousedown', onGlobalPointerDown);
    };
  }, [saveCurrentPage, setFindBarOpen, focusMode, setFocusMode, setAltTipsVisible, toggleAltTips, searchOpen, quickParamsOpen]);

  const bridge = getWorkspaceBridge();

  const handleUploadImageFile = useCallback(
    async (file: File) => {
      try {
        const res = await uploadImageViaBridge(file, false, false);
        showToast(`图片已托管入库: ${res.mdSrc}`);
        void refreshHealth();
        return res;
      } catch (err: any) {
        showToast(`图片入库失败: ${err?.message ?? err}`);
        return null;
      }
    },
    [showToast, refreshHealth]
  );

  const handlePromptComment = useCallback(
    (prefillAnchor?: CommentAnchor) => {
      const anchor = prefillAnchor ?? editorRef.current?.getSelectionAnchor();
      if (!anchor) {
        showToast('请先在正文中划选文字片段');
        return;
      }
      setPendingCommentAnchor(anchor);
    },
    [setPendingCommentAnchor, showToast]
  );

  const handleClickThread = useCallback(
    (threadId: string) => {
      setActiveThreadId(threadId);
      toggleRightPanel('comments');
    },
    [setActiveThreadId, toggleRightPanel]
  );

  const handleFocusThreadFromCard = useCallback((threadId: string) => {
    editorRef.current?.scrollToThread(threadId);
  }, []);

  const handleStepComment = useCallback(
    (delta: 1 | -1) => {
      const activeList = comments.filter((c) => !c.resolved);
      if (activeList.length === 0) {
        showToast('当前页暂无未解决批注');
        return;
      }
      const curIdx = activeList.findIndex((c) => c.id === activeThreadId);
      const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + activeList.length) % activeList.length;
      const nextThread = activeList[nextIdx];
      setActiveThreadId(nextThread.id);
      editorRef.current?.scrollToThread(nextThread.id);
    },
    [comments, activeThreadId, setActiveThreadId, showToast]
  );

  const handleRevealCurrentFile = async () => {
    await bridge.revealInExplorer(activePagePath || undefined);
    showToast('已在资源管理器定位当前文件');
  };

  const handleOpenExternal = async () => {
    if (!activePagePath) return;
    try {
      await bridge.openExternalFile(activePagePath);
      showToast('已调用系统默认程序打开当前 .md');
    } catch (err: any) {
      showToast(`外部打开失败: ${err?.message ?? err}`);
    }
  };

  const handleCopyPath = async (absolute: boolean) => {
    if (!activePagePath) return;
    const text = absolute && rootDir ? `${rootDir.replace(/\\$/, '')}\\${activePagePath.replace(/\//g, '\\')}` : activePagePath;
    await navigator.clipboard.writeText(text);
    showToast(absolute ? '已复制磁盘绝对路径' : '已复制项目相对路径');
  };

  const flatPages = useMemo(() => (manifest ? flattenPages(manifest.pages) : []), [manifest]);

  const handleNavigateLink = useCallback(
    (rawHref: string) => {
      const cleaned = (rawHref ?? '').trim();
      if (!cleaned) return;
      if (/^(https?:|mailto:)/i.test(cleaned)) {
        window.open(cleaned, '_blank', 'noopener,noreferrer');
        return;
      }

      let targetPath = cleaned.split('#')[0].split('?')[0].trim();
      try {
        targetPath = decodeURI(targetPath);
      } catch {
        // 保留原值
      }
      if (!targetPath) return;

      const curParts = (activePagePath || 'pages/intro.md').replace(/\\/g, '/').split('/');
      curParts.pop();
      const relParts = targetPath.replace(/\\/g, '/').split('/');
      const resolvedStack = [...curParts];
      for (const seg of relParts) {
        if (!seg || seg === '.') continue;
        if (seg === '..') {
          resolvedStack.pop();
        } else {
          resolvedStack.push(seg);
        }
      }
      const normalizedTarget = resolvedStack.join('/').toLowerCase();
      const baseName = targetPath.replace(/\\/g, '/').split('/').pop()?.toLowerCase() || '';

      const hit =
        flatPages.find((p) => p.path.replace(/\\/g, '/').toLowerCase() === normalizedTarget) ??
        flatPages.find((p) => p.path.replace(/\\/g, '/').toLowerCase() === targetPath.replace(/\\/g, '/').toLowerCase()) ??
        (baseName
          ? flatPages.find((p) => (p.path.replace(/\\/g, '/').split('/').pop()?.toLowerCase() || '') === baseName)
          : undefined);

      if (hit) {
        void selectPageById(hit.id);
        showToast(`已跳转至「${hit.title}」`);
      } else {
        showToast(`未找到目标页面: ${targetPath}`);
      }
    },
    [activePagePath, flatPages, selectPageById, showToast]
  );
  const activeIndex = flatPages.findIndex((p) => p.id === activePageId);
  const wordCount = useMemo(() => countMarkdownWords(currentMarkdown), [currentMarkdown]);
  const readMinutes = Math.max(1, Math.ceil(wordCount / 320));
  const unresolvedCount = comments.filter((c) => !c.resolved).length;

  // Command Palette actions + page jump
  const paletteCommands = useMemo(
    () => [
      { id: 'cmd-reveal', label: '打开当前文件所在目录 (Explorer)', run: () => void handleRevealCurrentFile() },
      { id: 'cmd-ext', label: '用外部默认程序打开当前 .md', run: () => void handleOpenExternal() },
      { id: 'cmd-rel', label: '复制当前文件相对路径', run: () => void handleCopyPath(false) },
      { id: 'cmd-abs', label: '复制当前文件绝对路径', run: () => void handleCopyPath(true) },
      { id: 'cmd-qn', label: '唤起快速笔记小窗 (Alt+Shift+N)', run: () => void bridge.openQuickNoteWindow() },
      { id: 'cmd-fmt', label: '规范格式化当前 Markdown', run: () => formatCurrentMarkdown() },
      { id: 'cmd-app', label: '切换外观（浅色 / 护眼绿 / 暖纸 / 暗黑）', run: () => cycleAppearance() },
      { id: 'cmd-rib', label: '切换功能区（经典 ↔ 单行精简）', run: () => toggleRibbonMode() },
      { id: 'cmd-dpi', label: '打开多域显示与 DPI 缩放设置', run: () => openBackstage('display') },
      { id: 'cmd-exp', label: '导出加密归档分发包 (*.mdset.zip)', run: () => setExportModalOpen(true) },
      { id: 'cmd-orphan', label: '清理工作区未引用孤儿图片', run: () => void cleanOrphanAssets() },
    ],
    [activePagePath, rootDir]
  );

  const searchQ = searchQuery.trim().toLowerCase();
  const pageHits = useMemo(
    () =>
      !searchQ
        ? flatPages.slice(0, 5)
        : flatPages.filter(
            (p) => p.title.toLowerCase().includes(searchQ) || p.path.toLowerCase().includes(searchQ)
          ),
    [searchQ, flatPages]
  );
  const cmdHits = useMemo(
    () =>
      !searchQ
        ? paletteCommands.slice(0, 5)
        : paletteCommands.filter((c) => c.label.toLowerCase().includes(searchQ)),
    [searchQ, paletteCommands]
  );

  const findMatchCount = useMemo(() => {
    if (!findText) return 0;
    return currentMarkdown.split(findText).length - 1;
  }, [currentMarkdown, findText]);

  const handleReplaceOne = () => {
    if (!findText || isReadOnlyPreview) return;
    const idx = currentMarkdown.indexOf(findText);
    if (idx === -1) return;
    const next = currentMarkdown.slice(0, idx) + replaceText + currentMarkdown.slice(idx + findText.length);
    updateMarkdownFromSource(next);
    showToast('已替换 1 处匹配');
  };

  const handleReplaceAll = () => {
    if (!findText || isReadOnlyPreview) return;
    const replaced = currentMarkdown.split(findText).join(replaceText);
    updateMarkdownFromSource(replaced);
    showToast(`已替换全部 ${findMatchCount} 处匹配`);
  };

  const cycleWidth = () => {
    const cur = manifest?.layoutWidth ?? 'standard';
    const next = cur === 'narrow' ? 'standard' : cur === 'standard' ? 'full' : 'narrow';
    void setLayoutWidth(next);
  };

  return (
    <div id="app" className={focusMode ? 'focus-mode' : undefined}>
      {/* Exit Focus Mode Pill */}
      {focusMode && (
        <button
          id="focus-exit-pill"
          className="visible"
          type="button"
          title="退出专注模式 (Esc)"
          onClick={() => setFocusMode(false)}
        >
          <Minimize2 size={14} /> 退出沉浸专注模式 (Esc)
        </button>
      )}

      {/* [1] Sleek Single-Row Office QAT + Tab + Quick Controls Bar (directly below native Windows titlebar) */}
      <header id="unified-titlebar">
        <div className="utb-left">
          <div style={{ display: 'inline-flex', alignItems: 'center', marginRight: 4, cursor: 'pointer' }} title="MDSet Studio" onClick={() => openBackstage('home')}>
            <BrandLogo size={20} />
          </div>

          {/* Office Quick Access Toolbar (QAT) */}
          <div className="utb-qat">
            <button
              type="button"
              className="icon-action-btn"
              data-alt-tip="保存"
              title="保存当前页 (Ctrl+S)"
              onClick={() => void saveCurrentPage()}
            >
              <Save size={14} />
            </button>
            <button
              type="button"
              className={`utb-autosave-pill${autoSaveEnabled ? ' on' : ''}`}
              title="切换自动保存（1.2s 防抖落盘）"
              onClick={toggleAutoSave}
            >
              <span className={`save-dot${isDirty ? ' dirty' : ''}`} />
              <span>{autoSaveEnabled ? '自存' : '手动'}</span>
            </button>
            <button
              type="button"
              className="icon-action-btn"
              data-alt-tip="撤销"
              title="撤销 (Ctrl+Z)"
              onClick={() => editorRef.current?.undo()}
            >
              <Undo2 size={13} />
            </button>
            <button
              type="button"
              className="icon-action-btn"
              data-alt-tip="重做"
              title="重做 (Ctrl+Y)"
              onClick={() => editorRef.current?.redo()}
            >
              <Redo2 size={13} />
            </button>
          </div>

          {/* Merged Office Ribbon Tabs — with | divider between 文件 and 开始 */}
          <nav className="utb-tabs" id="ribbon-tabs">
            {TABS.map((t) => (
              <span key={t.id} style={{ display: 'inline-flex', alignItems: 'center' }}>
                <button
                  type="button"
                  className={`ribbon-tab${t.isFile ? ' file-tab' : ''}${activeTab === t.id ? ' active' : ''}`}
                  onClick={() => setActiveTab(t.id)}
                >
                  {t.label}
                </button>
                {t.isFile && <span className="utb-tab-sep" />}
              </span>
            ))}
          </nav>
        </div>

        <div className="utb-drag-spacer" />

        {/* Compact Command Palette & Page Jump (Alt+Q / Ctrl+Shift+P) */}
        <div className="utb-center-search">
          <div className="search-input-wrap">
            <Search size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            <input
              ref={searchInputRef}
              id="global-search-input"
              type="text"
              placeholder="搜页面或命令..."
              autoComplete="off"
              value={searchQuery}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
            />
            <span className="search-kbd">Alt+Q</span>
          </div>
          {searchOpen && (pageHits.length > 0 || cmdHits.length > 0) && (
            <div id="global-search-results" className="open">
              {cmdHits.length > 0 && (
                <>
                  <div className="gs-section-title">快捷命令</div>
                  {cmdHits.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className="search-result-item"
                      onClick={() => {
                        c.run();
                        setSearchOpen(false);
                        setSearchQuery('');
                      }}
                    >
                      <span>{c.label}</span>
                    </button>
                  ))}
                </>
              )}
              {pageHits.length > 0 && (
                <>
                  <div className="gs-section-title">文档集页面</div>
                  {pageHits.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="search-result-item"
                      onClick={() => {
                        void selectPageById(p.id);
                        setSearchOpen(false);
                        setSearchQuery('');
                      }}
                    >
                      <strong>{p.title}</strong>
                      <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{p.path}</span>
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>

        {/* Right: VS Code Quick Layout Controls + Export + Native Win11 Window Controls */}
        <div className="utb-right">
          <div className="utb-quick-group">
            <button
              type="button"
              className={`icon-action-btn${leftSidebarVisible ? ' active' : ''}`}
              data-alt-tip="导航"
              title="切换左侧导航栏"
              onClick={() => toggleLeftSidebar()}
            >
              <PanelLeft size={14} />
            </button>
            <button
              type="button"
              className={`icon-action-btn${rightPanelVisible ? ' active' : ''}`}
              data-alt-tip="旁路"
              title="切换右侧旁路栏（批注/图库/反链）"
              onClick={() => toggleRightPanel()}
            >
              <PanelRight size={14} />
            </button>
            <button
              type="button"
              className="icon-action-btn"
              data-alt-tip="速记"
              title="唤起快速笔记小窗 (Alt+Shift+N)"
              onClick={() => void bridge.openQuickNoteWindow()}
            >
              <Zap size={14} />
            </button>
            <button
              type="button"
              className="icon-action-btn"
              data-alt-tip="护眼"
              title="轮换外观：浅色 / 护眼绿 / 暖纸 / 暗黑"
              onClick={cycleAppearance}
            >
              <Leaf size={16} />
            </button>
            <button
              type="button"
              className="icon-action-btn"
              data-alt-tip="缩放"
              title="显示与多域 DPI / 图标缩放设置"
              onClick={() => openBackstage('display')}
            >
              <SlidersHorizontal size={16} />
            </button>
          </div>

          <button
            type="button"
            className="utb-export-btn"
            title="导出归档分发包 (*.mdset.zip)"
            onClick={() => setExportModalOpen(true)}
          >
            <Package size={15} />
            <span>导出</span>
          </button>
        </div>
      </header>

      {/* [2] 3-Mode Floating Rounded Office Ribbon Card */}
      <RibbonBar
        editorRef={editorRef}
        onTriggerImageUpload={() => hiddenImageInputRef.current?.click()}
        onOpenDrawingBoard={() => setDrawingBoardOpen(true)}
        onPromptAddComment={() => handlePromptComment()}
        onStepComment={handleStepComment}
      />

      {/* [3] Main Workspace */}
      <main id="workspace">
        <LeftSidebar onSelectHeadingIndex={(idx) => editorRef.current?.scrollToHeadingIndex(idx)} />

        <section id="canvas-container">
          {/* IDE Document Breadcrumb Strip (28px, replaces static placeholder text) */}
          <div id="doc-breadcrumb">
            <div className="bc-path">
              <span className="bc-seg-root" title="打开工作区后台" onClick={() => openBackstage('home')}>
                {manifest?.title ?? 'MDSet Studio'}
              </span>
              <span>/</span>
              <span className="bc-seg-file" title={activePagePath || ''}>
                {activePagePath || '未选择页面'}
              </span>
              {isReadOnlyPreview && (
                <span style={{ color: 'var(--brand-primary)', fontWeight: 600 }}>[只读预览]</span>
              )}
              {isDirty && !isReadOnlyPreview && (
                <span style={{ color: '#D97706', fontSize: 11 }}>● 未保存</span>
              )}
            </div>

            <div className="bc-actions">
              <button
                type="button"
                className="bc-btn"
                title="在资源管理器中打开文件所在目录"
                onClick={() => void handleRevealCurrentFile()}
              >
                <FolderOpen size={13} />
                <span>所在目录</span>
              </button>
              <button
                type="button"
                className="bc-btn"
                data-alt-tip="外编"
                title="使用系统默认外部编辑器打开当前 .md"
                onClick={() => void handleOpenExternal()}
              >
                <ExternalLink size={12} />
              </button>
              <button
                type="button"
                className="bc-btn"
                data-alt-tip="路径"
                title="复制项目相对路径（Shift+点击复制绝对路径）"
                onClick={(e) => void handleCopyPath(e.shiftKey)}
              >
                <Copy size={12} />
              </button>
              <button
                type="button"
                className="bc-btn"
                data-alt-tip="整理"
                title="一键规范格式化 Markdown"
                onClick={formatCurrentMarkdown}
              >
                <Wand2 size={12} />
              </button>
            </div>
          </div>

          {/* Read-only Preview Banner (Blue) */}
          {isReadOnlyPreview && (
            <div id="readonly-banner" className="context-banner info visible">
              <div className="banner-left">
                <Eye size={15} />
                <span>
                  当前正以 <strong>只读预览模式</strong> 打开临时归档包{' '}
                  <code>{previewSourceArchive || 'archive.mdset.zip'}</code>（不可直接修改）
                </span>
              </div>
              <div className="banner-actions">
                <button
                  type="button"
                  className="banner-btn solid"
                  onClick={() => setRestoreModalOpen(true)}
                >
                  恢复到本地工作目录并编辑
                </button>
              </div>
            </div>
          )}

          {/* External File Conflict Banner (Amber) */}
          {externalConflict && (
            <div id="conflict-banner" className="context-banner warn visible">
              <div className="banner-left">
                <AlertTriangle size={15} />
                <span>
                  磁盘文件 <code>{externalConflict.relativePath}</code> 已被外部编辑器修改，且当前页存在未保存内容。
                </span>
              </div>
              <div className="banner-actions">
                <button type="button" className="banner-btn solid" onClick={resolveExternalConflictUseDisk}>
                  加载磁盘新版
                </button>
                <button type="button" className="banner-btn" onClick={() => void resolveExternalConflictKeepMine()}>
                  保留我的修改
                </button>
                <button type="button" className="banner-btn" onClick={() => setDiffModalOpen(true)}>
                  查看 Diff
                </button>
              </div>
            </div>
          )}

          {/* Chrome-style Floating Find & Replace Popup (Ctrl+F / Ctrl+H, zero layout push!) */}
          {findBarOpen && (
            <div className="chrome-find-popup">
              <div className="chrome-find-row">
                <button
                  type="button"
                  className="mini-icon-btn"
                  title={replaceExpanded ? '收起替换栏' : '展开替换栏 (Ctrl+H)'}
                  onClick={() => setReplaceExpanded((v) => !v)}
                >
                  {replaceExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
                <input
                  ref={findInputRef}
                  className="find-input"
                  style={{ flex: 1 }}
                  placeholder="查找本页文本..."
                  value={findText}
                  onChange={(e) => setFindText(e.target.value)}
                />
                <span className="chrome-find-count">
                  {findText ? `${findMatchCount} 处` : '0/0'}
                </span>
                <button type="button" className="mini-icon-btn" title="关闭 (Esc)" onClick={() => setFindBarOpen(false)}>
                  <X size={14} />
                </button>
              </div>
              {replaceExpanded && (
                <div className="chrome-find-row" style={{ paddingLeft: 26 }}>
                  <input
                    className="find-input"
                    style={{ flex: 1 }}
                    placeholder="替换为..."
                    value={replaceText}
                    onChange={(e) => setReplaceText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleReplaceOne();
                    }}
                  />
                  <button
                    type="button"
                    className="r-btn r-btn-sm"
                    style={{ border: '1px solid var(--border-subtle)' }}
                    onClick={handleReplaceOne}
                  >
                    替换
                  </button>
                  <button
                    type="button"
                    className="r-btn r-btn-sm"
                    style={{ border: '1px solid var(--border-subtle)' }}
                    onClick={handleReplaceAll}
                  >
                    全部
                  </button>
                </div>
              )}
            </div>
          )}

          <div id="canvas-scroll">
            <div
              id="paper-host"
              className={`width-${manifest?.layoutWidth ?? 'standard'}`}
              style={{
                transform: zoomPercent === 100 ? undefined : `scale(${zoomPercent / 100})`,
                transformOrigin: 'top center',
              }}
            >
              <div id="editor-panes" className={`mode-${viewMode}`}>
                {(viewMode === 'source' || viewMode === 'split') && (
                  <div id="source-pane" style={{ display: 'block' }}>
                    <SourceCodeEditor
                      value={currentMarkdown}
                      readOnly={isReadOnlyPreview}
                      onChange={updateMarkdownFromSource}
                      onNavigateLink={handleNavigateLink}
                    />
                  </div>
                )}

                {(viewMode === 'wysiwyg' || viewMode === 'split') && (
                  <div id="wysiwyg-pane" style={{ display: 'block' }}>
                    <WysiwygEditor
                      ref={editorRef}
                      markdown={currentMarkdown}
                      reloadToken={editorReloadToken}
                      lastEditOrigin={lastEditOrigin}
                      readOnly={isReadOnlyPreview}
                      comments={comments}
                      activeThreadId={activeThreadId}
                      workspacePages={flatPages}
                      resolveAssetUrl={resolveAssetPreviewUrl}
                      onChangeMarkdown={updateMarkdownFromWysiwyg}
                      onUploadImageFile={handleUploadImageFile}
                      onTriggerImageUpload={() => hiddenImageInputRef.current?.click()}
                      onSelectCommentAnchor={(anchor) => handlePromptComment(anchor)}
                      onClickThread={handleClickThread}
                      onOrphanedIdsChange={setOrphanedThreadIds}
                      onNavigateLink={handleNavigateLink}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        <RightSidecarPanel
          onFocusThread={handleFocusThreadFromCard}
          onInsertAssetImage={(relPath, previewUrl, fileName) => {
            editorRef.current?.insertImage(`../${relPath}`, previewUrl, fileName.replace(/\.[^.]+$/, ''));
            showToast(`已插入托管图片 ${fileName}`);
          }}
        />
      </main>

      {/* [4] VS Code Enhanced Bottom Utility Bar (28px, super-frequent 1-click actions!) */}
      <footer id="statusbar">
        <div className="sb-group">
          <button
            type="button"
            className={`sb-icon-btn${leftSidebarVisible && leftSidebarTab === 'tree' ? ' active' : ''}`}
            data-alt-tip="导航"
            data-alt-pos="top"
            title="一键切换左侧页面导航栏"
            onClick={() => toggleLeftSidebar('tree')}
          >
            <PanelLeft size={13} />
          </button>
          <button
            type="button"
            className={`sb-icon-btn${leftSidebarVisible && leftSidebarTab === 'outline' ? ' active' : ''}`}
            data-alt-tip="大纲"
            data-alt-pos="top"
            title="一键切换当前页大纲"
            onClick={() => toggleLeftSidebar('outline')}
          >
            <ListTree size={13} />
          </button>
          <button
            type="button"
            className="sb-icon-btn"
            data-alt-tip="目录"
            data-alt-pos="top"
            title="打开当前文件所在目录"
            onClick={() => void handleRevealCurrentFile()}
          >
            <FolderOpen size={13} />
          </button>

          <span className="sb-sep" />

          <span>{activeIndex >= 0 ? `${activeIndex + 1}/${flatPages.length} 页` : '未归档'}</span>
          <span>·</span>
          <span>{wordCount} 字 · 约 {readMinutes} 分钟</span>
          <span>·</span>
          <span style={{ color: 'var(--text-muted)' }}>UTF-8</span>

          <span className="sb-sep" />

          <button
            type="button"
            className="sb-icon-btn"
            data-alt-tip="监听"
            data-alt-pos="top"
            title="磁盘监听正常"
            onClick={() => {
              if (bridge instanceof MockWorkspaceBridge && activePagePath) {
                bridge.savePage(activePagePath, `${currentMarkdown}\n\n> [外部编辑器测试注入]\n`);
                bridge.emitMockExternalChange(activePagePath);
              }
            }}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: 'var(--success)',
                display: 'inline-block',
              }}
            />
            <span>监听</span>
          </button>
        </div>

        <div className="sb-group">
          <button
            type="button"
            className={`sb-icon-btn${rightPanelVisible && rightPanelTab === 'comments' ? ' active' : ''}`}
            data-alt-tip="批注"
            data-alt-pos="top"
            title="一键切换右侧旁路批注栏"
            onClick={() => toggleRightPanel('comments')}
          >
            <MessageSquareText size={13} />
            <span>{unresolvedCount}</span>
          </button>
          <button
            type="button"
            className={`sb-icon-btn${rightPanelVisible && rightPanelTab === 'assets' ? ' active' : ''}`}
            data-alt-tip="图库"
            data-alt-pos="top"
            title="一键打开本地资源图库与健康体检"
            onClick={() => toggleRightPanel('assets')}
          >
            <Images size={13} />
          </button>
          <button
            type="button"
            className={`sb-icon-btn${rightPanelVisible && rightPanelTab === 'backlinks' ? ' active' : ''}`}
            data-alt-tip="反链"
            data-alt-pos="top"
            title="查看引用当前页的反向链接"
            onClick={() => toggleRightPanel('backlinks')}
          >
            <Link2 size={13} />
            {backlinks.length > 0 && <span>{backlinks.length}</span>}
          </button>

          <span className="sb-sep" />

          <div style={{ display: 'inline-flex', gap: 2 }}>
            <button
              type="button"
              className={`sb-icon-btn${viewMode === 'wysiwyg' ? ' active' : ''}`}
              data-alt-tip="所见"
              data-alt-pos="top"
              title="所见即所得"
              onClick={() => setViewMode('wysiwyg')}
            >
              <Eye size={13} />
            </button>
            <button
              type="button"
              className={`sb-icon-btn${viewMode === 'source' ? ' active' : ''}`}
              data-alt-tip="源码"
              data-alt-pos="top"
              title="纯 Markdown 源码"
              onClick={() => setViewMode('source')}
            >
              <FileCode2 size={13} />
            </button>
            <button
              type="button"
              className={`sb-icon-btn${viewMode === 'split' ? ' active' : ''}`}
              data-alt-tip="分栏"
              data-alt-pos="top"
              title="左右分栏实时对照"
              onClick={() => setViewMode('split')}
            >
              <Columns2 size={13} />
            </button>
          </div>

          <span className="sb-sep" />

          <button
            type="button"
            className="sb-icon-btn"
            data-alt-tip="栏宽"
            data-alt-pos="top"
            title="切换画布栏宽"
            onClick={cycleWidth}
          >
            {WIDTH_LABELS[manifest?.layoutWidth ?? 'standard']}
          </button>

          <button type="button" className="sb-icon-btn" onClick={() => setZoomPercent(zoomPercent - 5)}>−</button>
          <input
            className="zoom-slider"
            type="range"
            min={75}
            max={150}
            step={5}
            value={zoomPercent}
            onChange={(e) => setZoomPercent(Number(e.target.value))}
          />
          <button type="button" className="sb-icon-btn" onClick={() => setZoomPercent(zoomPercent + 5)}>+</button>
          <button type="button" className="sb-icon-btn" onClick={() => setZoomPercent(100)}>{zoomPercent}%</button>

          <span className="sb-sep" />

          <button
            type="button"
            className={`sb-icon-btn${focusMode ? ' active' : ''}`}
            data-alt-tip={focusMode ? '退专注' : '专注'}
            data-alt-pos="top"
            title={focusMode ? '退出沉浸专注模式 (Esc)' : '进入沉浸专注模式'}
            onClick={() => setFocusMode(!focusMode)}
          >
            {focusMode ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>

          <button
            type="button"
            data-quick-params-btn="true"
            className={`sb-icon-btn${quickParamsOpen ? ' active' : ''}`}
            data-alt-tip="参数"
            data-alt-pos="top"
            title="快捷常用参数面板 (按 F1 键唤起)"
            onClick={() => setQuickParamsOpen((v) => !v)}
          >
            <SlidersHorizontal size={12} />
            <span>F1</span>
          </button>

          <button
            type="button"
            data-keep-alt-toggle="true"
            className={`sb-icon-btn${altTipsVisible ? ' active' : ''}`}
            data-alt-tip="提示"
            data-alt-pos="top"
            title="轻按 Alt 键切换全界面小图标 2~3 字功能微标签"
            onClick={toggleAltTips}
          >
            <HelpCircle size={12} />
            <span>Alt</span>
          </button>
        </div>
      </footer>

      {/* F1 Key Quick Parameters Floating Panel */}
      {quickParamsOpen && (
        <div className="quick-params-popup">
          <div className="qp-hdr">
            <strong>快捷常用参数 (F1)</strong>
            <button type="button" className="mini-icon-btn" onClick={() => setQuickParamsOpen(false)}>
              <X size={13} />
            </button>
          </div>

          <div className="qp-section">
            <div className="qp-label">外观模式</div>
            <div className="qp-btn-row">
              {([['light', '浅色'], ['eyecare', '护眼绿'], ['sepia', '暖纸'], ['dark', '暗黑']] as const).map(([id, lbl]) => (
                <button key={id} type="button" className={`r-btn r-btn-sm${appearance === id ? ' active' : ''}`} onClick={() => setAppearance(id)}>
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="qp-section">
            <div className="qp-label">全局样式主题</div>
            <div className="qp-btn-row">
              {([['modern', '现代'], ['academic', '学术'], ['tech', '技术'], ['dark', '极客']] as const).map(([id, lbl]) => (
                <button key={id} type="button" className={`r-btn r-btn-sm${manifest?.theme === id ? ' active' : ''}`} onClick={() => void setDocTheme(id)}>
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="qp-section">
            <div className="qp-label">栏宽与编辑模式</div>
            <div className="qp-btn-row">
              {([['narrow', '窄栏'], ['standard', '标准'], ['full', '全宽']] as const).map(([id, lbl]) => (
                <button key={id} type="button" className={`r-btn r-btn-sm${manifest?.layoutWidth === id ? ' active' : ''}`} onClick={() => void setLayoutWidth(id)}>
                  {lbl}
                </button>
              ))}
              {([['wysiwyg', '所见'], ['source', '源码'], ['split', '分栏']] as const).map(([id, lbl]) => (
                <button key={id} type="button" className={`r-btn r-btn-sm${viewMode === id ? ' active' : ''}`} onClick={() => setViewMode(id)}>
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="qp-section">
            <div className="qp-label">小图标尺寸：{uiScaleConfig.iconSize}px</div>
            <input
              type="range"
              min={14}
              max={22}
              step={1}
              value={uiScaleConfig.iconSize}
              onChange={(e) => updateUiScale({ iconSize: Number(e.target.value) })}
            />
          </div>

          <div className="qp-section">
            <div className="qp-label">正文基准字号：{uiScaleConfig.editorFontSize}px</div>
            <input
              type="range"
              min={13}
              max={22}
              step={0.5}
              value={uiScaleConfig.editorFontSize}
              onChange={(e) => updateUiScale({ editorFontSize: Number(e.target.value) })}
            />
          </div>

          <div className="qp-section">
            <div className="qp-btn-row">
              <button type="button" className={`r-btn r-btn-sm${autoSaveEnabled ? ' active' : ''}`} onClick={toggleAutoSave}>
                自动保存
              </button>
              <button type="button" className={`r-btn r-btn-sm${ribbonMode === 'compact' ? ' active' : ''}`} onClick={toggleRibbonMode}>
                单行功能区
              </button>
              <button type="button" className={`r-btn r-btn-sm${paragraphIndent ? ' active' : ''}`} onClick={toggleParagraphIndent}>
                首行缩进
              </button>
              <button type="button" className={`r-btn r-btn-sm${altTipsVisible ? ' active' : ''}`} onClick={toggleAltTips}>
                Alt 提示
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hidden File Input for Local Image Hosting */}
      <input
        ref={hiddenImageInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          const uploaded = await handleUploadImageFile(file);
          if (uploaded) {
            editorRef.current?.insertImage(uploaded.mdSrc, uploaded.previewUrl, file.name);
          }
        }}
      />

      <DrawingBoardModal
        open={drawingBoardOpen}
        onClose={() => setDrawingBoardOpen(false)}
        onInsertPng={async (file, alt) => {
          const uploaded = await handleUploadImageFile(file);
          if (uploaded) {
            editorRef.current?.insertImage(uploaded.mdSrc, uploaded.previewUrl, alt);
          }
        }}
      />

      <BackstageAndModals />

      {toastMessage && (
        <div id="toast-host">
          <div className="toast">{toastMessage}</div>
        </div>
      )}
    </div>
  );
}
