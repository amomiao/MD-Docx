import { EditorContent, useEditor } from '@tiptap/react';
import { MessageSquarePlus } from 'lucide-react';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { getWorkspaceBridge } from '../bridge/webViewBridge';
import {
  ANNOTATION_PLUGIN_KEY,
  extractAnchorFromSelection,
  resolveThreadInDoc,
} from '../editor/annotationAnchor';
import { buildMdSetExtensions } from '../editor/editorExtensions';
import {
  parseMarkdownToTipTapHtml,
  serializeSliceToMarkdown,
  serializeTipTapDocToMarkdown,
} from '../editor/markdownCodec';
import type { CommentAnchor, CommentThread, PageNode } from '../types/workspace';
import {
  SlashCommandMenu,
  type SlashMenuItem,
  type SlashTriggerState,
  buildSlashMenuItems,
  filterSlashItems,
} from './SlashCommandMenu';

export interface WysiwygEditorHandle {
  focus: (pos?: 'start' | 'end') => void;
  toggleBold: () => void;
  toggleItalic: () => void;
  toggleStrike: () => void;
  toggleCode: () => void;
  toggleHighlight: () => void;
  clearFormatting: () => void;
  setHeading: (level: 0 | 1 | 2 | 3 | 4 | 5 | 6) => void;
  toggleBulletList: () => void;
  toggleOrderedList: () => void;
  toggleTaskList: () => void;
  toggleBlockquote: () => void;
  insertCallout: (kind: 'info' | 'tip' | 'warning' | 'danger') => void;
  insertTable: (rows?: number, cols?: number) => void;
  addTableRowAfter: () => void;
  addTableColAfter: () => void;
  deleteTableRow: () => void;
  deleteTableCol: () => void;
  deleteTable: () => void;
  insertCodeBlock: (language?: string) => void;
  insertHorizontalRule: () => void;
  insertLink: (href: string, text?: string) => void;
  insertImage: (mdSrc: string, previewUrl: string, alt?: string) => void;
  insertMarkdownSnippet: (snippet: string) => void;
  indentList: () => void;
  outdentList: () => void;
  undo: () => void;
  redo: () => void;
  getSelectionAnchor: () => CommentAnchor | null;
  scrollToThread: (threadId: string) => void;
  scrollToHeadingIndex: (headingIndex: number) => void;
  getMarkdown: () => string;
  getHtml: () => string;
}

interface WysiwygEditorProps {
  markdown: string;
  reloadToken: number;
  lastEditOrigin?: 'disk' | 'wysiwyg' | 'source';
  readOnly?: boolean;
  comments: CommentThread[];
  activeThreadId: string | null;
  workspacePages?: PageNode[];
  placeholder?: string;
  resolveAssetUrl: (mdSrc: string) => string;
  onChangeMarkdown: (nextMd: string) => void;
  onUploadImageFile: (file: File) => Promise<{ mdSrc: string; previewUrl: string } | null>;
  onTriggerImageUpload?: () => void;
  onSelectCommentAnchor?: (anchor: CommentAnchor) => void;
  onClickThread?: (threadId: string) => void;
  onOrphanedIdsChange?: (ids: string[]) => void;
  onNavigateLink?: (href: string) => void;
}

interface DiagramBlock {
  kind: 'mermaid' | 'math';
  code: string;
  key: string;
}

function extractDiagramBlocks(md: string): DiagramBlock[] {
  const blocks: DiagramBlock[] = [];
  const regex = /```(mermaid|math|latex)\s*\n([\s\S]*?)```/gi;
  let match: RegExpExecArray | null = null;
  let idx = 0;
  while ((match = regex.exec(md)) !== null) {
    const lang = match[1].toLowerCase();
    blocks.push({
      kind: lang === 'mermaid' ? 'mermaid' : 'math',
      code: match[2].trim(),
      key: `${lang}-${idx++}`,
    });
  }
  return blocks;
}

