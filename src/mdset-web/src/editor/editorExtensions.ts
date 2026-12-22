import { Extension, Node, mergeAttributes } from '@tiptap/core';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import Table from '@tiptap/extension-table';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TableRow from '@tiptap/extension-table-row';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import StarterKit from '@tiptap/starter-kit';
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

/** 双源隔离图片节点：mdSrc 保存纯净相对路径，src 仅用于 WebView2 渲染 */
export const MdImageNode = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      mdSrc: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-md-src') || el.getAttribute('src'),
        renderHTML: (attrs) => (attrs.mdSrc ? { 'data-md-src': attrs.mdSrc } : {}),
      },
    };
  },
});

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

/** 旁路批注 DecorationSet 扩展（零正文污染） */
export function createSidecarAnnotationExtension(onClickThread?: (threadId: string) => void) {
  return Extension.create({
    name: 'mdsetSidecarAnnotations',
    addProseMirrorPlugins() {
      return [createAnnotationDecorationPlugin(onClickThread)];
    },
  });
}

export function buildMdSetExtensions(options?: {
  placeholder?: string;
  onClickThread?: (threadId: string) => void;
}) {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4, 5, 6] },
    }),
    Highlight.configure({ multicolor: false }),
    Link.configure({
      openOnClick: false,
      autolink: false,
    }),
    MdImageNode.configure({
      inline: false,
      allowBase64: true,
    }),
    CalloutNode,
    TocMarkerNode,
    Table.configure({ resizable: false }),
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
