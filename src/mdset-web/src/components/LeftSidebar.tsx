import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  Copy,
  FilePlus,
  FileText,
  FolderOpen,
  FolderPlus,
  ImageDown,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { getWorkspaceBridge } from '../bridge/webViewBridge';
import { getExporter } from '../export/exportRegistry';
import { useStudioStore } from '../stores/useStudioStore';
import type { PageNode } from '../types/workspace';

interface ContextMenuState {
  x: number;
  y: number;
  node: PageNode;
}

interface LeftSidebarProps {
  onSelectHeadingIndex?: (idx: number) => void;
}

function extractOutlineHeadings(md: string): Array<{ level: number; text: string; key: string }> {
  const lines = md.split(/\r?\n/);
  const out: Array<{ level: number; text: string; key: string }> = [];
  let inFence = false;
  lines.forEach((line, idx) => {
    if (line.trim().startsWith('```')) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const m = /^(#{1,6})\s+(.+)$/.exec(line.trim());
    if (m) {
      out.push({ level: m[1].length, text: m[2].trim(), key: `h-${idx}` });
    }
  });
  return out;
}

export function LeftSidebar({ onSelectHeadingIndex }: LeftSidebarProps) {
  const {
    manifest,
    rootDir,
    unfiledPaths,
    activePageId,
    activePagePath,
    leftSidebarVisible,
    leftSidebarTab,
    leftSidebarWidth,
    currentMarkdown,
    isReadOnlyPreview,
    setLeftSidebarTab,
    setLeftSidebarWidth,
    selectPageById,
    selectUnfiledPath,
    createNewPage,
    renamePage,
    deletePage,
    movePageNode,
    adoptUnfiledPage,
    showToast,
  } = useStudioStore();

  const [dragSourceId, setDragSourceId] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<{ targetId: string; mode: 'before' | 'into' } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);
  const [formalExpanded, setFormalExpanded] = useState(true);
  const [unfiledExpanded, setUnfiledExpanded] = useState(true);
  const [collapsedNodes, setCollapsedNodes] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [ctxMenu]);

  const outline = useMemo(() => extractOutlineHeadings(currentMarkdown), [currentMarkdown]);

  if (!leftSidebarVisible) return null;

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    const startX = e.clientX;
    const startW = leftSidebarWidth;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);

    const onMove = (ev: PointerEvent) => {
      setLeftSidebarWidth(startW + (ev.clientX - startX));
    };
    const onUp = () => {
      el.releasePointerCapture(e.pointerId);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const toggleNodeExpand = (nodeId: string) => {
    setCollapsedNodes((prev) => ({ ...prev, [nodeId]: !prev[nodeId] }));
  };

  const renderTreeNodes = (nodes: PageNode[], depth = 0) => {
    return nodes.map((node) => {
      const isMissing = node.status === 'missing';
      const isActive = activePageId === node.id;
      const hasChildren = Boolean(node.children && node.children.length > 0);
      const isCollapsed = Boolean(collapsedNodes[node.id]);
      const realFileName = node.path.split('/').pop() || node.path;
      const showFileSubtitle = realFileName.toLowerCase() !== `${node.title.toLowerCase()}.md`;
      const dropCls =
        dropHint?.targetId === node.id
          ? dropHint.mode === 'into'
            ? ' drop-into'
            : ' drop-before'
          : '';

      return (
        <div key={node.id} className="unity-tree-branch">
          <div
            className={`unity-tree-row${isActive ? ' active' : ''}${isMissing ? ' missing' : ''}${dropCls}`}
            style={{ paddingLeft: `${8 + depth * 16}px` }}
            draggable={!isReadOnlyPreview}
            onClick={() => void selectPageById(node.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              setCtxMenu({ x: e.clientX, y: e.clientY, node });
            }}
            onDragStart={(e) => {
              setDragSourceId(node.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
              if (!dragSourceId || dragSourceId === node.id) return;
              e.preventDefault();
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = (e.clientY - rect.top) / rect.height;
              setDropHint({ targetId: node.id, mode: ratio < 0.35 ? 'before' : 'into' });
            }}
            onDragLeave={() => {
              if (dropHint?.targetId === node.id) setDropHint(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragSourceId && dragSourceId !== node.id && dropHint) {
                void movePageNode(dragSourceId, node.id, dropHint.mode);
              }
              setDragSourceId(null);
              setDropHint(null);
            }}
            onDragEnd={() => {
              setDragSourceId(null);
              setDropHint(null);
            }}
          >
            <span
              className="unity-tree-chevron"
              onClick={(e) => {
                if (!hasChildren) return;
                e.stopPropagation();
                toggleNodeExpand(node.id);
              }}
            >
              {hasChildren ? (
                isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />
              ) : null}
            </span>

            {isMissing ? (
              <AlertTriangle size={14} style={{ color: '#D97706', flexShrink: 0 }} />
            ) : (
              <FileText size={14} style={{ color: isActive ? 'var(--brand-primary)' : 'var(--text-secondary)', flexShrink: 0 }} />
            )}

            <span className="unity-tree-label" title={`${node.title} (${node.path})`}>
              {node.title}
            </span>

            <span className="unity-tree-file" title={node.path}>
              {showFileSubtitle ? realFileName : '.md'}
            </span>

            {!isReadOnlyPreview && (
              <span className="unity-row-actions">
                <button
                  type="button"
                  className="unity-mini-btn"
                  title="新建子页面"
                  onClick={(e) => {
                    e.stopPropagation();
                    void createNewPage(node.id);
                  }}
                >
                  <Plus size={12} />
                </button>
              </span>
            )}
          </div>

          {hasChildren && !isCollapsed && (
            <div className="unity-tree-children" style={{ marginLeft: `${15 + depth * 16}px` }}>
              {renderTreeNodes(node.children!, depth + 1)}
            </div>
          )}
        </div>
      );
    });
  };

  const formalCount = manifest?.pages?.length ?? 0;

  return (
    <>
      <aside id="left-sidebar" style={{ width: `${leftSidebarWidth}px` }}>
        <div className="sidebar-tabs">
          <button
            type="button"
            className={`sidebar-tab${leftSidebarTab === 'tree' ? ' active' : ''}`}
            onClick={() => setLeftSidebarTab('tree')}
          >
            页面树
          </button>
          <button
            type="button"
            className={`sidebar-tab${leftSidebarTab === 'outline' ? ' active' : ''}`}
            onClick={() => setLeftSidebarTab('outline')}
          >
            当前页大纲
          </button>
        </div>

        <div className="sidebar-content unity-inspector-body" id="sidebar-content">
          {leftSidebarTab === 'tree' ? (
            <>
              {/* Unity Inspector Foldout: 正式页面树 */}
              <div className="unity-foldout-section">
                <div className="unity-foldout-hdr" onClick={() => setFormalExpanded((v) => !v)}>
                  <div className="unity-foldout-left">
                    {formalExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    <span>正式页面树</span>
                    <span className="unity-count-pill">{formalCount}</span>
                  </div>
                  {!isReadOnlyPreview && (
                    <button
                      type="button"
                      className="unity-mini-btn"
                      title="新建页面"
                      onClick={(e) => {
                        e.stopPropagation();
                        void createNewPage(null);
                      }}
                    >
                      <Plus size={13} />
                    </button>
                  )}
                </div>

                {formalExpanded && (
                  <div className="unity-tree-list">
                    {manifest?.pages && manifest.pages.length > 0 ? (
                      renderTreeNodes(manifest.pages)
                    ) : (
                      <div className="unity-empty-hint">暂无页面，点击右上角 + 新建</div>
                    )}
                  </div>
                )}
              </div>

              {/* Unity Inspector Foldout: 未归档页面 */}
              <div className="unity-foldout-section">
                <div className="unity-foldout-hdr" onClick={() => setUnfiledExpanded((v) => !v)}>
                  <div className="unity-foldout-left">
                    {unfiledExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    <span>未归档页面</span>
                    <span className="unity-count-pill">{unfiledPaths.length}</span>
                  </div>
                </div>

                {unfiledExpanded && (
                  <div className="unity-tree-list">
                    {unfiledPaths.length === 0 ? (
                      <div className="unity-empty-hint">磁盘 pages/ 已与目录树完全对齐</div>
                    ) : (
                      unfiledPaths.map((relPath) => {
                        const isAct = activePagePath === relPath;
                        const fileName = relPath.split('/').pop() || relPath;
                        return (
                          <div
                            key={relPath}
                            className={`unity-tree-row${isAct ? ' active' : ''}`}
                            style={{ paddingLeft: '14px' }}
                            onClick={() => void selectUnfiledPath(relPath)}
                          >
                            <FileText size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                            <span className="unity-tree-label" title={relPath}>
                              {fileName}
                            </span>
                            {!isReadOnlyPreview && (
                              <button
                                type="button"
                                className="r-btn r-btn-sm"
                                style={{ padding: '0 7px', height: 22, fontSize: 11 }}
                                title="归档入正式页面树"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void adoptUnfiledPage(relPath);
                                }}
                              >
                                归档
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="unity-tree-list" style={{ padding: '6px 4px' }}>
              {outline.length === 0 ? (
                <div className="unity-empty-hint">当前页尚无标题大纲</div>
              ) : (
                outline.map((h, idx) => (
                  <div
                    key={h.key}
                    className="unity-tree-row"
                    style={{ paddingLeft: `${10 + (h.level - 1) * 14}px` }}
                    onClick={() => onSelectHeadingIndex?.(idx)}
                  >
                    <span className="unity-tree-file" style={{ marginLeft: 0, marginRight: 6 }}>H{h.level}</span>
                    <span className="unity-tree-label">{h.text}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </aside>

      <div id="sidebar-resizer" title="拖拽调整侧边栏宽度" onPointerDown={startResize} />

      {ctxMenu && (
        <div
          className="tree-context-menu"
          style={{ left: `${ctxMenu.x}px`, top: `${ctxMenu.y}px` }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="tree-ctx-item"
            onClick={() => {
              const nextName = window.prompt('重命名页面标题（不改磁盘文件名）:', ctxMenu.node.title);
              if (nextName) void renamePage(ctxMenu.node.id, nextName);
              setCtxMenu(null);
            }}
          >
            <Pencil size={13} /> 重命名标题
          </button>
          <button
            type="button"
            className="tree-ctx-item"
            onClick={() => {
              void createNewPage(ctxMenu.node.id);
              setCtxMenu(null);
            }}
          >
            <FolderPlus size={13} /> 新建子页面
          </button>
          <div className="tree-ctx-sep" />
          <button
            type="button"
            className="tree-ctx-item"
            onClick={() => {
              void getWorkspaceBridge().revealInExplorer(ctxMenu.node.path);
              setCtxMenu(null);
            }}
          >
            <FolderOpen size={13} /> 在资源管理器定位
          </button>
          <button
            type="button"
            className="tree-ctx-item"
            onClick={() => {
              const rel = ctxMenu.node.path;
              void navigator.clipboard.writeText(rel).then(() => showToast(`已复制相对路径: ${rel}`));
              setCtxMenu(null);
            }}
          >
            <Copy size={13} /> 复制相对路径
          </button>
          <button
            type="button"
            className="tree-ctx-item"
            onClick={() => {
              const abs = rootDir
                ? `${rootDir.replace(/[\\/]+$/, '')}\\${ctxMenu.node.path.replace(/\//g, '\\')}`
                : ctxMenu.node.path;
              void navigator.clipboard.writeText(abs).then(() => showToast(`已复制绝对路径: ${abs}`));
              setCtxMenu(null);
            }}
          >
            <ClipboardCopy size={13} /> 复制绝对路径
          </button>
          <div className="tree-ctx-sep" />
          <button
            type="button"
            className="tree-ctx-item"
            onClick={() => {
              const targetNode = ctxMenu.node;
              setCtxMenu(null);
              void (async () => {
                if (!manifest) return;
                const exporter = getExporter('png-image');
                if (!exporter) {
                  showToast('未找到 PNG 导出器');
                  return;
                }
                const bridge = getWorkspaceBridge();
                const safeName = targetNode.title.replace(/[\\/:*?"<>|]/g, '_').trim() || 'page';
                const targetPath = await bridge.pickSaveFile(`${safeName}.png`, exporter.filterLabel, exporter.extension);
                if (!targetPath) return;
                try {
                  const isActive = targetNode.id === activePageId;
                  const pageMd = isActive ? currentMarkdown : await bridge.readPage(targetNode.path);
                  const res = await exporter.export({
                    bridge,
                    manifest,
                    activePageId: targetNode.id,
                    activePagePath: targetNode.path,
                    activePageTitle: targetNode.title,
                    currentMarkdown: pageMd,
                    targetPath,
                    scope: 'current-page',
                    options: { scale: 2, useLiveDom: isActive },
                  });
                  showToast(res.summary);
                } catch (err: any) {
                  showToast(`导出 PNG 失败: ${err?.message ?? err}`);
                }
              })();
            }}
          >
            <ImageDown size={13} /> 导出单文件PNG
          </button>
          <button
            type="button"
            className="tree-ctx-item"
            onClick={() => {
              void deletePage(ctxMenu.node.id, false);
              setCtxMenu(null);
            }}
          >
            <FilePlus size={13} /> 移出目录树（保留文件）
          </button>
          <button
            type="button"
            className="tree-ctx-item danger"
            onClick={() => {
              if (window.confirm(`确定彻底删除页面「${ctxMenu.node.title}」及其磁盘文件 ${ctxMenu.node.path}？`)) {
                void deletePage(ctxMenu.node.id, true);
              }
              setCtxMenu(null);
            }}
          >
            <Trash2 size={13} /> 删除页面与磁盘文件
          </button>
        </div>
      )}
    </>
  );
}