function LazyDiagramPreview({ blocks }: { blocks: DiagramBlock[] }) {
  const [renderedMap, setRenderedMap] = useState<Record<string, string>>({});

  useEffect(() => {
    if (blocks.length === 0) return;
    let cancelled = false;

    const renderAll = async () => {
      const next: Record<string, string> = {};
      const hasMermaid = blocks.some((b) => b.kind === 'mermaid');
      const hasMath = blocks.some((b) => b.kind === 'math');

      let mermaidMod: any = null;
      let katexMod: any = null;
      if (hasMermaid) {
        mermaidMod = (await import('mermaid')).default;
        mermaidMod.initialize({ startOnLoad: false, theme: 'neutral', securityLevel: 'strict' });
      }
      if (hasMath) {
        await import('katex/dist/katex.min.css');
        katexMod = (await import('katex')).default;
      }

      for (const blk of blocks) {
        try {
          if (blk.kind === 'mermaid' && mermaidMod) {
            const { svg } = await mermaidMod.render(`mdset-mmd-${blk.key}-${Date.now()}`, blk.code);
            next[blk.key] = svg;
          } else if (blk.kind === 'math' && katexMod) {
            next[blk.key] = katexMod.renderToString(blk.code, {
              displayMode: true,
              throwOnError: false,
            });
          }
        } catch (err: any) {
          next[blk.key] = `<pre style="color:var(--danger);font-size:12px;">渲染失败: ${String(err?.message ?? err)}</pre>`;
        }
      }

      if (!cancelled) setRenderedMap(next);
    };

    void renderAll();
    return () => {
      cancelled = true;
    };
  }, [blocks]);

  if (blocks.length === 0) return null;

  return (
    <div className="mdset-diagram-strip">
      {blocks.map((blk) => (
        <div key={blk.key} className="mdset-diagram-card">
          <div className="mdset-diagram-label">
            {blk.kind === 'mermaid' ? 'Mermaid 图表实时渲染（离线引擎）' : 'LaTeX 公式实时渲染（KaTeX）'}
          </div>
          <div dangerouslySetInnerHTML={{ __html: renderedMap[blk.key] || '<span>渲染中...</span>' }} />
        </div>
      ))}
    </div>
  );
}

