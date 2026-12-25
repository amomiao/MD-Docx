import { Extension, InputRule, Node, PasteRule, getMarksBetween, mergeAttributes } from '@tiptap/core';
import Code from '@tiptap/extension-code';
import CodeBlock from '@tiptap/extension-code-block';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { MarkType } from '@tiptap/pm/model';
import Table from '@tiptap/extension-table';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TableRow from '@tiptap/extension-table-row';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { ReactNodeViewRenderer } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  InlineMathNodeView,
  MathBlockNodeView,
  ResizableImageNodeView,
  RichCodeBlockNodeView,
} from './DiagramAndMathNodeViews';
import { createAnnotationDecorationPlugin } from './annotationAnchor';

/** 结构化 GitHub Callout 块节点（> [!INFO|TIP|WARNING|DANGER]） */
export const CalloutNode = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      calloutType: {
        default: 'info',
        parseHTML: (el) => el.getAttribute('data-callout') || 'info',
        renderHTML: (attrs) => ({
          'data-callout': attrs.calloutType,
          class: `callout callout-${attrs.calloutType}`,
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-callout]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes), 0];
  },
});

/** 双源隔离图片节点：mdSrc 保存纯净相对路径，src 仅用于 WebView2 渲染，width 支持拖拽调宽 */
export function createMdImageNode(enableNodeView = true) {
  return Image.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        mdSrc: {
          default: null,
          parseHTML: (el) => el.getAttribute('data-md-src') || el.getAttribute('src'),
          renderHTML: (attrs) => (attrs.mdSrc ? { 'data-md-src': attrs.mdSrc } : {}),
        },
        width: {
          default: null,
          parseHTML: (el) => {
            const raw = el.getAttribute('width') || el.style?.width || '';
            const parsed = Number.parseInt(raw, 10);
            return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
          },
          renderHTML: (attrs) =>
            typeof attrs.width === 'number' && attrs.width > 0
              ? { width: String(attrs.width), style: `width: ${attrs.width}px` }
              : {},
        },
      };
    },
    ...(enableNodeView
      ? {
          addNodeView() {
            return ReactNodeViewRenderer(ResizableImageNodeView);
          },
        }
      : {}),
  });
}

