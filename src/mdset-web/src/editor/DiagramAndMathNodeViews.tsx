import { type NodeViewProps, NodeViewContent, NodeViewWrapper } from '@tiptap/react';
import { Code2, Eye, RotateCcw } from 'lucide-react';
import { type PointerEvent as ReactPointerEvent, useEffect, useId, useRef, useState } from 'react';

let mermaidPromise: Promise<any> | null = null;
let katexPromise: Promise<any> | null = null;

function loadMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then((mod) => {
      const m = mod.default;
      m.initialize({ startOnLoad: false, theme: 'neutral', securityLevel: 'strict' });
      return m;
    });
  }
  return mermaidPromise;
}

function loadKatex() {
  if (!katexPromise) {
    katexPromise = Promise.all([import('katex/dist/katex.min.css'), import('katex')]).then(([, mod]) => mod.default);
  }
  return katexPromise;
}

/** 面向 Mermaid / ```math / ```latex 代码块的就地渲染 NodeView（普通代码块保持原样零额外开销） */
export function RichCodeBlockNodeView({ node, editor }: NodeViewProps) {
  const lang = String(node.attrs.language || '').trim().toLowerCase();
  const isMermaid = lang === 'mermaid';
  const isMathFence = lang === 'math' || lang === 'latex';
  const isRich = isMermaid || isMathFence;

  const codeText = node.textContent || '';
  const uniqueId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [editingCode, setEditingCode] = useState(false);
  const [renderedHtml, setRenderedHtml] = useState<string>('');
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    if (!isRich) return;
    let cancelled = false;
    const trimmed = codeText.trim();
    if (!trimmed) {
      setRenderedHtml('');
      setRenderError(null);
      return;
    }

    const runRender = async () => {
      try {
        if (isMermaid) {
          const mermaid = await loadMermaid();
          const { svg } = await mermaid.render(`mdset-nv-${uniqueId}-${Date.now()}`, trimmed);
          if (!cancelled) {
            setRenderedHtml(svg);
            setRenderError(null);
          }
        } else if (isMathFence) {
          const katex = await loadKatex();
          const html = katex.renderToString(trimmed, {
            displayMode: true,
            throwOnError: false,
          });
          if (!cancelled) {
            setRenderedHtml(html);
            setRenderError(null);
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          setRenderedHtml('');
          setRenderError(String(err?.message ?? err ?? '渲染失败'));
        }
      }
    };

    const timer = window.setTimeout(() => void runRender(), 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isRich, isMermaid, isMathFence, codeText, uniqueId]);

  if (!isRich) {
    return (
      <NodeViewWrapper as="pre" className="mdset-codeblock">
        <NodeViewContent as="code" />
      </NodeViewWrapper>
    );
  }

  const showSource = editingCode || !codeText.trim();

  return (
    <NodeViewWrapper className="mdset-nodeview-card" data-rich-kind={isMermaid ? 'mermaid' : 'math'}>
      <div className="mdset-nv-hdr" contentEditable={false}>
        <span className="mdset-nv-badge">{isMermaid ? 'Mermaid 图表（就地渲染）' : 'LaTeX 公式（就地渲染）'}</span>
        {editor.isEditable && (
          <button
            type="button"
            className="r-btn r-btn-sm"
            onMouseDown={(e) => {
              e.preventDefault();
              setEditingCode((v) => !v);
            }}
          >
            {showSource ? <Eye size={12} /> : <Code2 size={12} />}
            <span>{showSource ? '收起源码' : '编辑源码'}</span>
          </button>
        )}
      </div>

      <pre className="mdset-nv-source" style={{ display: showSource ? 'block' : 'none' }}>
        <NodeViewContent as="code" />
      </pre>

      <div
        className="mdset-nv-preview"
        contentEditable={false}
        onDoubleClick={() => {
          if (editor.isEditable) setEditingCode((v) => !v);
        }}
      >
        {renderError ? (
          <pre className="mdset-nv-error">渲染失败: {renderError}</pre>
        ) : renderedHtml ? (
          <div dangerouslySetInnerHTML={{ __html: renderedHtml }} />
        ) : (
          <span className="mdset-nv-empty">输入内容后自动实时渲染...</span>
        )}
      </div>
    </NodeViewWrapper>
  );
}

/** 块级 $$...$$ 公式就地渲染 NodeView */
export function MathBlockNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const latex = String(node.attrs.latex || '');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(latex);
  const [html, setHtml] = useState('');
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(latex);
  }, [latex]);

  useEffect(() => {
    let cancelled = false;
    const trimmed = latex.trim();
    if (!trimmed) {
      setHtml('');
      setRenderError(null);
      return;
    }

    void loadKatex()
      .then((katex) => {
        const out = katex.renderToString(trimmed, { displayMode: true, throwOnError: false });
        if (!cancelled) {
          setHtml(out);
          setRenderError(null);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setHtml('');
          setRenderError(String(err?.message ?? err ?? '公式渲染失败'));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [latex]);

  const commitDraft = () => {
    setEditing(false);
    if (draft.trim() !== latex.trim()) {
      updateAttributes({ latex: draft.trim() });
    }
  };

  return (
    <NodeViewWrapper className="mdset-math-block" contentEditable={false}>
      {editing && editor.isEditable ? (
        <div className="mdset-math-editor">
          <div className="mdset-nv-hdr">
            <span className="mdset-nv-badge">块级公式 ($$...$$)</span>
            <button type="button" className="r-btn r-btn-sm" onMouseDown={(e) => { e.preventDefault(); commitDraft(); }}>
              完成
            </button>
          </div>
          <textarea
            className="mdset-math-textarea"
            rows={Math.max(2, draft.split('\n').length)}
            value={draft}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                commitDraft();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setDraft(latex);
                setEditing(false);
              }
            }}
          />
        </div>
      ) : (
        <div
          className="mdset-math-block-view"
          title={editor.isEditable ? '点击就地编辑公式' : undefined}
          onClick={() => {
            if (editor.isEditable) setEditing(true);
          }}
        >
          {renderError ? (
            <pre className="mdset-nv-error">公式渲染失败: {renderError}</pre>
          ) : html ? (
            <div dangerouslySetInnerHTML={{ __html: html }} />
          ) : (
            <span className="mdset-nv-empty">空块级公式（点击编辑）</span>
          )}
        </div>
      )}
    </NodeViewWrapper>
  );
}