export const WysiwygEditor = forwardRef<WysiwygEditorHandle, WysiwygEditorProps>(function WysiwygEditor(
  {
    markdown,
    reloadToken,
    lastEditOrigin = 'disk',
    readOnly = false,
    comments,
    activeThreadId,
    workspacePages = [],
    placeholder,
    resolveAssetUrl,
    onChangeMarkdown,
    onUploadImageFile,
    onTriggerImageUpload,
    onSelectCommentAnchor,
    onClickThread,
    onOrphanedIdsChange,
    onNavigateLink,
  },
  ref
) {
  const suppressUpdateRef = useRef(false);
  const lastEmittedMdRef = useRef(markdown);
  const lastAppliedReloadTokenRef = useRef(reloadToken);
  const lastEditOriginRef = useRef(lastEditOrigin);
  lastEditOriginRef.current = lastEditOrigin;

  const [selectionPill, setSelectionPill] = useState<{ top: number; left: number; anchor: CommentAnchor } | null>(null);
  const isPointerSelectingRef = useRef(false);
  const selectionSettleTimerRef = useRef<number | null>(null);
  const onNavigateLinkRef = useRef(onNavigateLink);
  onNavigateLinkRef.current = onNavigateLink;
  const onSelectCommentAnchorRef = useRef(onSelectCommentAnchor);
  onSelectCommentAnchorRef.current = onSelectCommentAnchor;
  const [slashTrigger, setSlashTrigger] = useState<SlashTriggerState | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const dismissedSlashPosRef = useRef<number | null>(null);
  const slashStateRef = useRef<{ trigger: SlashTriggerState | null; items: SlashMenuItem[]; index: number }>({
    trigger: null,
    items: [],
    index: 0,
  });

  const extensions = useMemo(
    () =>
      buildMdSetExtensions({
        placeholder,
        onClickThread,
      }),
    [placeholder, onClickThread]
  );

  const handleImagePasteOrDrop = useCallback(
    async (file: File, targetEditor: any) => {
      if (readOnly) return;
      const uploaded = await onUploadImageFile(file);
      if (!uploaded) return;
      targetEditor
        .chain()
        .focus()
        .setImage({
          src: uploaded.previewUrl,
          alt: file.name.replace(/\.[^.]+$/, ''),
          mdSrc: uploaded.mdSrc,
        } as any)
        .run();
    },
    [onUploadImageFile, readOnly]
  );

  const executeSlashItemRef = useRef<(item: SlashMenuItem) => void>(() => {});

  const updateSlashDetection = useCallback((ed: any) => {
    if (readOnly || !ed.isEditable) {
      setSlashTrigger(null);
      return;
    }
    const { from, empty } = ed.state.selection;
    if (!empty) {
      setSlashTrigger(null);
      return;
    }
    const $from = ed.state.doc.resolve(from);
    if ($from.parent.type.name === 'codeBlock') {
      setSlashTrigger(null);
      return;
    }
    const textBefore = $from.parent.textBetween(0, $from.parentOffset, '\uFFFC', '\uFFFC');
    // 仅在段首或空白后输入 '/' 时唤起（URL、日期 2026/12/21、路径 a/b 绝不误触发）
    const match = /(?:^|[\s\u3000])\/([^\s/]*)$/.exec(textBefore);
    if (!match) {
      dismissedSlashPosRef.current = null;
      setSlashTrigger(null);
      return;
    }

    const query = match[1];
    const slashStart = from - query.length - 1;
    if (dismissedSlashPosRef.current === slashStart) {
      setSlashTrigger(null);
      return;
    }

    try {
      const coords = ed.view.coordsAtPos(from);
      setSlashTrigger({
        query,
        from: slashStart,
        to: from,
        top: coords.bottom,
        left: coords.left,
      });
      setSlashIndex(0);
    } catch {
      setSlashTrigger(null);
    }
  }, [readOnly]);

  const editor = useEditor({
    extensions,
    editable: !readOnly,
    content: parseMarkdownToTipTapHtml(markdown, resolveAssetUrl),
    editorProps: {
      attributes: {
        class: 'mdset-prosemirror',
      },
      // Ctrl+C 复制所见即所得选区时，剪贴板纯文本自动输出标准 Markdown 语法（不再丢失格式）
      clipboardTextSerializer: (slice, view): string => {
        return serializeSliceToMarkdown(view.state.schema, slice);
      },
      handleDOMEvents: {
        mousedown: (_view, event) => {
          const target = event.target as HTMLElement | null;
          if (target?.closest('#selection-comment-pill')) return false;
          isPointerSelectingRef.current = true;
          if (selectionSettleTimerRef.current !== null) {
            window.clearTimeout(selectionSettleTimerRef.current);
            selectionSettleTimerRef.current = null;
          }
          setSelectionPill(null);
          return false;
        },
        click: (_view, event) => {
          if (!(event.ctrlKey || event.metaKey)) return false;
          const target = event.target as HTMLElement | null;
          const linkEl = target?.closest('a[href]') as HTMLAnchorElement | null;
          if (!linkEl) return false;
          const rawHref = linkEl.getAttribute('href') || '';
          if (!rawHref) return false;
          event.preventDefault();
          event.stopPropagation();
          onNavigateLinkRef.current?.(rawHref);
          return true;
        },
      },
      handleKeyDown: (_view, event) => {
        const st = slashStateRef.current;
        if (!st.trigger || st.items.length === 0) return false;
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setSlashIndex((i) => (i + 1) % st.items.length);
          return true;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          setSlashIndex((i) => (i - 1 + st.items.length) % st.items.length);
          return true;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          event.preventDefault();
          const chosen = st.items[st.index] ?? st.items[0];
          if (chosen) executeSlashItemRef.current(chosen);
          return true;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          dismissedSlashPosRef.current = st.trigger.from;
          setSlashTrigger(null);
          return true;
        }
        return false;
      },
      handlePaste: (_view, event) => {
        const files = event.clipboardData?.files;
        if (!files || files.length === 0) return false;
        const imgFile = Array.from(files).find((f) => f.type.startsWith('image/'));
        if (!imgFile) return false;
        event.preventDefault();
        if (editor) void handleImagePasteOrDrop(imgFile, editor);
        return true;
      },
      handleDrop: (_view, event) => {
        const files = event.dataTransfer?.files;
        if (!files || files.length === 0) return false;
        const imgFile = Array.from(files).find((f) => f.type.startsWith('image/'));
        if (!imgFile) return false;
        event.preventDefault();
        if (editor) void handleImagePasteOrDrop(imgFile, editor);
        return true;
      },
    },
    onUpdate: ({ editor: ed }) => {
      if (suppressUpdateRef.current) return;
      // 严防源码编辑态被未聚焦的所见即所得视图反写覆盖
      if (lastEditOriginRef.current === 'source' && !ed.isFocused) return;
      const nextMd = serializeTipTapDocToMarkdown(ed.state.doc);
      lastEmittedMdRef.current = nextMd;
      onChangeMarkdown(nextMd);
      updateSlashDetection(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => {
      updateSlashDetection(ed);
      if (selectionSettleTimerRef.current !== null) {
        window.clearTimeout(selectionSettleTimerRef.current);
        selectionSettleTimerRef.current = null;
      }
      if (!onSelectCommentAnchorRef.current || readOnly) {
        setSelectionPill(null);
        return;
      }
      const { from, to, empty } = ed.state.selection;
      const selectedText = empty ? '' : ed.state.doc.textBetween(from, to, ' ').trim();
      if (empty || selectedText.length === 0) {
        setSelectionPill(null);
        return;
      }
      // 鼠标拖选未松开时不弹出，降低敏感度避免打扰阅读与划选
      if (isPointerSelectingRef.current) {
        setSelectionPill(null);
        return;
      }
      // 键盘选区稳定 380ms 后再弹出批注按钮
      selectionSettleTimerRef.current = window.setTimeout(() => {
        selectionSettleTimerRef.current = null;
        if (!ed || ed.isDestroyed || isPointerSelectingRef.current || readOnly || !onSelectCommentAnchorRef.current) {
          setSelectionPill(null);
          return;
        }
        const sel = ed.state.selection;
        const settledText = sel.empty ? '' : ed.state.doc.textBetween(sel.from, sel.to, ' ').trim();
        if (sel.empty || settledText.length === 0) {
          setSelectionPill(null);
          return;
        }
        const anchor = extractAnchorFromSelection(ed.state.doc, sel.from, sel.to);
        if (!anchor || anchor.quote.trim().length === 0) {
          setSelectionPill(null);
          return;
        }
        try {
          const coords = ed.view.coordsAtPos(sel.to);
          setSelectionPill({
            top: Math.max(48, coords.top - 42),
            left: Math.min(window.innerWidth - 140, Math.max(20, coords.left - 32)),
            anchor,
          });
        } catch {
          setSelectionPill(null);
        }
      }, 380);
    },
    onBlur: () => {
      if (selectionSettleTimerRef.current !== null) {
        window.clearTimeout(selectionSettleTimerRef.current);
        selectionSettleTimerRef.current = null;
      }
      window.setTimeout(() => setSelectionPill(null), 120);
    },
  });

  // 鼠标抬起后稳定 180ms 再校验是否有效划选，彻底避免拖选过程误触发与空选区误弹出
  useEffect(() => {
    const handleWindowMouseUp = () => {
      if (!isPointerSelectingRef.current) return;
      isPointerSelectingRef.current = false;
      if (selectionSettleTimerRef.current !== null) {
        window.clearTimeout(selectionSettleTimerRef.current);
      }
      selectionSettleTimerRef.current = window.setTimeout(() => {
        selectionSettleTimerRef.current = null;
        if (!editor || editor.isDestroyed || readOnly || !onSelectCommentAnchorRef.current) {
          setSelectionPill(null);
          return;
        }
        const sel = editor.state.selection;
        const settledText = sel.empty ? '' : editor.state.doc.textBetween(sel.from, sel.to, ' ').trim();
        if (sel.empty || settledText.length === 0) {
          setSelectionPill(null);
          return;
        }
        const anchor = extractAnchorFromSelection(editor.state.doc, sel.from, sel.to);
        if (!anchor || anchor.quote.trim().length === 0) {
          setSelectionPill(null);
          return;
        }
        try {
          const coords = editor.view.coordsAtPos(sel.to);
          setSelectionPill({
            top: Math.max(48, coords.top - 42),
            left: Math.min(window.innerWidth - 140, Math.max(20, coords.left - 32)),
            anchor,
          });
        } catch {
          setSelectionPill(null);
        }
      }, 180);
    };

    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => {
      window.removeEventListener('mouseup', handleWindowMouseUp);
      if (selectionSettleTimerRef.current !== null) {
        window.clearTimeout(selectionSettleTimerRef.current);
      }
    };
  }, [editor, readOnly]);

  // Build & filter AFFiNE-style slash menu items dynamically (including live workspace pages!)
  const allSlashItems = useMemo(
    () =>
      buildSlashMenuItems({
        pages: workspacePages,
        onInsertPageLink: (page) => {
          const fileName = page.path.split('/').pop() || page.path;
          editor?.chain().focus().insertContent(`<a href="./${fileName}">${page.title}</a> `).run();
        },
        onHeading: (level) => editor?.chain().focus().toggleHeading({ level }).run(),
        onTaskList: () => editor?.chain().focus().toggleTaskList().run(),
        onBulletList: () => editor?.chain().focus().toggleBulletList().run(),
        onOrderedList: () => editor?.chain().focus().toggleOrderedList().run(),
        onTable: () => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
        onCodeBlock: () => editor?.chain().focus().toggleCodeBlock({ language: 'ts' }).run(),
        onBlockquote: () => editor?.chain().focus().toggleBlockquote().run(),
        onHorizontalRule: () => editor?.chain().focus().setHorizontalRule().run(),
        onCallout: (kind) =>
          editor
            ?.chain()
            .focus()
            .insertContent({
              type: 'callout',
              attrs: { calloutType: kind },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: '' }] }],
            })
            .run(),
        onMermaid: () => {
          const html = parseMarkdownToTipTapHtml('```mermaid\nflowchart LR\n  A[开始] --> B[完成]\n```\n', resolveAssetUrl);
          editor?.chain().focus().insertContent(html).run();
        },
        onMath: () => {
          const html = parseMarkdownToTipTapHtml('```math\nE = mc^2\n```\n', resolveAssetUrl);
          editor?.chain().focus().insertContent(html).run();
        },
        onImage: () => onTriggerImageUpload?.(),
        onTimestamp: () => {
          editor?.chain().focus().insertContent(new Date().toLocaleString('zh-CN', { hour12: false })).run();
        },
      }),
    [editor, workspacePages, resolveAssetUrl, onTriggerImageUpload]
  );

  const filteredSlashItems = useMemo(
    () => (slashTrigger ? filterSlashItems(allSlashItems, slashTrigger.query) : []),
    [slashTrigger, allSlashItems]
  );

  slashStateRef.current = {
    trigger: slashTrigger,
    items: filteredSlashItems,
    index: Math.min(slashIndex, Math.max(0, filteredSlashItems.length - 1)),
  };

  const executeSlashItem = useCallback(
    (item: SlashMenuItem) => {
      if (!editor || !slashTrigger) return;
      editor.chain().focus().deleteRange({ from: slashTrigger.from, to: slashTrigger.to }).run();
      setSlashTrigger(null);
      item.run();
    },
    [editor, slashTrigger]
  );
  executeSlashItemRef.current = executeSlashItem;

  // Sync editable state
  useEffect(() => {
    if (editor) editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  // 仅在显式切页/外部加载(reloadToken变化)或源码编辑时同步，严禁在 WYSIWYG 正常打字/自动保存时触发 setContent 导致光标弹到末尾！
  useEffect(() => {
    if (!editor) return;
    const isExplicitReload = reloadToken !== lastAppliedReloadTokenRef.current;
    if (!isExplicitReload && (lastEditOrigin === 'wysiwyg' || markdown === lastEmittedMdRef.current)) {
      return;
    }
    lastAppliedReloadTokenRef.current = reloadToken;

    const applySync = () => {
      suppressUpdateRef.current = true;
      const html = parseMarkdownToTipTapHtml(markdown, resolveAssetUrl);
      editor.commands.setContent(html, false);
      lastEmittedMdRef.current = markdown;
      queueMicrotask(() => {
        suppressUpdateRef.current = false;
      });
    };

    if (!isExplicitReload && lastEditOrigin === 'source') {
      const timer = window.setTimeout(applySync, 160);
      return () => window.clearTimeout(timer);
    }
    applySync();
  }, [editor, markdown, reloadToken, lastEditOrigin, resolveAssetUrl]);

  // Sync sidecar comments into ProseMirror DecorationSet (zero DOM mutation)
  useEffect(() => {
    if (!editor) return;
    const tr = editor.state.tr.setMeta(ANNOTATION_PLUGIN_KEY, {
      threads: comments,
      activeThreadId,
    });
    editor.view.dispatch(tr);
    const pluginState = ANNOTATION_PLUGIN_KEY.getState(editor.state);
    if (pluginState && onOrphanedIdsChange) {
      onOrphanedIdsChange(Array.from(pluginState.orphanedIds));
    }
  }, [editor, comments, activeThreadId, reloadToken, onOrphanedIdsChange]);

  useImperativeHandle(
    ref,
    () => ({
      focus: (pos = 'end') => editor?.commands.focus(pos),
      toggleBold: () => editor?.chain().focus().toggleBold().run(),
      toggleItalic: () => editor?.chain().focus().toggleItalic().run(),
      toggleStrike: () => editor?.chain().focus().toggleStrike().run(),
      toggleCode: () => editor?.chain().focus().toggleCode().run(),
      toggleHighlight: () => editor?.chain().focus().toggleHighlight().run(),
      clearFormatting: () => editor?.chain().focus().unsetAllMarks().clearNodes().run(),
      setHeading: (level) => {
        if (!editor) return;
        if (level === 0) editor.chain().focus().setParagraph().run();
        else editor.chain().focus().toggleHeading({ level }).run();
      },
      toggleBulletList: () => editor?.chain().focus().toggleBulletList().run(),
      toggleOrderedList: () => editor?.chain().focus().toggleOrderedList().run(),
      toggleTaskList: () => editor?.chain().focus().toggleTaskList().run(),
      toggleBlockquote: () => editor?.chain().focus().toggleBlockquote().run(),
      insertCallout: (kind) => {
        editor
          ?.chain()
          .focus()
          .insertContent({
            type: 'callout',
            attrs: { calloutType: kind },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: '在此输入提示内容...' }] }],
          })
          .run();
      },
      insertTable: (rows = 3, cols = 3) => {
        editor?.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
      },
      addTableRowAfter: () => editor?.chain().focus().addRowAfter().run(),
      addTableColAfter: () => editor?.chain().focus().addColumnAfter().run(),
      deleteTableRow: () => editor?.chain().focus().deleteRow().run(),
      deleteTableCol: () => editor?.chain().focus().deleteColumn().run(),
      deleteTable: () => editor?.chain().focus().deleteTable().run(),
      insertCodeBlock: (language = 'ts') => {
        editor?.chain().focus().toggleCodeBlock({ language }).run();
      },
      insertHorizontalRule: () => editor?.chain().focus().setHorizontalRule().run(),
      insertLink: (href, text) => {
        if (!editor) return;
        if (editor.state.selection.empty && text) {
          editor.chain().focus().insertContent(`<a href="${href}">${text}</a>`).run();
        } else {
          editor.chain().focus().setLink({ href }).run();
        }
      },
      insertImage: (mdSrc, previewUrl, alt = 'image') => {
        editor?.chain().focus().setImage({ src: previewUrl, alt, mdSrc } as any).run();
      },
      insertMarkdownSnippet: (snippet) => {
        if (!editor) return;
        const html = parseMarkdownToTipTapHtml(snippet, resolveAssetUrl);
        editor.chain().focus().insertContent(html).run();
      },
      indentList: () => {
        if (!editor) return;
        if (!editor.chain().focus().sinkListItem('listItem').run()) {
          editor.chain().focus().sinkListItem('taskItem').run();
        }
      },
      outdentList: () => {
        if (!editor) return;
        if (!editor.chain().focus().liftListItem('listItem').run()) {
          editor.chain().focus().liftListItem('taskItem').run();
        }
      },
      undo: () => editor?.chain().focus().undo().run(),
      redo: () => editor?.chain().focus().redo().run(),
      getSelectionAnchor: () => {
        if (!editor) return null;
        const { from, to } = editor.state.selection;
        return extractAnchorFromSelection(editor.state.doc, from, to);
      },
      scrollToThread: (threadId) => {
        if (!editor) return;
        const thread = comments.find((c) => c.id === threadId);
        if (!thread) return;
        const hit = resolveThreadInDoc(editor.state.doc, thread);
        if (!hit) return;
        editor.chain().focus().setTextSelection({ from: hit.pmFrom, to: hit.pmTo }).scrollIntoView().run();
      },
      scrollToHeadingIndex: (headingIndex) => {
        if (!editor) return;
        const headings = editor.view.dom.querySelectorAll('h1, h2, h3, h4, h5, h6');
        const target = headings[headingIndex] as HTMLElement | undefined;
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
      getMarkdown: () => (editor ? serializeTipTapDocToMarkdown(editor.state.doc) : markdown),
      getHtml: () => (editor ? editor.getHTML() : ''),
    }),
    [editor, comments, markdown, resolveAssetUrl]
  );

  const diagramBlocks = useMemo(() => extractDiagramBlocks(markdown), [markdown]);

  return (
    <>
      <article id="wysiwyg-article" className="md-prose">
        <EditorContent editor={editor} />
        <LazyDiagramPreview blocks={diagramBlocks} />
      </article>

      {slashTrigger && filteredSlashItems.length > 0 && (
        <SlashCommandMenu
          trigger={slashTrigger}
          items={filteredSlashItems}
          activeIndex={slashStateRef.current.index}
          onSelect={executeSlashItem}
          onHoverIndex={setSlashIndex}
        />
      )}

      {selectionPill && onSelectCommentAnchor && (
        <div
          id="selection-comment-pill"
          className="visible"
          style={{ top: `${selectionPill.top}px`, left: `${selectionPill.left}px` }}
        >
          <button
            type="button"
            className="r-btn r-btn-sm"
            style={{ color: 'var(--brand-primary)', fontWeight: 600 }}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelectCommentAnchor(selectionPill.anchor);
              setSelectionPill(null);
            }}
          >
            <MessageSquarePlus size={13} /> 批注
          </button>
        </div>
      )}
    </>
  );
});

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(reader.error ?? new Error('文件读取失败'));
    reader.readAsDataURL(file);
  });
}

export async function uploadImageViaBridge(file: File, useQuickNote = false, useDefaultVault = false) {
  const base64 = await fileToBase64(file);
  const bridge = getWorkspaceBridge();
  const res = useQuickNote
    ? await bridge.saveQuickNoteAsset(file.name || 'clipboard.png', base64, useDefaultVault)
    : await bridge.saveAsset(file.name || 'clipboard.png', base64);
  return {
    mdSrc: `../${res.relativePath}`,
    previewUrl: res.previewUrl,
  };
}
