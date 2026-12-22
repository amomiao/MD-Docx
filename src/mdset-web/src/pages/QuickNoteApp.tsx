import { Archive, ExternalLink, Minimize2, Pin, PinOff, Send, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getWorkspaceBridge } from '../bridge/webViewBridge';
import { BrandLogo } from '../components/BrandLogo';
import {
  WysiwygEditor,
  type WysiwygEditorHandle,
  uploadImageViaBridge,
} from '../components/WysiwygEditor';
import type { QuickNoteContextInfo, QuickNoteStashItem } from '../types/workspace';

type DeliveryMode = 'appendDaily' | 'newDraft' | 'defaultVault';

/** 极简悬浮速记小窗 (/quick-note)：支持 Win32 原生无感拖拉、双击顶栏缩为 58×58 迷你方形暂存块 + 便签临时库 */
export function QuickNoteApp() {
  const bridge = getWorkspaceBridge();
  const editorRef = useRef<WysiwygEditorHandle | null>(null);

  const [ctx, setCtx] = useState<QuickNoteContextInfo>({
    hasActiveWorkspace: false,
    workspaceTitle: 'QuickVault 默认速记库',
    topmost: true,
    hotKeyLabel: 'Alt+Shift+N',
  });
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('appendDaily');
  const [markdown, setMarkdown] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const [saving, setSaving] = useState(false);
  const [isMiniCube, setIsMiniCube] = useState(false);
  const [stashOpen, setStashOpen] = useState(false);
  const [stashItems, setStashItems] = useState<QuickNoteStashItem[]>([]);
  const [statusTip, setStatusTip] = useState('双击顶栏缩为方形便签 · Ctrl+Enter 落盘');

  const refreshContext = useCallback(async () => {
    try {
      const [info, stash] = await Promise.all([bridge.getQuickNoteContext(), bridge.getQuickNoteStash()]);
      setCtx(info);
      setStashItems(stash);
      if (!info.hasActiveWorkspace) {
        setDeliveryMode('defaultVault');
      }
    } catch {
      // ignore
    }
  }, [bridge]);

  useEffect(() => {
    void refreshContext();
    const unsubFocus = bridge.onHostEvent('quickNoteFocus', (payload: any) => {
      if (payload) {
        setCtx((prev) => ({
          ...prev,
          workspaceTitle: payload.workspaceTitle ?? prev.workspaceTitle,
          hasActiveWorkspace: payload.hasActiveWorkspace ?? prev.hasActiveWorkspace,
          topmost: payload.topmost ?? prev.topmost,
        }));
      }
      window.setTimeout(() => editorRef.current?.focus('end'), 15);
    });
    const unsubMini = bridge.onHostEvent('quickNoteMiniChanged', (payload: { mini: boolean }) => {
      setIsMiniCube(Boolean(payload?.mini));
    });
    return () => {
      unsubFocus();
      unsubMini();
    };
  }, [bridge, refreshContext]);

  const persistStash = useCallback(
    async (next: QuickNoteStashItem[]) => {
      setStashItems(next);
      try {
        await bridge.saveQuickNoteStash(next);
      } catch {
        // ignore
      }
    },
    [bridge]
  );

  const handleStashCurrent = async () => {
    const content = (editorRef.current?.getMarkdown() ?? markdown).trim();
    if (!content) return;
    const firstLine = content.split(/\r?\n/)[0].replace(/^#+\s*/, '').trim().slice(0, 24) || '未命名便签';
    const item: QuickNoteStashItem = {
      id: `qn-${Date.now().toString(36)}`,
      title: firstLine,
      markdown: content,
      updatedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' }),
    };
    await persistStash([item, ...stashItems].slice(0, 30));
    setMarkdown('');
    setReloadToken((n) => n + 1);
    setStatusTip(`已暂存至临时便签库（共 ${stashItems.length + 1} 条）`);
  };

  const handleLoadStashItem = (item: QuickNoteStashItem) => {
    setMarkdown(item.markdown);
    setReloadToken((n) => n + 1);
    setStashOpen(false);
    setStatusTip(`已载入便签「${item.title}」`);
  };

  const handleDeleteStashItem = async (id: string) => {
    await persistStash(stashItems.filter((x) => x.id !== id));
  };

  const handleSaveAndHide = useCallback(async () => {
    const content = (editorRef.current?.getMarkdown() ?? markdown).trim();
    if (!content || saving) return;
    setSaving(true);
    try {
      const useVault = deliveryMode === 'defaultVault' || !ctx.hasActiveWorkspace;
      const strategy = deliveryMode === 'newDraft' ? 'newDraft' : 'appendDaily';
      const res = await bridge.deliverQuickNote(content, strategy, useVault);
      setMarkdown('');
      setReloadToken((n) => n + 1);
      setStatusTip(`已落盘至 ${res.relativePath}`);
      await bridge.hideQuickNote();
    } catch (err: any) {
      setStatusTip(`保存失败: ${err?.message ?? err}`);
    } finally {
      setSaving(false);
    }
  }, [bridge, ctx.hasActiveWorkspace, deliveryMode, markdown, saving]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        void handleSaveAndHide();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (isMiniCube) {
          void bridge.toggleQuickNoteMini(false);
        } else {
          void bridge.hideQuickNote();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bridge, handleSaveAndHide, isMiniCube]);

  const handleToggleTopmost = async () => {
    const next = !ctx.topmost;
    setCtx((prev) => ({ ...prev, topmost: next }));
    await bridge.setQuickNoteTopmost(next);
  };

  const handleToggleMini = async () => {
    const next = await bridge.toggleQuickNoteMini();
    setIsMiniCube(next);
  };

  const handleUploadImage = useCallback(
    async (file: File) => {
      const useVault = deliveryMode === 'defaultVault' || !ctx.hasActiveWorkspace;
      const uploaded = await uploadImageViaBridge(file, true, useVault);
      setStatusTip(`截图已自动入库: ${uploaded.mdSrc}`);
      return uploaded;
    },
    [ctx.hasActiveWorkspace, deliveryMode]
  );

  const handleOpenInMain = async () => {
    const content = (editorRef.current?.getMarkdown() ?? markdown).trim();
    if (content) {
      const useVault = deliveryMode === 'defaultVault' || !ctx.hasActiveWorkspace;
      const strategy = deliveryMode === 'newDraft' ? 'newDraft' : 'appendDaily';
      const res = await bridge.deliverQuickNote(content, strategy, useVault);
      setMarkdown('');
      setReloadToken((n) => n + 1);
      await bridge.openQuickNoteInMain(res.mdsetPath, res.relativePath);
    } else {
      await bridge.openQuickNoteInMain();
    }
  };

  const resolveAssetUrl = useCallback((mdSrc: string) => {
    if (/^(https?:|data:|mdset:\/\/)/i.test(mdSrc)) return mdSrc;
    return `mdset://${mdSrc.replace(/^(\.\.\/)+/, '').replace(/^\.\//, '')}`;
  }, []);

  // 迷你方形暂存块形态 (58×58px)：可自由拖拉，双击还原完整速记小窗
  if (isMiniCube) {
    return (
      <div
        className="qn-mini-cube"
        title="按住拖动 · 双击展开速记小窗"
        onMouseDown={(e) => {
          if (e.button === 0 && e.detail === 1) {
            void bridge.startQuickNoteDrag();
          }
        }}
        onDoubleClick={() => void handleToggleMini()}
      >
        <BrandLogo size={28} />
        {(stashItems.length > 0 || markdown.trim().length > 0) && (
          <span className="qn-mini-badge">{stashItems.length + (markdown.trim() ? 1 : 0)}</span>
        )}
      </div>
    );
  }

  return (
    <div id="quick-note-shell">
      <header
        className="qn-header"
        title="拖动移动窗口 · 双击折叠为迷你方形便签块"
        onMouseDown={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest('button, select, option')) return;
          if (e.button === 0 && e.detail === 1) {
            void bridge.startQuickNoteDrag();
          }
        }}
        onDoubleClick={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest('button, select, option')) return;
          void handleToggleMini();
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <BrandLogo size={18} />
          <select
            className="qn-target-select"
            value={deliveryMode}
            onChange={(e) => setDeliveryMode(e.target.value as DeliveryMode)}
            title="选择速记投递目标"
          >
            {ctx.hasActiveWorkspace && (
              <>
                <option value="appendDaily">追加至今日速记 · {ctx.workspaceTitle}</option>
                <option value="newDraft">存为独立草稿页 · {ctx.workspaceTitle}</option>
              </>
            )}
            <option value="defaultVault">投递至默认速记库 (QuickVault)</option>
          </select>
        </div>

        <div className="qn-actions">
          <button
            type="button"
            className={`qn-icon-btn${stashOpen ? ' active' : ''}`}
            title={`临时便签库 (${stashItems.length})`}
            onClick={() => setStashOpen((v) => !v)}
          >
            <Archive size={14} />
          </button>
          <button
            type="button"
            className="qn-icon-btn"
            title="缩为迷你方形便签块（或双击顶栏）"
            onClick={() => void handleToggleMini()}
          >
            <Minimize2 size={14} />
          </button>
          <button
            type="button"
            className={`qn-icon-btn${ctx.topmost ? ' active' : ''}`}
            title={ctx.topmost ? '取消窗口置顶' : '窗口置顶'}
            onClick={() => void handleToggleTopmost()}
          >
            {ctx.topmost ? <Pin size={14} /> : <PinOff size={14} />}
          </button>
          <button
            type="button"
            className="qn-icon-btn"
            title="在主窗口展开编辑"
            onClick={() => void handleOpenInMain()}
          >
            <ExternalLink size={14} />
          </button>
          <button
            type="button"
            className="qn-icon-btn"
            title="隐藏小窗 (Esc)"
            onClick={() => void bridge.hideQuickNote()}
          >
            <X size={14} />
          </button>
        </div>
      </header>

      {stashOpen && (
        <div className="qn-stash-drawer">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <strong style={{ fontSize: 11.5 }}>临时便签库 ({stashItems.length})</strong>
            <button
              type="button"
              className="r-btn r-btn-sm"
              disabled={!markdown.trim()}
              onClick={() => void handleStashCurrent()}
            >
              + 暂存当前内容
            </button>
          </div>
          {stashItems.length === 0 ? (
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>暂无暂存便签，可点击「暂存当前内容」临时留存灵感。</div>
          ) : (
            <div className="qn-stash-list">
              {stashItems.map((item) => (
                <div key={item.id} className="qn-stash-card" onClick={() => handleLoadStashItem(item)}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="qn-stash-title">{item.title}</div>
                    <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{item.updatedAt}</div>
                  </div>
                  <button
                    type="button"
                    className="mini-icon-btn"
                    title="删除便签"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteStashItem(item.id);
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="qn-editor-body">
        <WysiwygEditor
          ref={editorRef}
          markdown={markdown}
          reloadToken={reloadToken}
          lastEditOrigin="wysiwyg"
          comments={[]}
          activeThreadId={null}
          placeholder="随时记录灵感，支持 Markdown 快捷键、Ctrl+V 粘贴截图与暂存至临时便签库..."
          resolveAssetUrl={resolveAssetUrl}
          onChangeMarkdown={setMarkdown}
          onUploadImageFile={handleUploadImage}
        />
      </div>

      <footer className="qn-footer">
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 190 }}>
          {statusTip}
        </span>
        <div style={{ display: 'inline-flex', gap: 6 }}>
          <button
            type="button"
            className="r-btn r-btn-sm"
            style={{ border: '1px solid var(--border-subtle)' }}
            disabled={!markdown.trim()}
            onClick={() => void handleStashCurrent()}
          >
            暂存
          </button>
          <button
            type="button"
            className="qn-save-btn"
            disabled={saving || !markdown.trim()}
            onClick={() => void handleSaveAndHide()}
          >
            <Send size={12} /> 落盘
          </button>
        </div>
      </footer>
    </div>
  );
}
