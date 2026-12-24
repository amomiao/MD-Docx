import {
  ArchiveRestore,
  ArrowLeft,
  BookOpen,
  FolderOpen,
  HeartPulse,
  Package,
  PlusCircle,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { getWorkspaceBridge } from '../bridge/webViewBridge';
import { type ExportScope, getExporter, listExporters } from '../export/exportRegistry';
import { countMarkdownWords, findPageById, flattenPages, useStudioStore } from '../stores/useStudioStore';

export function BackstageAndModals() {
  const {
    rootDir,
    manifest,
    activePageId,
    activePagePath,
    healthReport,
    desktopSettings,
    dataRootInfo,
    autoStart,
    uiScaleConfig,
    backstageOpen,
    backstageView,
    diffModalOpen,
    statsModalOpen,
    externalConflict,
    currentMarkdown,
    openBackstage,
    closeBackstage,
    updateUiScale,
    resetUiScale,
    changeDataRootDir,
    resetDataRootDir,
    removeRecentWorkspace,
    setExportModalOpen,
    setRestoreModalOpen,
    setDiffModalOpen,
    setStatsModalOpen,
    applyOpenedWorkspace,
    initWorkspace,
    refreshHealth,
    cleanOrphanAssets,
    resolveExternalConflictUseDisk,
    resolveExternalConflictKeepMine,
    showToast,
  } = useStudioStore();

  // Export modal state (driven by pluggable IWorkspaceExporter registry)
  const exporters = useMemo(() => listExporters(), []);
  const [exportFormatId, setExportFormatId] = useState<string>('mdset-zip');
  const [exportScope, setExportScope] = useState<ExportScope>('workspace');
  const [exportPath, setExportPath] = useState('');
  const [excludeOrphans, setExcludeOrphans] = useState(true);
  const [encryptEnabled, setEncryptEnabled] = useState(false);
  const [exportPassword, setExportPassword] = useState('');
  const [includeMergedToc, setIncludeMergedToc] = useState(true);
  const [pngScale, setPngScale] = useState<1 | 2>(2);
  const [exportingBusy, setExportingBusy] = useState(false);

  const selectedExporter = useMemo(
    () => getExporter(exportFormatId) ?? exporters[0],
    [exportFormatId, exporters]
  );

  // Restore modal state
  const [restoreArchivePath, setRestoreArchivePath] = useState('');
  const [restoreParentDir, setRestoreParentDir] = useState('');
  const [restorePassword, setRestorePassword] = useState('');
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [shakeBox, setShakeBox] = useState(false);

  // Desktop settings local state
  const [closeToTray, setCloseToTray] = useState(desktopSettings?.closeToTray ?? true);
  const [autoStartFlag, setAutoStartFlag] = useState(autoStart);
  const [dataRootDraft, setDataRootDraft] = useState(dataRootInfo?.dataRootDir ?? '');
  const [migrateDataOnMove, setMigrateDataOnMove] = useState(true);

  // Unity Hub Recent Workspaces filter & favorites state
  const [recentQuery, setRecentQuery] = useState('');
  const [recentFilter, setRecentFilter] = useState<'all' | 'starred'>('all');
  const [recentSort, setRecentSort] = useState<'recent' | 'name'>('recent');
  const [starredPaths, setStarredPaths] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('mdset_starred_workspaces_v1');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const toggleStarPath = (path: string) => {
    setStarredPaths((prev) => {
      const exists = prev.includes(path);
      const next = exists ? prev.filter((p) => p !== path) : [...prev, path];
      try {
        window.localStorage.setItem('mdset_starred_workspaces_v1', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const filteredRecents = useMemo(() => {
    const raw = desktopSettings?.recentWorkspaces ?? [];
    const q = recentQuery.trim().toLowerCase();
    let list = raw.filter((p) => {
      if (recentFilter === 'starred' && !starredPaths.includes(p)) return false;
      if (!q) return true;
      return p.toLowerCase().includes(q);
    });
    if (recentSort === 'name') {
      list = [...list].sort((a, b) => {
        const na = a.split(/[\\/]/).pop() || a;
        const nb = b.split(/[\\/]/).pop() || b;
        return na.localeCompare(nb, 'zh-CN');
      });
    } else {
      // 星标优先置顶，其次按最近打开顺序
      list = [...list].sort((a, b) => Number(starredPaths.includes(b)) - Number(starredPaths.includes(a)));
    }
    return list;
  }, [desktopSettings?.recentWorkspaces, recentQuery, recentFilter, recentSort, starredPaths]);

  const buildDefaultExportFileName = (formatId: string, scope: ExportScope) => {
    const exp = getExporter(formatId) ?? exporters[0];
    const activeNode = manifest && activePageId ? findPageById(manifest.pages, activePageId) : null;
    const baseName =
      scope === 'current-page' && activeNode?.title
        ? activeNode.title
        : manifest?.title || 'MDSet_Docs';
    const safeBase = baseName.replace(/[\\/:*?"<>|\s]+/g, '_');
    return `${safeBase}.${exp.extension}`;
  };

  useEffect(() => {
    if (backstageOpen && (backstageView === 'transfer' || backstageView === 'export' || backstageView === 'restore') && selectedExporter) {
      void refreshHealth();
      const nextScope = selectedExporter.supportedScopes.includes(exportScope)
        ? exportScope
        : selectedExporter.supportedScopes[0];
      setExportScope(nextScope);
      setExportPath(buildDefaultExportFileName(selectedExporter.id, nextScope));
    }
  }, [backstageOpen, backstageView, manifest?.title, refreshHealth]);

  useEffect(() => {
    setCloseToTray(desktopSettings?.closeToTray ?? true);
    setAutoStartFlag(autoStart);
    if (dataRootInfo?.dataRootDir) setDataRootDraft(dataRootInfo.dataRootDir);
  }, [desktopSettings, autoStart, dataRootInfo]);

  const bridge = getWorkspaceBridge();

  const handleOpenExistingWorkspace = async () => {
    const picked = await bridge.pickMdsetFile();
    if (!picked) return;
    await initWorkspace(picked);
    closeBackstage();
    showToast('已打开工作区');
  };

  const handleCreateWorkspace = async () => {
    const folder = await bridge.pickFolder('选择新建文档集的存放目录');
    if (!folder) return;
    const title = window.prompt('请输入新文档集名称:', '我的知识手册');
    if (!title?.trim()) return;
    const created = await bridge.createWorkspace(folder, title.trim());
    await applyOpenedWorkspace(created);
    closeBackstage();
    showToast(`已创建工作区「${title.trim()}」`);
  };

  const handleSelectExportFormat = (nextId: string) => {
    const nextExp = getExporter(nextId);
    if (!nextExp) return;
    const nextScope = nextExp.supportedScopes.includes(exportScope)
      ? exportScope
      : nextExp.supportedScopes[0];
    setExportFormatId(nextId);
    setExportScope(nextScope);
    setExportPath(buildDefaultExportFileName(nextId, nextScope));
  };

  const handleConfirmExport = async () => {
    if (!selectedExporter || !manifest) return;
    if (selectedExporter.id === 'mdset-zip' && encryptEnabled && exportPassword.length < 6) {
      showToast('加密口令至少需要 6 位字符');
      return;
    }

    let targetPath = exportPath.trim() || buildDefaultExportFileName(selectedExporter.id, exportScope);
    if (bridge.isDesktopHost && !targetPath.includes('\\') && !targetPath.includes('/')) {
      const picked =
        selectedExporter.id === 'mdset-zip'
          ? await bridge.pickSaveArchive(targetPath)
          : await bridge.pickSaveFile(targetPath, selectedExporter.filterLabel, selectedExporter.extension);
      if (!picked) return;
      targetPath = picked;
      setExportPath(picked);
    }

    setExportingBusy(true);
    try {
      const activeNode = activePageId ? findPageById(manifest.pages, activePageId) : null;
      const result = await selectedExporter.export({
        bridge,
        manifest,
        activePageId,
        activePagePath,
        activePageTitle: activeNode?.title || manifest.title,
        currentMarkdown,
        targetPath,
        scope: exportScope,
        options: {
          excludeOrphanAssets: excludeOrphans,
          password: encryptEnabled ? exportPassword : undefined,
          includeToc: includeMergedToc,
          scale: pngScale,
        },
      });
      setExportModalOpen(false);
      setExportPassword('');
      showToast(result.summary);
    } catch (err: any) {
      showToast(`导出失败: ${err?.message ?? err}`);
    } finally {
      setExportingBusy(false);
    }
  };

  const triggerShakeError = (msg: string) => {
    setRestoreError(msg);
    setShakeBox(false);
    window.requestAnimationFrame(() => setShakeBox(true));
  };

  const handleRestoreAction = async (asReadOnlyPreview: boolean) => {
    setRestoreError(null);
    let zipPath = restoreArchivePath;
    if (!zipPath) {
      const picked = await bridge.pickArchiveFile();
      if (!picked) return;
      zipPath = picked;
      setRestoreArchivePath(picked);
    }

    try {
      if (asReadOnlyPreview) {
        const preview = await bridge.openArchivePreview(zipPath, restorePassword || undefined);
        await applyOpenedWorkspace(preview);
        setRestoreModalOpen(false);
        closeBackstage();
        showToast('已进入临时只读预览模式');
      } else {
        let parentDir = restoreParentDir;
        if (!parentDir) {
          const pickedDir = await bridge.pickFolder('选择恢复目标父目录（将在其下新建独立子目录）');
          if (!pickedDir) return;
          parentDir = pickedDir;
          setRestoreParentDir(pickedDir);
        }
        const res = await bridge.restoreArchive(zipPath, parentDir, restorePassword || undefined);
        await applyOpenedWorkspace(res.workspace);
        setRestoreModalOpen(false);
        closeBackstage();
        showToast('归档包已安全解密并恢复到本地目录');
      }
      setRestorePassword('');
    } catch (err: any) {
      triggerShakeError(err?.message || '口令错误，AES-256-GCM 认证失败，请重试。');
    }
  };

  const pageCount = manifest ? flattenPages(manifest.pages).length : 0;
  const wordCount = countMarkdownWords(currentMarkdown);

  return (
    <>
      {/* Backstage Overlay (File Tab) */}
      {backstageOpen && (
        <div id="backstage-overlay" className="open">
          <nav className="bs-nav">
            <button type="button" className="bs-back-btn" onClick={closeBackstage}>
              <ArrowLeft size={15} /> 返回编辑画布
            </button>
            <button type="button" className={`bs-nav-item${backstageView === 'home' ? ' active' : ''}`} onClick={() => openBackstage('home')}>
              <FolderOpen size={15} /> 工作区与最近
            </button>
            <button type="button" className={`bs-nav-item${backstageView === 'transfer' ? ' active' : ''}`} onClick={() => { openBackstage('transfer'); void refreshHealth(); }}>
              <Package size={15} /> 导入与导出
            </button>
            <button type="button" className={`bs-nav-item${backstageView === 'health' ? ' active' : ''}`} onClick={() => { openBackstage('health'); void refreshHealth(); }}>
              <HeartPulse size={15} /> 文档集健康维护
            </button>
            <button type="button" className={`bs-nav-item${backstageView === 'display' ? ' active' : ''}`} onClick={() => openBackstage('display')}>
              <SlidersHorizontal size={15} /> 显示与缩放 (DPI)
            </button>
            <button type="button" className={`bs-nav-item${backstageView === 'settings' ? ' active' : ''}`} onClick={() => openBackstage('settings')}>
              <Settings size={15} /> 工作区目录与桌面设置
            </button>
          </nav>

          <div className="bs-main">
            {backstageView === 'home' && (
              <div>
                <h2 style={{ marginBottom: 14 }}>工作区与最近文档集</h2>
                <div style={{ display: 'flex', gap: 10, marginBottom: 18, flexWrap: 'wrap' }}>
                  <button type="button" className="tb-btn primary" onClick={() => void handleCreateWorkspace()}>
                    <PlusCircle size={14} /> 新建本地文档集
                  </button>
                  <button type="button" className="tb-btn" onClick={() => void handleOpenExistingWorkspace()}>
                    <FolderOpen size={14} /> 打开已有 *.mdset
                  </button>
                  <button
                    type="button"
                    className="tb-btn"
                    onClick={async () => {
                      const qs = await bridge.openQuickStart();
                      await applyOpenedWorkspace(qs);
                      closeBackstage();
                      showToast('已打开 QuickStart 使用指南');
                    }}
                  >
                    <BookOpen size={14} /> QuickStart 使用指南
                  </button>
                  <button type="button" className="tb-btn" onClick={() => void bridge.revealInExplorer()}>
                    打开当前磁盘目录
                  </button>
                </div>

                {/* 当前打开的工作区（点击直接返回编辑画布） */}
                <div
                  className="comment-card uhub-current-card"
                  style={{ marginBottom: 18, cursor: 'pointer' }}
                  title="点击返回编辑画布 (Esc)"
                  onClick={closeBackstage}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600 }}>当前打开的工作区</span>
                    <span style={{ fontSize: 11.5, color: 'var(--brand-primary)', fontWeight: 500 }}>点击返回编辑画布 →</span>
                  </div>
                  <div style={{ marginTop: 4, fontSize: 14, fontWeight: 600 }}>{manifest?.title || '未加载工作区'}</div>
                  <div style={{ marginTop: 2, fontFamily: 'var(--code-font)', fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {rootDir || '未加载'}
                  </div>
                </div>

                {/* Unity Hub 风格最近打开的工作区列表（搜索、收藏过滤、排序、浅移除） */}
                <div className="uhub-toolbar">
                  <h3 style={{ fontSize: 13.5, margin: 0 }}>最近打开的工作区</h3>
                  <div className="uhub-controls">
                    <div className="uhub-search-wrap">
                      <Search size={13} style={{ color: 'var(--text-muted)' }} />
                      <input
                        type="text"
                        placeholder="过滤项目名或路径..."
                        value={recentQuery}
                        onChange={(e) => setRecentQuery(e.target.value)}
                      />
                    </div>
                    <button
                      type="button"
                      className={`r-btn r-btn-sm${recentFilter === 'all' ? ' active' : ''}`}
                      onClick={() => setRecentFilter('all')}
                    >
                      全部
                    </button>
                    <button
                      type="button"
                      className={`r-btn r-btn-sm${recentFilter === 'starred' ? ' active' : ''}`}
                      onClick={() => setRecentFilter('starred')}
                    >
                      已收藏 ({starredPaths.length})
                    </button>
                    <select
                      className="r-select"
                      value={recentSort}
                      onChange={(e) => setRecentSort(e.target.value as 'recent' | 'name')}
                    >
                      <option value="recent">按最近打开</option>
                      <option value="name">按名称 A-Z</option>
                    </select>
                  </div>
                </div>

                {filteredRecents.length === 0 ? (
                  <div style={{ color: 'var(--text-muted)', fontSize: 12, padding: '14px 4px' }}>
                    没有匹配的最近工作区记录
                  </div>
                ) : (
                  <div className="uhub-list">
                    {filteredRecents.map((p) => {
                      const fileName = p.split(/[\\/]/).pop()?.replace(/\.mdset$/i, '') || p;
                      const dirOnly = p.replace(/[\\/][^\\/]+$/, '');
                      const isStarred = starredPaths.includes(p);
                      return (
                        <div
                          key={p}
                          className="uhub-row"
                          onClick={() => {
                            void initWorkspace(p);
                            closeBackstage();
                          }}
                        >
                          <button
                            type="button"
                            className={`uhub-star-btn${isStarred ? ' starred' : ''}`}
                            title={isStarred ? '取消收藏' : '收藏置顶'}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleStarPath(p);
                            }}
                          >
                            <Star size={14} fill={isStarred ? 'currentColor' : 'none'} />
                          </button>

                          <div className="uhub-row-info">
                            <div className="uhub-row-title">{fileName}</div>
                            <div className="uhub-row-path" title={p}>{dirOnly}</div>
                          </div>

                          <div className="uhub-row-actions">
                            <button
                              type="button"
                              className="mini-icon-btn"
                              title="在资源管理器打开目录"
                              onClick={(e) => {
                                e.stopPropagation();
                                void bridge.openDirectory(dirOnly);
                              }}
                            >
                              <FolderOpen size={14} />
                            </button>
                            <button
                              type="button"
                              className="mini-icon-btn"
                              title="仅从最近列表移除（不删除磁盘文件）"
                              onClick={(e) => {
                                e.stopPropagation();
                                void removeRecentWorkspace(p);
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {backstageView === 'health' && (
              <div>
                <h2 style={{ marginBottom: 14 }}>文档集健康维护</h2>
                <div className="stat-row" style={{ maxWidth: 520, marginBottom: 16 }}>
                  <div className="stat-tile"><div className="stat-tile-val">{healthReport?.totalPages ?? pageCount}</div><div className="stat-tile-lbl">总页面数</div></div>
                  <div className="stat-tile"><div className="stat-tile-val">{healthReport?.totalAssets ?? 0}</div><div className="stat-tile-lbl">托管图片数</div></div>
                  <div className="stat-tile"><div className="stat-tile-val" style={{ color: 'var(--danger)' }}>{healthReport?.orphanAssets.length ?? 0}</div><div className="stat-tile-lbl">未引用孤儿图</div></div>
                </div>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button type="button" className="tb-btn primary" onClick={() => void cleanOrphanAssets()}>
                    清理全部孤儿图片
                  </button>
                  <button type="button" className="tb-btn" onClick={() => void bridge.revealInExplorer()}>
                    在资源管理器打开工作区
                  </button>
                </div>
              </div>
            )}

            {backstageView === 'display' && (
              <div style={{ maxWidth: 580, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h2>显示与多域独立缩放 (DPI)</h2>
                  <button type="button" className="tb-btn" onClick={resetUiScale}>
                    <RotateCcw size={13} /> 恢复推荐默认
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="tb-btn"
                    onClick={() => updateUiScale({ uiScale: 95, iconSize: 15, ribbonScale: 95, sidebarFontSize: 12, editorFontSize: 15 })}
                  >
                    1080p 紧凑
                  </button>
                  <button
                    type="button"
                    className="tb-btn primary"
                    onClick={() => updateUiScale({ uiScale: 100, iconSize: 16, ribbonScale: 100, sidebarFontSize: 12.5, editorFontSize: 15.5 })}
                  >
                    2K 推荐（大图标 + 均衡功能区）
                  </button>
                  <button
                    type="button"
                    className="tb-btn"
                    onClick={() => updateUiScale({ uiScale: 112, iconSize: 19, ribbonScale: 108, sidebarFontSize: 14, editorFontSize: 17 })}
                  >
                    高分屏 / 4K 舒适
                  </button>
                </div>

                <div className="scale-domain-row">
                  <div className="scale-domain-hdr">
                    <strong>1. 小图标尺寸域（顶栏 / 功能区小图标 / 面包屑 / 底部效用栏）</strong>
                    <span className="scale-domain-val">{uiScaleConfig.iconSize} px</span>
                  </div>
                  <input
                    type="range"
                    min={14}
                    max={22}
                    step={1}
                    value={uiScaleConfig.iconSize}
                    onChange={(e) => updateUiScale({ iconSize: Number(e.target.value) })}
                  />
                  <div className="scale-domain-desc">独立放大或缩小工具图标与点击热区，不强制拉大功能区整体高度。</div>
                </div>

                <div className="scale-domain-row">
                  <div className="scale-domain-hdr">
                    <strong>2. 功能区 Ribbon 缩放域</strong>
                    <span className="scale-domain-val">{uiScaleConfig.ribbonScale}%</span>
                  </div>
                  <input
                    type="range"
                    min={85}
                    max={125}
                    step={5}
                    value={uiScaleConfig.ribbonScale}
                    onChange={(e) => updateUiScale({ ribbonScale: Number(e.target.value) })}
                  />
                  <div className="scale-domain-desc">独立控制功能区卡片高度、样式卡与分组文字大小（默认 100%）。</div>
                </div>

                <div className="scale-domain-row">
                  <div className="scale-domain-hdr">
                    <strong>3. 全局界面文字与密度缩放域 (DPI)</strong>
                    <span className="scale-domain-val">{uiScaleConfig.uiScale}%</span>
                  </div>
                  <input
                    type="range"
                    min={85}
                    max={135}
                    step={5}
                    value={uiScaleConfig.uiScale}
                    onChange={(e) => updateUiScale({ uiScale: Number(e.target.value) })}
                  />
                  <div className="scale-domain-desc">控制顶栏页签、搜索框、面包屑与底部状态栏的整体 DPI 密度。</div>
                </div>

                <div className="scale-domain-row">
                  <div className="scale-domain-hdr">
                    <strong>4. 左右侧边栏字号域（页面树 / 大纲 / 批注 / 图库）</strong>
                    <span className="scale-domain-val">{uiScaleConfig.sidebarFontSize} px</span>
                  </div>
                  <input
                    type="range"
                    min={11}
                    max={16}
                    step={0.5}
                    value={uiScaleConfig.sidebarFontSize}
                    onChange={(e) => updateUiScale({ sidebarFontSize: Number(e.target.value) })}
                  />
                  <div className="scale-domain-desc">独立调整导航树与批注面板的阅读字号。</div>
                </div>

                <div className="scale-domain-row">
                  <div className="scale-domain-hdr">
                    <strong>5. 正文画布基准字号域（WYSIWYG 与源码编辑器）</strong>
                    <span className="scale-domain-val">{uiScaleConfig.editorFontSize} px</span>
                  </div>
                  <input
                    type="range"
                    min={13}
                    max={22}
                    step={0.5}
                    value={uiScaleConfig.editorFontSize}
                    onChange={(e) => updateUiScale({ editorFontSize: Number(e.target.value) })}
                  />
                  <div className="scale-domain-desc">独立控制写作正文基准字号，与底部画布缩放滑块解耦。</div>
                </div>
              </div>
            )}

            {backstageView === 'settings' && (
              <div style={{ maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 16 }}>
                <h2>工作区目录与桌面宿主设置</h2>

                {/* 增量数据与缓存分离面板 */}
                <div className="comment-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 13 }}>工作区与配置缓存根目录（与 APP 本体分离）</strong>
                    <button
                      type="button"
                      className="r-btn r-btn-sm"
                      onClick={async () => {
                        try {
                          await resetDataRootDir(migrateDataOnMove);
                        } catch (err: any) {
                          showToast(`重置失败: ${err?.message ?? err}`);
                        }
                      }}
                    >
                      <RotateCcw size={12} /> 恢复默认
                    </button>
                  </div>

                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                    所有配置文件（<code>config/</code>）、浏览器与预览缓存（<code>cache/</code>）以及默认速记库与工作区（<code>workspaces/</code>）均集中存放于此目录，与程序安装目录完全分离，便于覆盖升级与备份同步。
                  </div>

                  <div className="form-field">
                    <label>当前工作区数据根目录</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        className="form-input"
                        style={{ flex: 1, fontFamily: 'var(--code-font)', fontSize: 12 }}
                        value={dataRootDraft}
                        onChange={(e) => setDataRootDraft(e.target.value)}
                      />
                      <button
                        type="button"
                        className="tb-btn"
                        onClick={async () => {
                          const picked = await bridge.pickFolder('选择工作区与配置缓存根目录（勿选在 APP 安装目录内）');
                          if (!picked) return;
                          setDataRootDraft(picked);
                          try {
                            await changeDataRootDir(picked, migrateDataOnMove);
                          } catch (err: any) {
                            showToast(`设置失败: ${err?.message ?? err}`);
                          }
                        }}
                      >
                        浏览更改...
                      </button>
                      <button
                        type="button"
                        className="tb-btn"
                        onClick={() => {
                          if (dataRootInfo?.dataRootDir) void bridge.openDirectory(dataRootInfo.dataRootDir);
                        }}
                      >
                        <FolderOpen size={13} /> 打开
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12 }}>
                      <input
                        type="checkbox"
                        checked={migrateDataOnMove}
                        onChange={(e) => setMigrateDataOnMove(e.target.checked)}
                      />
                      <span>更改目录时自动迁移现有配置与默认速记库（config / workspaces）</span>
                    </label>
                    <button
                      type="button"
                      className="tb-btn primary"
                      onClick={async () => {
                        if (!dataRootDraft.trim()) return;
                        try {
                          await changeDataRootDir(dataRootDraft.trim(), migrateDataOnMove);
                        } catch (err: any) {
                          showToast(`保存失败: ${err?.message ?? err}`);
                        }
                      }}
                    >
                      应用目录
                    </button>
                  </div>

                  {dataRootInfo && (
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', background: 'var(--bg-subtle-fill)', padding: '8px 10px', borderRadius: 5, border: '1px solid var(--border-subtle)', fontFamily: 'var(--code-font)', lineHeight: 1.7 }}>
                      <div>配置目录: {dataRootInfo.configDir}</div>
                      <div>缓存目录: {dataRootInfo.cacheDir}</div>
                      <div>默认工作区: {dataRootInfo.workspacesDir}</div>
                      <div style={{ color: 'var(--text-muted)' }}>APP 本体（只读发布目录）: {dataRootInfo.appBinaryDir}</div>
                    </div>
                  )}

                  {dataRootInfo?.restartRequiredForCache && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '8px 10px', borderRadius: 6, background: 'var(--banner-warn-bg)', border: '1px solid var(--banner-warn-border)', color: 'var(--banner-warn-text)', fontSize: 12 }}>
                      <span>配置与速记库已即时切换；WebView2 运行时缓存将在重启应用后生效。</span>
                      <button type="button" className="tb-btn primary" onClick={() => void bridge.restartApp()}>
                        立即重启生效
                      </button>
                    </div>
                  )}
                </div>

                {/* 托盘与热键卡片 */}
                <div className="comment-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <strong style={{ fontSize: 13 }}>系统托盘与全局热键</strong>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={closeToTray}
                      onChange={(e) => setCloseToTray(e.target.checked)}
                    />
                    <span>关闭主窗口时默认缩入系统托盘隐藏图标区（不退出进程）</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={autoStartFlag}
                      onChange={(e) => setAutoStartFlag(e.target.checked)}
                    />
                    <span>开机自动静默驻留托盘（写入当前用户 Run 注册表）</span>
                  </label>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    全局速记小窗热键：<code>{desktopSettings?.quickNoteHotKeyLabel ?? 'Alt+Shift+N'}</code>
                  </div>
                  <div>
                    <button
                      type="button"
                      className="tb-btn primary"
                      onClick={async () => {
                        await bridge.saveDesktopSettings({ closeToTray, autoStart: autoStartFlag });
                        showToast('桌面托盘设置已保存');
                      }}
                    >
                      保存托盘设置
                    </button>
                  </div>
                </div>
              </div>
            )}

            {backstageView === 'transfer' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 780 }}>
                <h2 style={{ marginBottom: 2 }}>导入与导出</h2>

                {/* 导出文档集卡片 */}
                {selectedExporter && (
                  <div className="comment-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <strong style={{ fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Package size={15} /> 导出文档集（多格式可扩展）
                      </strong>
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        当前工作区：{manifest?.title || '未命名'}
                      </span>
                    </div>

                    <div className="form-field">
                      <label>选择导出格式</label>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                        {exporters.map((exp) => {
                          const active = exp.id === selectedExporter.id;
                          return (
                            <button
                              key={exp.id}
                              type="button"
                              className={`r-btn${active ? ' active' : ''}`}
                              style={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'flex-start',
                                gap: 3,
                                padding: '9px 10px',
                                height: 'auto',
                                textAlign: 'left',
                                border: active ? '1.5px solid var(--brand-primary)' : '1px solid var(--border-subtle)',
                              }}
                              onClick={() => handleSelectExportFormat(exp.id)}
                            >
                              <strong style={{ fontSize: 12.5 }}>{exp.label}</strong>
                              <span style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--code-font)' }}>
                                *.{exp.extension}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      <div style={{ marginTop: 6, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                        {selectedExporter.description}
                      </div>
                    </div>

                    {selectedExporter.id === 'mdset-zip' && (
                      <div className="stat-row">
                        <div className="stat-tile"><div className="stat-tile-val">{pageCount}</div><div className="stat-tile-lbl">正式页面 (.md)</div></div>
                        <div className="stat-tile"><div className="stat-tile-val">{Math.max(0, (healthReport?.totalAssets ?? 0) - (healthReport?.orphanAssets.length ?? 0))}</div><div className="stat-tile-lbl">有效托管图片</div></div>
                        <div className="stat-tile"><div className="stat-tile-val" style={{ color: 'var(--danger)' }}>{healthReport?.orphanAssets.length ?? 0}</div><div className="stat-tile-lbl">孤儿图片</div></div>
                      </div>
                    )}

                    {selectedExporter.supportedScopes.length > 1 && (
                      <div className="form-field">
                        <label>导出范围</label>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            type="button"
                            className={`r-btn r-btn-sm${exportScope === 'workspace' ? ' active' : ''}`}
                            onClick={() => {
                              setExportScope('workspace');
                              setExportPath(buildDefaultExportFileName(selectedExporter.id, 'workspace'));
                            }}
                          >
                            整套文档集合并 ({pageCount} 页)
                          </button>
                          <button
                            type="button"
                            className={`r-btn r-btn-sm${exportScope === 'current-page' ? ' active' : ''}`}
                            onClick={() => {
                              setExportScope('current-page');
                              setExportPath(buildDefaultExportFileName(selectedExporter.id, 'current-page'));
                            }}
                          >
                            仅导出当前页
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="form-field">
                      <label>输出文件路径</label>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input className="form-input" style={{ flex: 1 }} value={exportPath} onChange={(e) => setExportPath(e.target.value)} />
                        <button
                          type="button"
                          className="tb-btn"
                          onClick={async () => {
                            const defName = exportPath || buildDefaultExportFileName(selectedExporter.id, exportScope);
                            const picked =
                              selectedExporter.id === 'mdset-zip'
                                ? await bridge.pickSaveArchive(defName)
                                : await bridge.pickSaveFile(defName, selectedExporter.filterLabel, selectedExporter.extension);
                            if (picked) setExportPath(picked);
                          }}
                        >
                          选择...
                        </button>
                      </div>
                    </div>

                    {selectedExporter.id === 'mdset-zip' && (
                      <>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12.5 }}>
                          <input type="checkbox" checked={excludeOrphans} onChange={(e) => setExcludeOrphans(e.target.checked)} />
                          <span>自动剔除未引用孤儿图片（默认排除 <code>workspace.local.json</code> 与 <code>.git/</code>）</span>
                        </label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12.5 }}>
                          <input type="checkbox" checked={encryptEnabled} onChange={(e) => setEncryptEnabled(e.target.checked)} />
                          <span>启用密码加密（零依赖 PBKDF2-SHA256 + AES-256-GCM 认证套壳）</span>
                        </label>
                        {encryptEnabled && (
                          <div className="form-field">
                            <label>归档加密口令</label>
                            <input
                              className="form-input"
                              type="password"
                              placeholder="请输入至少 6 位口令..."
                              value={exportPassword}
                              onChange={(e) => setExportPassword(e.target.value)}
                            />
                          </div>
                        )}
                      </>
                    )}

                    {selectedExporter.id === 'single-md' && exportScope === 'workspace' && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12.5 }}>
                        <input type="checkbox" checked={includeMergedToc} onChange={(e) => setIncludeMergedToc(e.target.checked)} />
                        <span>在合并文档顶部自动生成章节目录</span>
                      </label>
                    )}

                    {selectedExporter.id === 'png-image' && (
                      <div className="form-field">
                        <label>输出清晰度</label>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            type="button"
                            className={`r-btn r-btn-sm${pngScale === 2 ? ' active' : ''}`}
                            onClick={() => setPngScale(2)}
                          >
                            2x 高清（推荐）
                          </button>
                          <button
                            type="button"
                            className={`r-btn r-btn-sm${pngScale === 1 ? ' active' : ''}`}
                            onClick={() => setPngScale(1)}
                          >
                            1x 标准体积
                          </button>
                        </div>
                      </div>
                    )}

                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="tb-btn primary"
                        disabled={exportingBusy}
                        onClick={() => void handleConfirmExport()}
                      >
                        {exportingBusy ? '导出中...' : `导出 ${selectedExporter.label}`}
                      </button>
                    </div>
                  </div>
                )}

                {/* 导入 / 恢复归档包卡片 */}
                <div className={`comment-card${shakeBox ? ' shake-error' : ''}`} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <strong style={{ fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <ArchiveRestore size={15} /> 导入 / 恢复归档包 (*.mdset.zip)
                  </strong>

                  <div className="form-field">
                    <label>归档包路径 (*.mdset.zip)</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input className="form-input" style={{ flex: 1 }} placeholder="请选择归档文件..." value={restoreArchivePath} onChange={(e) => setRestoreArchivePath(e.target.value)} />
                      <button
                        type="button"
                        className="tb-btn"
                        onClick={async () => {
                          const picked = await bridge.pickArchiveFile();
                          if (picked) setRestoreArchivePath(picked);
                        }}
                      >
                        浏览...
                      </button>
                    </div>
                  </div>
                  <div className="form-field">
                    <label>恢复目标父目录（自动新建独立子目录，含 Zip Slip 防护）</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input className="form-input" style={{ flex: 1 }} placeholder="选择解压恢复父目录..." value={restoreParentDir} onChange={(e) => setRestoreParentDir(e.target.value)} />
                      <button
                        type="button"
                        className="tb-btn"
                        onClick={async () => {
                          const picked = await bridge.pickFolder('选择恢复目标父目录');
                          if (picked) setRestoreParentDir(picked);
                        }}
                      >
                        选择...
                      </button>
                    </div>
                  </div>
                  <div className="form-field">
                    <label>解密口令（未加密归档可留空）</label>
                    <input
                      className="form-input"
                      type="password"
                      placeholder="请输入归档解密口令..."
                      value={restorePassword}
                      onChange={(e) => {
                        setRestorePassword(e.target.value);
                        setRestoreError(null);
                      }}
                    />
                    {restoreError && <div className="error-inline visible">{restoreError}</div>}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button type="button" className="tb-btn" onClick={() => void handleRestoreAction(true)}>临时只读预览</button>
                    <button type="button" className="tb-btn primary" onClick={() => void handleRestoreAction(false)}>解密并恢复到本地目录</button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Diff Modal */}
      {diffModalOpen && externalConflict && (
        <div id="diff-modal" className="modal-backdrop open">
          <div className="modal-box wide">
            <div className="modal-hdr">
              <h3>外部磁盘变动对比 ({externalConflict.relativePath})</h3>
              <button type="button" className="mini-icon-btn" onClick={() => setDiffModalOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="diff-grid">
                <div className="diff-col">
                  <div className="diff-col-hdr">当前内存中的未保存修改</div>
                  <pre className="diff-pre">{currentMarkdown}</pre>
                </div>
                <div className="diff-col">
                  <div className="diff-col-hdr" style={{ color: 'var(--brand-primary)' }}>磁盘最新版本（外部修改）</div>
                  <pre className="diff-pre">{externalConflict.diskMarkdown}</pre>
                </div>
              </div>
            </div>
            <div className="modal-ftr">
              <button type="button" className="tb-btn" onClick={() => void resolveExternalConflictKeepMine()}>保留我的修改并覆盖磁盘</button>
              <button type="button" className="tb-btn primary" onClick={resolveExternalConflictUseDisk}>采纳磁盘新版</button>
            </div>
          </div>
        </div>
      )}

      {/* Stats Modal */}
      {statsModalOpen && (
        <div className="modal-backdrop open">
          <div className="modal-box">
            <div className="modal-hdr">
              <h3>文档集统计概览</h3>
              <button type="button" className="mini-icon-btn" onClick={() => setStatsModalOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="stat-row">
                <div className="stat-tile"><div className="stat-tile-val">{pageCount}</div><div className="stat-tile-lbl">正式页面</div></div>
                <div className="stat-tile"><div className="stat-tile-val">{wordCount}</div><div className="stat-tile-lbl">当前页字数</div></div>
                <div className="stat-tile"><div className="stat-tile-val">{healthReport?.totalAssets ?? 0}</div><div className="stat-tile-lbl">托管图片数</div></div>
              </div>
            </div>
            <div className="modal-ftr">
              <button type="button" className="tb-btn primary" onClick={() => setStatsModalOpen(false)}>关闭</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
