import { Fragment, Slice } from '@tiptap/pm/model';
import { EditorContent, useEditor } from '@tiptap/react';
import {
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  Heading,
  MessageSquarePlus,
  Minus,
  Plus,
  Table2,
  Trash2,
} from 'lucide-react';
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
  const [tableMenu, setTableMenu] = useState<{
    x: number;
    y: number;
    rows: number;
    cols: number;
    rowIndex: number;
    colIndex: number;
  } | null>(null);
  const tableMenuRef = useRef<HTMLDivElement | null>(null);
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
      // 粘贴紧密排版的纯文本时：仅以空行(\n\n)分段，段内单换行(\n)保留为硬换行(<br>)，避免每行变成独立 <p> 出现大空行
      clipboardTextParser: (text, $context, _plain, view) => {
        const normalized = text.replace(/\r\n?/g, '\n');
        const schema = view.state.schema;
        const marks = $context.marks();
        const blocks = normalized.split(/\n[ \t]*\n+/);
        const nodes: any[] = [];

        for (const block of blocks) {
          const lines = block.split('\n');
          const hasBlockSyntax = lines.some((l) => /^\s*(?:#{1,6}\s|[-*+]\s|\d+\.\s|>\s|\||```)/.test(l));
          if (hasBlockSyntax) {
            for (const line of lines) {
              nodes.push(schema.nodes.paragraph.create(null, line ? schema.text(line, marks) : null));
            }
          } else {
            const inlineNodes: any[] = [];
            lines.forEach((line, idx) => {
              if (idx > 0 && schema.nodes.hardBreak) {
                inlineNodes.push(schema.nodes.hardBreak.create());
              }
              if (line.length > 0) {
                inlineNodes.push(schema.text(line, marks));
              }
            });
            nodes.push(schema.nodes.paragraph.create(null, inlineNodes.length > 0 ? inlineNodes : null));
          }
        }

        const isSingleInlineLine = blocks.length === 1 && !normalized.includes('\n');
        return isSingleInlineLine
          ? new Slice(Fragment.from(nodes), 1, 1)
          : new Slice(Fragment.from(nodes), 0, 0);
      },
      // 粘贴外部 HTML（非 TipTap 内部 data-pm-slice）时，清理行间冗余的空占位 <p><br></p> / <div><br></div>
      transformPastedHTML: (html) => {
        if (!html || html.includes('data-pm-slice')) return html;
        try {
          const doc = new DOMParser().parseFromString(html, 'text/html');
          doc.body.querySelectorAll('p, div').forEach((el) => {
            if (el.querySelector('img, table, pre, ul, ol, hr, blockquote')) return;
            const text = (el.textContent ?? '').replace(/\u00A0/g, '').trim();
            if (text.length === 0) {
              el.remove();
            }
          });
          return doc.body.innerHTML;
        } catch {
          return html;
        }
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
        contextmenu: (view, event) => {
          if (readOnly) return false;
          const target = event.target as HTMLElement | null;
          const cellEl = target?.closest('td, th') as HTMLTableCellElement | null;
          if (!cellEl || !view.dom.contains(cellEl)) {
            setTableMenu(null);
            return false;
          }
          const tableEl = cellEl.closest('table');
          const rowEl = cellEl.closest('tr') as HTMLTableRowElement | null;
          if (!tableEl || !rowEl) return false;

          event.preventDefault();
          event.stopPropagation();

          // 将光标定位到右键点击的单元格内，确保后续行/列操作作用于用户指向的位置
          const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
          if (hit) {
            const tr = view.state.tr;
            const $pos = view.state.doc.resolve(hit.pos);
            let insideSameCell = false;
            for (let d = $pos.depth; d > 0; d--) {
              const name = $pos.node(d).type.name;
              if (name === 'tableCell' || name === 'tableHeader') {
                const { $from } = view.state.selection;
                if ($from.depth >= d && $from.node(d) === $pos.node(d)) {
                  insideSameCell = true;
                }
                break;
              }
            }
            if (!insideSameCell) {
              const sel = view.state.selection.constructor as unknown as {
                near: (pos: typeof $pos, bias?: number) => typeof view.state.selection;
              };
              view.dispatch(tr.setSelection(sel.near($pos, 1)));
            }
          }

          const allRows = Array.from(tableEl.querySelectorAll('tr'));
          const rows = allRows.length;
          const cols = Math.max(
            1,
            ...allRows.map((r) => Array.from(r.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH').length)
          );
          const rowIndex = Math.max(0, allRows.indexOf(rowEl)) + 1;
          const colIndex = Math.max(0, Array.from(rowEl.children).indexOf(cellEl)) + 1;

          const menuW = 214;
          const menuH = 332;
          const x = Math.min(Math.max(8, event.clientX), Math.max(8, window.innerWidth - menuW - 8));
          const y = Math.min(Math.max(8, event.clientY), Math.max(8, window.innerHeight - menuH - 8));

          setSelectionPill(null);
          setSlashTrigger(null);
          setTableMenu({ x, y, rows, cols, rowIndex, colIndex });
          return true;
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
        let imgFile: File | null = files && files.length > 0 ? Array.from(files).find((f) => f.type.startsWith('image/')) ?? null : null;
        if (!imgFile && event.clipboardData?.items) {
          for (const item of Array.from(event.clipboardData.items)) {
            if (item.kind === 'file' && item.type.startsWith('image/')) {
              imgFile = item.getAsFile();
              if (imgFile) break;
            }
          }
        }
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

  // 点击空白处、滚动或按 Esc 自动关闭表格右键菜单
  useEffect(() => {
    if (!tableMenu) return;
    const close = () => setTableMenu(null);
    const onPointerDown = (e: MouseEvent) => {
      if (tableMenuRef.current?.contains(e.target as Node)) return;
      close();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [tableMenu]);

  const refreshTableMenuStats = useCallback(() => {
    if (!editor || editor.isDestroyed) {
      setTableMenu(null);
      return;
    }
    const { from } = editor.state.selection;
    const $from = editor.state.doc.resolve(from);
    let tableNode: any = null;
    let rowIndex = 1;
    let colIndex = 1;
    for (let d = $from.depth; d > 0; d--) {
      const node = $from.node(d);
      if (node.type.name === 'tableRow' && d < $from.depth) {
        colIndex = $from.index(d) + 1;
      } else if (node.type.name === 'table') {
        tableNode = node;
        rowIndex = $from.index(d) + 1;
        break;
      }
    }
    if (!tableNode) {
      setTableMenu(null);
      return;
    }
    const rows = tableNode.childCount;
    let cols = 1;
    for (let i = 0; i < tableNode.childCount; i++) {
      cols = Math.max(cols, tableNode.child(i).childCount);
    }
    setTableMenu((prev) => (prev ? { ...prev, rows, cols, rowIndex, colIndex } : null));
  }, [editor]);

  const runTableAction = useCallback(
    (action: () => boolean, keepOpen = false) => {
      if (!editor) return;
      action();
      if (keepOpen) {
        requestAnimationFrame(refreshTableMenuStats);
      } else {
        setTableMenu(null);
      }
    },
    [editor, refreshTableMenuStats]
  );

  return (
    <>
      <article id="wysiwyg-article" className="md-prose">
        <EditorContent editor={editor} />
      </article>

      {tableMenu && editor && (
        <div
          ref={tableMenuRef}
          className="tree-context-menu table-context-menu"
          style={{ top: `${tableMenu.y}px`, left: `${tableMenu.x}px` }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="table-ctx-hdr">
            <span className="table-ctx-title">
              <Table2 size={13} /> 表格 {tableMenu.rows} × {tableMenu.cols}
            </span>
            <span className="table-ctx-pos">
              {tableMenu.rowIndex} 行 · {tableMenu.colIndex} 列
            </span>
          </div>

          <div className="table-ctx-steppers">
            <div className="table-ctx-stepper">
              <span>行数</span>
              <div className="table-ctx-step-btns">
                <button
                  type="button"
                  title="减少一行（删除当前行）"
                  disabled={tableMenu.rows <= 1}
                  onClick={() => runTableAction(() => editor.chain().focus().deleteRow().run(), true)}
                >
                  <Minus size={12} />
                </button>
                <b>{tableMenu.rows}</b>
                <button
                  type="button"
                  title="增加一行（在下方插入行）"
                  onClick={() => runTableAction(() => editor.chain().focus().addRowAfter().run(), true)}
                >
                  <Plus size={12} />
                </button>
              </div>
            </div>
            <div className="table-ctx-stepper">
              <span>列数</span>
              <div className="table-ctx-step-btns">
                <button
                  type="button"
                  title="减少一列（删除当前列）"
                  disabled={tableMenu.cols <= 1}
                  onClick={() => runTableAction(() => editor.chain().focus().deleteColumn().run(), true)}
                >
                  <Minus size={12} />
                </button>
                <b>{tableMenu.cols}</b>
                <button
                  type="button"
                  title="增加一列（在右侧插入列）"
                  onClick={() => runTableAction(() => editor.chain().focus().addColumnAfter().run(), true)}
                >
                  <Plus size={12} />
                </button>
              </div>
            </div>
          </div>

          <div className="tree-ctx-sep" />

          <button
            type="button"
            className="tree-ctx-item"
            onClick={() => runTableAction(() => editor.chain().focus().addRowBefore().run())}
          >
            <ArrowUpToLine size={13} /> 在上方插入行
          </button>
          <button
            type="button"
            className="tree-ctx-item"
            onClick={() => runTableAction(() => editor.chain().focus().addRowAfter().run())}
          >
            <ArrowDownToLine size={13} /> 在下方插入行
          </button>
          <button
            type="button"
            className="tree-ctx-item"
            disabled={tableMenu.rows <= 1}
            onClick={() => runTableAction(() => editor.chain().focus().deleteRow().run())}
          >
            <Trash2 size={13} /> 删除当前行
          </button>

          <div className="tree-ctx-sep" />

          <button
            type="button"
            className="tree-ctx-item"
            onClick={() => runTableAction(() => editor.chain().focus().addColumnBefore().run())}
          >
            <ArrowLeftToLine size={13} /> 在左侧插入列
          </button>
          <button
            type="button"
            className="tree-ctx-item"
            onClick={() => runTableAction(() => editor.chain().focus().addColumnAfter().run())}
          >
            <ArrowRightToLine size={13} /> 在右侧插入列
          </button>
          <button
            type="button"
            className="tree-ctx-item"
            disabled={tableMenu.cols <= 1}
            onClick={() => runTableAction(() => editor.chain().focus().deleteColumn().run())}
          >
            <Trash2 size={13} /> 删除当前列
          </button>

          <div className="tree-ctx-sep" />

          <button
            type="button"
            className="tree-ctx-item"
            onClick={() => runTableAction(() => editor.chain().focus().toggleHeaderRow().run())}
          >
            <Heading size={13} /> 切换表头行
          </button>
          <button
            type="button"
            className="tree-ctx-item danger"
            onClick={() => runTableAction(() => editor.chain().focus().deleteTable().run())}
          >
            <Trash2 size={13} /> 删除整个表格
          </button>
        </div>
      )}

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
