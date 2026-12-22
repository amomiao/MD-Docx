import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown as markdownLang } from '@codemirror/lang-markdown';
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { searchKeymap } from '@codemirror/search';
import { EditorState } from '@codemirror/state';
import { EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import { useEffect, useRef } from 'react';

interface SourceCodeEditorProps {
  value: string;
  readOnly?: boolean;
  onChange: (nextVal: string) => void;
  onNavigateLink?: (href: string) => void;
}

const MD_LINK_SCAN_RE = /!?\[[^\]]*\]\(([^)\r\n]+)\)/g;

/** 基于 CodeMirror 6 的生产级 Markdown 源码视图（精准行号、自动换行对齐、Ctrl+点击链接跳转） */
export function SourceCodeEditor({ value, readOnly = false, onChange, onNavigateLink }: SourceCodeEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onNavigateLinkRef = useRef(onNavigateLink);
  onNavigateLinkRef.current = onNavigateLink;

  useEffect(() => {
    if (!hostRef.current) return;

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        history(),
        markdownLang(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        EditorView.lineWrapping,
        EditorState.readOnly.of(readOnly),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        EditorView.domEventHandlers({
          click: (event, view) => {
            if (!(event.ctrlKey || event.metaKey)) return false;
            const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
            if (pos === null) return false;
            const line = view.state.doc.lineAt(pos);
            const col = pos - line.from;
            MD_LINK_SCAN_RE.lastIndex = 0;
            let m: RegExpExecArray | null = null;
            while ((m = MD_LINK_SCAN_RE.exec(line.text)) !== null) {
              const start = m.index;
              const end = start + m[0].length;
              if (col >= start && col <= end) {
                const rawTarget = m[1].trim().split(/\s+/)[0].replace(/^<|>$/g, '');
                if (rawTarget) {
                  event.preventDefault();
                  onNavigateLinkRef.current?.(rawTarget);
                  return true;
                }
              }
            }
            return false;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({
      state,
      parent: hostRef.current,
    });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const currentDoc = view.state.doc.toString();
    if (currentDoc !== value) {
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: value },
      });
    }
  }, [value]);

  return <div ref={hostRef} className="cm-host-wrap" />;
}