/** 受控目录锚块原子节点（无损往返保留 <!-- mdset:toc:start/end -->，避免 WYSIWYG 保存擦除） */
export const TocMarkerNode = Node.create({
  name: 'tocMarker',
  group: 'block',
  atom: true,
  selectable: false,
  draggable: false,

  addAttributes() {
    return {
      markerKind: {
        default: 'start',
        parseHTML: (el) => (el.getAttribute('data-mdset-toc-marker') === 'end' ? 'end' : 'start'),
        renderHTML: (attrs) => ({
          'data-mdset-toc-marker': attrs.markerKind === 'end' ? 'end' : 'start',
          class: 'mdset-toc-marker',
          contenteditable: 'false',
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-mdset-toc-marker]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes)];
  },
});

function safeDecodeAttr(raw: string | null): string {
  if (!raw) return '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** 块级公式 $$...$$ 原子节点（支持 TipTap React NodeView 就地渲染与点击编辑） */
export function createMathBlockNode(enableNodeView = true) {
  return Node.create({
    name: 'mathBlock',
    group: 'block',
    atom: true,
    selectable: true,

    addAttributes() {
      return {
        latex: {
          default: '',
          parseHTML: (el) => safeDecodeAttr(el.getAttribute('data-mdset-math-block')),
          renderHTML: (attrs) => ({
            'data-mdset-math-block': encodeURIComponent(String(attrs.latex || '')),
            class: 'mdset-math-block',
          }),
        },
      };
    },

    parseHTML() {
      return [{ tag: 'div[data-mdset-math-block]' }];
    },

    renderHTML({ HTMLAttributes }) {
      return ['div', mergeAttributes(HTMLAttributes)];
    },

    ...(enableNodeView
      ? {
          addNodeView() {
            return ReactNodeViewRenderer(MathBlockNodeView);
          },
        }
      : {}),
  });
}

/** 行内公式 $...$ 原子节点（支持 TipTap React NodeView 就地渲染与点击编辑） */
export function createInlineMathNode(enableNodeView = true) {
  return Node.create({
    name: 'inlineMath',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,

    addAttributes() {
      return {
        latex: {
          default: '',
          parseHTML: (el) => safeDecodeAttr(el.getAttribute('data-mdset-inline-math')),
          renderHTML: (attrs) => ({
            'data-mdset-inline-math': encodeURIComponent(String(attrs.latex || '')),
            class: 'mdset-inline-math',
          }),
        },
      };
    },

    parseHTML() {
      return [{ tag: 'span[data-mdset-inline-math]' }];
    },

    renderHTML({ HTMLAttributes }) {
      return ['span', mergeAttributes(HTMLAttributes)];
    },

    ...(enableNodeView
      ? {
          addNodeView() {
            return ReactNodeViewRenderer(InlineMathNodeView);
          },
        }
      : {}),
  });
}

const LIST_WRAPPER_TYPES = new Set(['bulletList', 'orderedList', 'taskList']);
const LIST_ITEM_TYPES = new Set(['listItem', 'taskItem']);
const INVISIBLE_TEXT_RE = /(?:\s|\u00A0|\u200B|\u200C|\u200D|\uFEFF)/g;

/** 判断文本块是否实质为空（兼容空格、NBSP 与 WebView2/输入法残留的零宽字符） */
function isEffectivelyEmptyTextblock(node: { isTextblock: boolean; childCount: number; forEach: (cb: (child: any) => void) => void }): boolean {
  if (!node.isTextblock) return false;
  let empty = true;
  node.forEach((child) => {
    if (!empty) return;
    if (child.isText) {
      if ((child.text || '').replace(INVISIBLE_TEXT_RE, '').length > 0) {
        empty = false;
      }
    } else {
      // 存在图片、行内公式等非文本内联节点，视为非空
      empty = false;
    }
  });
  return empty;
}

/** 将空嵌套列表项安全退回/移除（覆盖空项、不可见空白项、带子列表的空项、段首非空项、顶层项与项内多余空段） */
function handleSmartListBackspace(editor: any): boolean {
  const { state, view } = editor;
  if (view?.composing) return false;

  const { selection } = state;
  if (!selection.empty) return false;

  const { $from } = selection;
  if (!$from.parent.isTextblock) return false;

  // 场景 0：顶层空段落紧跟在列表之后（如刚对顶级 "2. {空}" 按一次 Backspace 退成空 <p>，再按 Backspace 时）
  // 直接删除该空段落并回到上一列表项末尾，彻底杜绝 ProseMirror 默认 joinBackward 将 "2." 复活
  if ($from.depth === 1 && isEffectivelyEmptyTextblock($from.parent)) {
    const idxInDoc = $from.index(0);
    if (idxInDoc > 0) {
      const prevSibling = state.doc.child(idxInDoc - 1);
      if (LIST_WRAPPER_TYPES.has(prevSibling.type.name)) {
        const pFrom = $from.before(1);
        const pTo = $from.after(1);
        const tr = state.tr.delete(pFrom, pTo);
        const targetPos = Math.min(Math.max(1, pFrom - 1), tr.doc.content.size);
        tr.setSelection(TextSelection.near(tr.doc.resolve(targetPos), -1));
        view.dispatch(tr.scrollIntoView());
        return true;
      }
    }
  }

  // 查找最近的 listItem / taskItem 祖先节点
  let itemDepth = -1;
  for (let d = $from.depth; d > 0; d--) {
    if (LIST_ITEM_TYPES.has($from.node(d).type.name)) {
      itemDepth = d;
      break;
    }
  }
  if (itemDepth < 1) return false;

  const itemNode = $from.node(itemDepth);
  const itemTypeName = itemNode.type.name;
  const listDepth = itemDepth - 1;
  const listNode = $from.node(listDepth);
  if (!LIST_WRAPPER_TYPES.has(listNode.type.name)) return false;

  // 判断当前 listItem 内部光标所在段落是否是其首块（而非项内追加的第二段/子块）
  const isFirstBlockInItem = itemNode.firstChild === $from.parent && $from.depth === itemDepth + 1;
  const isParentEmpty = isEffectivelyEmptyTextblock($from.parent);

  // 场景 A：项内非首块的空段落（如 <li><p>文字</p><p></p></li>） -> 仅删除该空段落，绝不触碰「文字」
  if (!isFirstBlockInItem && isParentEmpty && $from.depth === itemDepth + 1) {
    const pFrom = $from.before($from.depth);
    const pTo = $from.after($from.depth);
    const tr = state.tr.delete(pFrom, pTo);
    const targetPos = Math.min(Math.max(1, pFrom - 1), tr.doc.content.size);
    tr.setSelection(TextSelection.near(tr.doc.resolve(targetPos), -1));
    view.dispatch(tr.scrollIntoView());
    return true;
  }

  if (!isFirstBlockInItem) return false;

  // 场景 B：光标位于非空列表项的首字符之前（$from.parentOffset === 0） -> 优先提升一层（取消一级缩进），避免散落成裸 <p> 或误合并
  if (!isParentEmpty) {
    if ($from.parentOffset !== 0) return false;
    return Boolean(editor.commands.liftListItem(itemTypeName));
  }

  // 以下均确认：光标位于 listItem/taskItem 的首块，且该首块实质为空
  let isNested = false;
  for (let d = listDepth - 1; d > 0; d--) {
    const ancestorName = $from.node(d).type.name;
    if (LIST_ITEM_TYPES.has(ancestorName) || LIST_WRAPPER_TYPES.has(ancestorName)) {
      isNested = true;
      break;
    }
  }

  // 场景 C：顶层空列表项（无子项时） -> 退回为普通空段落，绝不吞并上一行正文
  if (!isNested && itemNode.childCount === 1) {
    return Boolean(editor.commands.liftListItem(itemTypeName));
  }

  // 场景 D：空列表项自身还有嵌套子列表/后续子块 -> 剥离空壳并保留子项，绝不误删父级文字
  if (itemNode.childCount > 1) {
    const itemFrom = $from.before(itemDepth);
    const itemTo = $from.after(itemDepth);
    const secondChild = itemNode.child(1);

    // 若第二个子节点是同类/兼容列表，将其中的 listItem/taskItem 直接提升到当前列表层级
    if (LIST_WRAPPER_TYPES.has(secondChild.type.name) && secondChild.type.name === listNode.type.name) {
      const promotedItems: any[] = [];
      for (let i = 0; i < secondChild.childCount; i++) {
        promotedItems.push(secondChild.child(i));
      }
      // 若还有第 3+ 个块，挂在最后一个被提升项内部以免丢失内容
      if (itemNode.childCount > 2 && promotedItems.length > 0) {
        const tail: any[] = [];
        for (let i = 2; i < itemNode.childCount; i++) {
          tail.push(itemNode.child(i));
        }
        const lastPromoted = promotedItems[promotedItems.length - 1];
        const mergedContent = lastPromoted.content.append(state.schema.nodes.paragraph ? lastPromoted.content.constructor.from(tail) : lastPromoted.content);
        promotedItems[promotedItems.length - 1] = lastPromoted.type.create(lastPromoted.attrs, mergedContent);
      }

      const tr = state.tr.replaceWith(itemFrom, itemTo, promotedItems);
      const cursorTarget = Math.min(Math.max(1, itemFrom + 1), tr.doc.content.size);
      tr.setSelection(TextSelection.near(tr.doc.resolve(cursorTarget), 1));
      view.dispatch(tr.scrollIntoView());
      return true;
    }

    // 其他情况（如不同类型子列表）：仅删除该空首段，保留后续子块在原位置，或交给 liftListItem 安全提升
    return Boolean(editor.commands.liftListItem(itemTypeName));
  }

  // 场景 E：嵌套空列表项且无子块 -> 直接删除空子节点本身（若其子列表变空则连同容器一并清理），光标落回上一行末尾
  const deleteFrom = listNode.childCount === 1 ? $from.before(listDepth) : $from.before(itemDepth);
  const deleteTo = listNode.childCount === 1 ? $from.after(listDepth) : $from.after(itemDepth);

  const tr = state.tr.delete(deleteFrom, deleteTo);
  const targetPos = Math.min(Math.max(1, deleteFrom - 1), tr.doc.content.size);
  tr.setSelection(TextSelection.near(tr.doc.resolve(targetPos), -1));
  view.dispatch(tr.scrollIntoView());
  return true;
}

/** 修复空嵌套列表项（如 1. 文字 / a. {光标}）按 Backspace 误删父级文字的问题：全覆盖多种嵌套结构与不可见字符 */
export const EmptyListItemBackspaceExtension = Extension.create({
  name: 'mdsetEmptyListItemBackspace',
  priority: 1000,

  addKeyboardShortcuts() {
    return {
      Backspace: () => handleSmartListBackspace(this.editor),
      'Shift-Backspace': () => handleSmartListBackspace(this.editor),
    };
  },
});

/** 旁路批注 DecorationSet 扩展（零正文污染） */
export function createSidecarAnnotationExtension(onClickThread?: (threadId: string) => void) {
  return Extension.create({
    name: 'mdsetSidecarAnnotations',
    addProseMirrorPlugins() {
      return [createAnnotationDecorationPlugin(onClickThread)];
    },
  });
}

/**
 * 安全行内代码 Mark：
 * 修复 @tiptap/extension-code 默认 inputRegex/pasteRegex `/(^|[^`])`([^`]+)`(?!`)/`
 * 会把前置非空白字符（如中文顿号 `、`、逗号 `，`、字母等）误并入删除区间，
 * 导致 `` `AAA`、`BBB `` 闭合反引号时吞掉 `、` 并把两段 code mark 合并的缺陷。
 */
const SAFE_INLINE_CODE_INPUT_RE = /(?<!`)`([^`\n]+)`$/;
const SAFE_INLINE_CODE_PASTE_RE = /(?<!`)`([^`\n]+)`(?!`)/g;

function applySafeCodeMark(
  markType: MarkType,
  state: { doc: Parameters<typeof getMarksBetween>[2]; tr: any },
  range: { from: number; to: number },
  capture: string | undefined
) {
  if (!capture) return null;

  // 若命中区间已处于与 code 互斥的 mark（或已处于 code 自身内部）则跳过
  const conflictingMarks = getMarksBetween(range.from, range.to, state.doc).filter((item) => {
    if (item.mark.type === markType) {
      return item.to > range.from && item.from < range.to;
    }
    const excluded = (item.mark.type as unknown as { excluded?: unknown[] }).excluded ?? [];
    return excluded.includes(markType) && item.to > range.from + 1;
  });
  if (conflictingMarks.length > 0) return null;

  const { tr } = state;
  const textStart = range.from + 1;
  const textEnd = textStart + capture.length;

  // InputRule 执行时尚未插入闭合反引号（textEnd === range.to）；PasteRule 中闭合反引号已存在（textEnd < range.to）
  if (textEnd < range.to) {
    tr.delete(textEnd, range.to);
  }
  // 仅删除开启反引号，绝不触碰前置字符（如 `、`、`，` 等）
  tr.delete(range.from, textStart);
  tr.addMark(range.from, range.from + capture.length, markType.create());
  tr.removeStoredMark(markType);
  return undefined;
}

const SAFE_CODE_MIDDLE_PLUGIN_KEY = new PluginKey('mdsetSafeCodeMiddleInsert');

export const SafeCodeMark = Code.extend({
  addInputRules() {
    return [
      new InputRule({
        find: SAFE_INLINE_CODE_INPUT_RE,
        handler: ({ state, range, match }) => applySafeCodeMark(this.type, state, range, match[1]),
      }),
    ];
  },

  addPasteRules() {
    return [
      new PasteRule({
        find: SAFE_INLINE_CODE_PASTE_RE,
        handler: ({ state, range, match }) => applySafeCodeMark(this.type, state, range, match[1]),
      }),
    ];
  },

  addProseMirrorPlugins() {
    const markType = this.type;
    const hasConflict = (doc: any, from: number, to: number) =>
      getMarksBetween(from, to, doc).some((item) => {
        if (item.mark.type === markType) {
          return item.to > from && item.from < to;
        }
        const excluded = (item.mark.type as unknown as { excluded?: unknown[] }).excluded ?? [];
        return excluded.includes(markType) && item.to > from + 1;
      });

    return [
      ...(this.parent?.() ?? []),
      // T-04：
      // 1) 当 code mark 文本被删空（长度归零）时，主动移除 storedMarks 中的 code，避免在列表/段落后续输入仍留在行内代码内；
      // 2) 监听在空反引号对中间（`|`）插入内容，自动转为行内代码并保持 code 态继续输入；
      // 3) 监听在已有 `内容`` 左侧补写开启反引号（`(后写)1`），向前判定补正为行内代码（绝不误伤 ``` 围栏）。
      new Plugin({
        key: SAFE_CODE_MIDDLE_PLUGIN_KEY,
        appendTransaction(transactions, oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          const { selection } = newState;
          if (!selection.empty) return null;

          const { $from } = selection;
          if (!$from.parent.isTextblock || $from.parent.type.spec.code) return null;

          // 分支 0（删空退出 code 态）：文档缩短（发生删除），且光标前已无 code 标记字符，但新状态仍携带 code storedMark/mark
          if (newState.doc.content.size < oldState.doc.content.size) {
            const leftHasCode = Boolean($from.nodeBefore?.marks.some((m) => m.type === markType));
            const rightHasCode = Boolean($from.nodeAfter?.marks.some((m) => m.type === markType));
            const newHasStoredCode = Boolean(
              (newState.storedMarks ?? $from.marks()).some((m) => m.type === markType)
            );
            if (!leftHasCode && !rightHasCode && newHasStoredCode) {
              const tr = newState.tr;
              tr.removeStoredMark(markType);
              return tr;
            }
          }

          const textBefore = $from.parent.textBetween(0, $from.parentOffset, '\uFFFC', '\uFFFC');
          const textAfter = $from.parent.textBetween($from.parentOffset, $from.parent.content.size, '\uFFFC', '\uFFFC');

          // 分支 1：空反引号对中间 (`|`) 插入内容 -> textBefore 以 `xxx 结尾且 textAfter 以单个 ` 开头
          if (/^`(?!`)/.test(textAfter)) {
            const match = /(?<!`)`([^`\n]+)$/.exec(textBefore);
            if (match) {
              const capture = match[1];
              const openPos = $from.pos - match[0].length;
              const closePos = $from.pos;
              if (!hasConflict(newState.doc, openPos, closePos + 1)) {
                const tr = newState.tr;
                tr.delete(closePos, closePos + 1);
                tr.delete(openPos, openPos + 1);
                const codeEnd = openPos + capture.length;
                tr.addMark(openPos, codeEnd, markType.create());
                tr.setSelection(TextSelection.create(tr.doc, codeEnd));
                tr.addStoredMark(markType.create());
                return tr;
              }
            }
          }

          // 分支 2（向前判定补正）：在已有 `1`` 左侧输入单个开启反引号 -> textBefore 以单个 ` 结尾且 textAfter 匹配 ^([^`\n]+)`(?!`)
          if (/(?<!`)`$/.test(textBefore)) {
            const afterMatch = /^([^`\n]+)`(?!`)/.exec(textAfter);
            if (afterMatch) {
              const capture = afterMatch[1];
              const openPos = $from.pos - 1;
              const closePos = $from.pos + capture.length;
              if (!hasConflict(newState.doc, openPos, closePos + 1)) {
                const tr = newState.tr;
                tr.delete(closePos, closePos + 1);
                tr.delete(openPos, openPos + 1);
                const codeEnd = openPos + capture.length;
                tr.addMark(openPos, codeEnd, markType.create());
                tr.setSelection(TextSelection.create(tr.doc, codeEnd));
                tr.removeStoredMark(markType);
                return tr;
              }
            }
          }

          return null;
        },
      }),
    ];
  },
});

export function buildMdSetExtensions(options?: {
  placeholder?: string;
  onClickThread?: (threadId: string) => void;
  enableNodeViews?: boolean;
}) {
  const enableNodeViews = options?.enableNodeViews !== false;
  const codeBlockExt = enableNodeViews
    ? CodeBlock.extend({
        addNodeView() {
          return ReactNodeViewRenderer(RichCodeBlockNodeView);
        },
      })
    : CodeBlock;

  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      code: false,
      codeBlock: false,
    }),
    SafeCodeMark,
    codeBlockExt,
    Highlight.configure({ multicolor: false }),
    Link.configure({
      openOnClick: false,
      autolink: false,
    }),
    createMdImageNode(enableNodeViews).configure({
      inline: true,
      allowBase64: true,
    }),
    CalloutNode,
    TocMarkerNode,
    EmptyListItemBackspaceExtension,
    createMathBlockNode(enableNodeViews),
    createInlineMathNode(enableNodeViews),
    Table.configure({ resizable: true }),
    TableRow,
    TableHeader,
    TableCell,
    TaskList,
    TaskItem.configure({ nested: true }),
    Placeholder.configure({
      placeholder: options?.placeholder ?? '在此直接输入纯净 Markdown 内容，支持 Ctrl+V 粘贴截图自动托管入库...',
    }),
    createSidecarAnnotationExtension(options?.onClickThread),
  ];
}