/** 行内 $...$ 公式就地渲染 NodeView */
export function InlineMathNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const latex = String(node.attrs.latex || '');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(latex);
  const [html, setHtml] = useState('');
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(latex);
  }, [latex]);

  useEffect(() => {
    let cancelled = false;
    const trimmed = latex.trim();
    if (!trimmed) {
      setHtml('');
      setRenderError(null);
      return;
    }

    void loadKatex()
      .then((katex) => {
        const out = katex.renderToString(trimmed, { displayMode: false, throwOnError: false });
        if (!cancelled) {
          setHtml(out);
          setRenderError(null);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setHtml('');
          setRenderError(String(err?.message ?? err ?? '公式错误'));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [latex]);

  const commitDraft = () => {
    setEditing(false);
    if (draft.trim() !== latex.trim()) {
      updateAttributes({ latex: draft.trim() });
    }
  };

  return (
    <NodeViewWrapper as="span" className="mdset-inline-math" contentEditable={false}>
      {editing && editor.isEditable ? (
        <input
          type="text"
          className="mdset-inline-math-input"
          value={draft}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitDraft();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setDraft(latex);
              setEditing(false);
            }
          }}
        />
      ) : (
        <span
          className="mdset-inline-math-view"
          title={editor.isEditable ? `行内公式: $${latex}$ (点击编辑)` : undefined}
          onClick={() => {
            if (editor.isEditable) setEditing(true);
          }}
        >
          {renderError ? (
            <code className="mdset-nv-error-inline">{renderError}</code>
          ) : html ? (
            <span dangerouslySetInnerHTML={{ __html: html }} />
          ) : (
            <code>${latex}$</code>
          )}
        </span>
      )}
    </NodeViewWrapper>
  );
}

/** 支持在所见即所得画布中拖拽右侧/右下角手柄实时调整图片宽度的 NodeView */
export function ResizableImageNodeView({ node, selected, editor, updateAttributes }: NodeViewProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const src = String(node.attrs.src || '');
  const alt = String(node.attrs.alt || '');
  const title = node.attrs.title ? String(node.attrs.title) : undefined;
  const savedWidth = typeof node.attrs.width === 'number' && node.attrs.width > 0 ? node.attrs.width : null;

  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const startRef = useRef<{ x: number; startW: number } | null>(null);

  const effectiveWidth = dragWidth ?? savedWidth;
  const canEdit = editor.isEditable;

  const handleResizePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!canEdit) return;
    e.preventDefault();
    e.stopPropagation();
    const currentW = imgRef.current?.getBoundingClientRect().width || savedWidth || 320;
    startRef.current = { x: e.clientX, startW: currentW };
    setDragWidth(Math.round(currentW));
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!startRef.current) return;
    const deltaX = e.clientX - startRef.current.x;
    const nextW = Math.round(Math.min(1600, Math.max(48, startRef.current.startW + deltaX)));
    setDragWidth(nextW);
  };

  const handleResizePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!startRef.current) return;
    const deltaX = e.clientX - startRef.current.x;
    const finalW = Math.round(Math.min(1600, Math.max(48, startRef.current.startW + deltaX)));
    startRef.current = null;
    setDragWidth(null);
    updateAttributes({ width: finalW });
  };

  return (
    <NodeViewWrapper
      as="span"
      className={`mdset-resizable-image-wrap${selected ? ' selected' : ''}${dragWidth !== null ? ' resizing' : ''}`}
      data-drag-handle=""
    >
      <span className="mdset-resizable-image-box" style={effectiveWidth ? { width: `${effectiveWidth}px` } : undefined}>
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          title={title}
          draggable={false}
          style={effectiveWidth ? { width: `${effectiveWidth}px` } : undefined}
        />

        {canEdit && (
          <>
            <div
              className="mdset-img-resize-edge"
              title="拖拽调整图片宽度"
              onPointerDown={handleResizePointerDown}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              onPointerCancel={handleResizePointerUp}
            />
            <div
              className="mdset-img-resize-corner"
              title="拖拽调整图片尺寸"
              onPointerDown={handleResizePointerDown}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              onPointerCancel={handleResizePointerUp}
            />
          </>
        )}

        {dragWidth !== null && <span className="mdset-img-size-badge">{dragWidth}px</span>}

        {canEdit && savedWidth !== null && dragWidth === null && (
          <button
            type="button"
            className="mdset-img-reset-btn"
            title={`恢复原始尺寸（当前 ${savedWidth}px）`}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              updateAttributes({ width: null });
            }}
          >
            <RotateCcw size={11} /> {savedWidth}px
          </button>
        )}
      </span>
    </NodeViewWrapper>
  );
}
