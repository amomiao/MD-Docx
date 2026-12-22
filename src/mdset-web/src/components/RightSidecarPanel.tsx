import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  ImagePlus,
  Link2,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { getWorkspaceBridge } from '../bridge/webViewBridge';
import { useStudioStore } from '../stores/useStudioStore';

interface RightSidecarPanelProps {
  onFocusThread: (threadId: string) => void;
  onInsertAssetImage: (relativePath: string, previewUrl: string, fileName: string) => void;
}

export function RightSidecarPanel({ onFocusThread, onInsertAssetImage }: RightSidecarPanelProps) {
  const {
    rightPanelVisible,
    rightPanelTab,
    comments,
    activeThreadId,
    pendingCommentAnchor,
    orphanedThreadIds,
    showResolvedComments,
    healthReport,
    assetsList,
    backlinks,
    isReadOnlyPreview,
    setRightPanelTab,
    setActiveThreadId,
    setPendingCommentAnchor,
    addCommentThread,
    replyCommentThread,
    toggleResolveThread,
    deleteCommentThread,
    refreshHealth,
    refreshBacklinks,
    cleanOrphanAssets,
    selectPageById,
    selectUnfiledPath,
  } = useStudioStore();

  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [newCommentDraft, setNewCommentDraft] = useState('');

  useEffect(() => {
    if (!rightPanelVisible) return;
    if (rightPanelTab === 'assets') void refreshHealth();
    if (rightPanelTab === 'backlinks') void refreshBacklinks();
  }, [rightPanelVisible, rightPanelTab, refreshHealth, refreshBacklinks]);

  if (!rightPanelVisible) return null;

  const orphanSet = new Set(orphanedThreadIds);
  const visibleComments = comments.filter((c) => showResolvedComments || !c.resolved);
  const bridge = getWorkspaceBridge();

  return (
    <aside id="right-panel">
      <div className="sidebar-tabs">
        <button
          type="button"
          className={`sidebar-tab${rightPanelTab === 'comments' ? ' active' : ''}`}
          onClick={() => setRightPanelTab('comments')}
        >
          批注 ({comments.filter((c) => !c.resolved).length})
        </button>
        <button
          type="button"
          className={`sidebar-tab${rightPanelTab === 'assets' ? ' active' : ''}`}
          onClick={() => {
            setRightPanelTab('assets');
            void refreshHealth();
          }}
        >
          图库 ({assetsList.length})
        </button>
        <button
          type="button"
          className={`sidebar-tab${rightPanelTab === 'backlinks' ? ' active' : ''}`}
          onClick={() => {
            setRightPanelTab('backlinks');
            void refreshBacklinks();
          }}
        >
          反链 ({backlinks.length})
        </button>
      </div>

      <div className="right-panel-body" id="right-panel-body">
        {rightPanelTab === 'comments' && (
          <>
            {/* 原生内联旁路批注输入卡片（取代被 WebView2 阻断的 window.prompt） */}
            {pendingCommentAnchor && !isReadOnlyPreview && (
              <div className="comment-card active" style={{ marginBottom: 10 }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--brand-primary)', marginBottom: 4 }}>
                  新建旁路批注（零正文污染）
                </div>
                <div className="comment-quote">“{pendingCommentAnchor.quote}”</div>
                <textarea
                  className="form-input"
                  autoFocus
                  rows={3}
                  style={{ width: '100%', height: 'auto', padding: '6px 8px', resize: 'vertical', fontSize: 12 }}
                  placeholder="输入批注内容... (Ctrl+Enter 发布)"
                  value={newCommentDraft}
                  onChange={(e) => setNewCommentDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && newCommentDraft.trim()) {
                      e.preventDefault();
                      void addCommentThread(pendingCommentAnchor, newCommentDraft);
                      setNewCommentDraft('');
                      setPendingCommentAnchor(null);
                    } else if (e.key === 'Escape') {
                      setPendingCommentAnchor(null);
                      setNewCommentDraft('');
                    }
                  }}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 8 }}>
                  <button
                    type="button"
                    className="r-btn r-btn-sm"
                    onClick={() => {
                      setPendingCommentAnchor(null);
                      setNewCommentDraft('');
                    }}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="tb-btn primary"
                    style={{ height: 26, fontSize: 11.5 }}
                    disabled={!newCommentDraft.trim()}
                    onClick={() => {
                      if (!newCommentDraft.trim()) return;
                      void addCommentThread(pendingCommentAnchor, newCommentDraft);
                      setNewCommentDraft('');
                      setPendingCommentAnchor(null);
                    }}
                  >
                    发布批注
                  </button>
                </div>
              </div>
            )}

            {visibleComments.length === 0 && !pendingCommentAnchor ? (
            <div style={{ padding: 16, color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.6 }}>
              当前页暂无活动批注。在正文中划选任意文字，点击浮出的「添加旁路批注」即可创建，批注独立存于 <code>meta/comments.json</code>。
            </div>
          ) : (
            visibleComments.map((thread) => {
              const isOrphan = thread.orphaned || orphanSet.has(thread.id);
              const isActive = activeThreadId === thread.id;
              return (
                <div
                  key={thread.id}
                  className={`comment-card${isActive ? ' active' : ''}${thread.resolved ? ' resolved' : ''}`}
                  onClick={() => {
                    setActiveThreadId(thread.id);
                    onFocusThread(thread.id);
                  }}
                >
                  <div className="comment-quote">“{thread.anchor.quote}”</div>
                  {isOrphan && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#B45309', marginBottom: 6 }}>
                      <AlertTriangle size={12} /> 原文已变更，降级为孤立批注
                    </div>
                  )}

                  {thread.items.map((item) => (
                    <div key={item.id} className="comment-msg">
                      <div className="comment-meta">
                        <strong>{item.author}</strong>
                        <span>{item.createdAt}</span>
                      </div>
                      <div className="comment-body">{item.content}</div>
                    </div>
                  ))}

                  {!isReadOnlyPreview && (
                    <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                      <input
                        className="form-input"
                        style={{ flex: 1, height: 26, fontSize: 11.5 }}
                        placeholder="回复此批注..."
                        value={replyDrafts[thread.id] ?? ''}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [thread.id]: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && (replyDrafts[thread.id] ?? '').trim()) {
                            e.preventDefault();
                            void replyCommentThread(thread.id, replyDrafts[thread.id]);
                            setReplyDrafts((prev) => ({ ...prev, [thread.id]: '' }));
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="mini-icon-btn"
                        title="发送回复"
                        onClick={(e) => {
                          e.stopPropagation();
                          if ((replyDrafts[thread.id] ?? '').trim()) {
                            void replyCommentThread(thread.id, replyDrafts[thread.id]);
                            setReplyDrafts((prev) => ({ ...prev, [thread.id]: '' }));
                          }
                        }}
                      >
                        <Send size={13} />
                      </button>
                    </div>
                  )}

                  {!isReadOnlyPreview && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}>
                      <button
                        type="button"
                        className="r-btn r-btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          void toggleResolveThread(thread.id);
                        }}
                      >
                        <CheckCircle2 size={12} /> {thread.resolved ? '重开' : '已解决'}
                      </button>
                      <button
                        type="button"
                        className="r-btn r-btn-sm"
                        style={{ color: 'var(--danger)' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          void deleteCommentThread(thread.id);
                        }}
                      >
                        <Trash2 size={12} /> 删除
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
          </>
        )}

        {rightPanelTab === 'assets' && (
          <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 12 }}>本地资源图库与体检</strong>
              <button type="button" className="r-btn r-btn-sm" onClick={() => void refreshHealth()}>
                <RefreshCw size={12} /> 刷新
              </button>
            </div>

            {healthReport && (
              <div className="stat-row">
                <div className="stat-tile">
                  <div className="stat-tile-val">{healthReport.totalAssets}</div>
                  <div className="stat-tile-lbl">托管图片</div>
                </div>
                <div className="stat-tile">
                  <div className="stat-tile-val" style={{ color: healthReport.orphanAssets.length > 0 ? 'var(--danger)' : 'var(--success)' }}>
                    {healthReport.orphanAssets.length}
                  </div>
                  <div className="stat-tile-lbl">孤儿图</div>
                </div>
                <div className="stat-tile">
                  <div className="stat-tile-val" style={{ color: healthReport.brokenLinks.length > 0 ? '#D97706' : 'var(--success)' }}>
                    {healthReport.brokenLinks.length}
                  </div>
                  <div className="stat-tile-lbl">死链</div>
                </div>
              </div>
            )}

            {healthReport && healthReport.orphanAssets.length > 0 && !isReadOnlyPreview && (
              <button
                type="button"
                className="r-btn r-btn-sm"
                style={{ color: 'var(--danger)', border: '1px solid var(--border-subtle)', justifyContent: 'center' }}
                onClick={() => void cleanOrphanAssets()}
              >
                <Trash2 size={12} /> 一键清理 {healthReport.orphanAssets.length} 个未引用孤儿图
              </button>
            )}

            {assetsList.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>当前工作区 `assets/` 暂无托管图片。</div>
            ) : (
              <div className="asset-gallery-grid">
                {assetsList.map((a) => (
                  <div key={a.relativePath} className="asset-thumb-card">
                    <div className="asset-thumb-preview">
                      <img src={a.previewUrl} alt={a.fileName} />
                    </div>
                    <div className="asset-thumb-meta">
                      <div className="asset-thumb-name" title={a.relativePath}>
                        {a.fileName}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ color: a.isOrphan ? 'var(--danger)' : 'var(--text-muted)' }}>
                          {a.isOrphan ? '未引用' : `${(a.bytes / 1024).toFixed(1)} KB`}
                        </span>
                        <div style={{ display: 'inline-flex', gap: 2 }}>
                          {!isReadOnlyPreview && (
                            <button
                              type="button"
                              className="mini-icon-btn"
                              title="插入到当前光标处"
                              onClick={() => onInsertAssetImage(a.relativePath, a.previewUrl, a.fileName)}
                            >
                              <ImagePlus size={12} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="mini-icon-btn"
                            title="在资源管理器定位"
                            onClick={() => void bridge.revealInExplorer(a.relativePath)}
                          >
                            <FolderOpen size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {healthReport && healthReport.brokenLinks.length > 0 && (
              <div className="comment-card">
                <strong style={{ fontSize: 12, display: 'block', marginBottom: 6 }}>检测到的失效引用</strong>
                {healthReport.brokenLinks.map((b, idx) => (
                  <div key={`${b.pagePath}-${idx}`} style={{ fontSize: 11.5, color: 'var(--danger)', padding: '2px 0' }}>
                    {b.pagePath} → <code>{b.target}</code>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {rightPanelTab === 'backlinks' && (
          <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 12 }}>引用当前页的文档</strong>
              <button type="button" className="r-btn r-btn-sm" onClick={() => void refreshBacklinks()}>
                <RefreshCw size={12} /> 刷新
              </button>
            </div>
            {backlinks.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.6 }}>
                当前工作区内暂无其他页面通过相对链接引用此文档。
              </div>
            ) : (
              backlinks.map((bl) => (
                <div
                  key={bl.sourceRelativePath}
                  className="comment-card"
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    if (bl.sourcePageId) void selectPageById(bl.sourcePageId);
                    else void selectUnfiledPath(bl.sourceRelativePath);
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontWeight: 600, fontSize: 12 }}>
                    <Link2 size={12} style={{ color: 'var(--brand-primary)' }} />
                    <span>{bl.sourcePageTitle}</span>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{bl.sourceRelativePath}</div>
                  {bl.snippet && (
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 4 }}>{bl.snippet}</div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
