import { Editor } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import type { CommentThread } from '../../types/workspace';
import {
  extractAnchorFromSelection,
  flattenProseMirrorDoc,
  matchQuoteInFlatText,
  resolveThreadInDoc,
} from '../annotationAnchor';
import { buildMdSetExtensions } from '../editorExtensions';
import {
  parseMarkdownToTipTapHtml,
  resolveMarkdownForSaveOrSource,
  serializeSliceToMarkdown,
  serializeTipTapDocToMarkdown,
} from '../markdownCodec';

function createHeadlessEditor(markdown: string, resolveAsset?: (src: string) => string) {
  const html = parseMarkdownToTipTapHtml(markdown, resolveAsset);
  return new Editor({
    extensions: buildMdSetExtensions(),
    content: html,
  });
}

describe('MDSet Markdown Bidirectional Round-Trip Gate', () => {
  it('round-trips headings, inline marks (bold/italic/strike/code/highlight), lists, task lists, tables, callouts and code blocks cleanly', () => {
    const sample = [
      '# 一级标题',
      '',
      '包含 **加粗**、*斜体*、~~删除线~~、`行内代码`、==高亮标记== 与 [文档链接](./arch.md)。',
      '',
      '> [!WARNING]',
      '> 严禁将绝对路径写入项目清单。',
      '',
      '- [x] 已完成任务',
      '- [ ] 待办任务',
      '',
      '| 字段 | 说明 |',
      '| --- | --- |',
      '| path | 相对路径 |',
      '| theme | 全局主题 |',
      '',
      '```mermaid',
      'flowchart LR',
      '  A --> B',
      '```',
      '',
    ].join('\n');

    const editor = createHeadlessEditor(sample);
    const out = serializeTipTapDocToMarkdown(editor.state.doc);
    editor.destroy();

    expect(out).toContain('# 一级标题');
    expect(out).toContain('**加粗**');
    expect(out).toContain('*斜体*');
    expect(out).toContain('~~删除线~~');
    expect(out).toContain('`行内代码`');
    expect(out).toContain('==高亮标记==');
    expect(out).toContain('[文档链接](./arch.md)');
    expect(out).toContain('> [!WARNING]');
    expect(out).toContain('- [x] 已完成任务');
    expect(out).toContain('- [ ] 待办任务');
    expect(out).toContain('| 字段 | 说明 |');
    expect(out).toContain('| --- | --- |');
    expect(out).toContain('```mermaid\nflowchart LR\n  A --> B\n```');
    expect(out).not.toContain('<div');
    expect(out).not.toContain('data-callout');
  });

  it('isolates rendered mdset:// image src from persisted relative mdSrc', () => {
    const md = '# 图片测试\n\n![架构图](../assets/8f3a1c2d_diagram.png)\n';
    const editor = createHeadlessEditor(md, (raw) => `mdset://${raw.replace(/^\.\.\//, '')}`);
    const html = editor.getHTML();
    const serialized = serializeTipTapDocToMarkdown(editor.state.doc);
    editor.destroy();

    expect(html).toContain('mdset://assets/8f3a1c2d_diagram.png');
    expect(serialized).toContain('![架构图](../assets/8f3a1c2d_diagram.png)');
    expect(serialized).not.toContain('mdset://');
  });

  it('preserves untouched original markdown with zero diff when WYSIWYG is not dirty', () => {
    const raw = '# 原始格式\n\n*   星号列表\n*   保留原样\n';
    const editor = createHeadlessEditor(raw);
    const preserved = resolveMarkdownForSaveOrSource(raw, false, editor.state.doc);
    editor.destroy();

    expect(preserved).toBe(raw);
  });

  it('does not inject unexpected backslash escapes for brackets or underscores typed in WYSIWYG', () => {
    const md = '# 开发日志\n\n记录 [TODO] 与 [TOC] 以及 snake_case_name 标识，还有 a/b/c 路径。\n';
    const editor = createHeadlessEditor(md);
    const serialized = serializeTipTapDocToMarkdown(editor.state.doc);
    editor.destroy();

    expect(serialized).toContain('[TODO]');
    expect(serialized).toContain('[TOC]');
    expect(serialized).toContain('snake_case_name');
    expect(serialized).toContain('a/b/c');
    expect(serialized).not.toContain('\\[');
    expect(serialized).not.toContain('\\]');
    expect(serialized).not.toContain('\\_');
  });

  it('serializes copied WYSIWYG selection slice into pure Markdown format', () => {
    const md = '# 标题\n\n包含 **加粗** 与 `代码` 与 [链接](./a.md)\n';
    const editor = createHeadlessEditor(md);
    const fullSlice = editor.state.doc.slice(0, editor.state.doc.content.size);
    const copied = serializeSliceToMarkdown(editor.schema, fullSlice);
    editor.destroy();

    expect(copied).toContain('# 标题');
    expect(copied).toContain('**加粗**');
    expect(copied).toContain('`代码`');
    expect(copied).toContain('[链接](./a.md)');
  });

  it('decodes percent-encoded Chinese relative link paths back to readable UTF-8 markdown', () => {
    const md = '# 目录\n\n- [更新日志](./04_%E6%9B%B4%E6%96%B0%E6%97%A5%E5%BF%97.md)\n- [系统架构](./系统架构.md)\n';
    const editor = createHeadlessEditor(md);
    const serialized = serializeTipTapDocToMarkdown(editor.state.doc);
    editor.destroy();

    expect(serialized).toContain('[更新日志](./04_更新日志.md)');
    expect(serialized).toContain('[系统架构](./系统架构.md)');
    expect(serialized).not.toContain('%E6%9B%B4');
  });

  it('sanitizes XSS payloads (<script>, onerror, javascript:) during inert HTML parsing', () => {
    const hostileMd = [
      '# 不可信文档',
      '',
      '<script>window.__pwned = true;</script>',
      '<img src="x" onerror="window.__pwned = true" alt="bad" />',
      '<a href="javascript:alert(1)">恶意链接</a>',
      '正常正文段落。',
    ].join('\n');

    const html = parseMarkdownToTipTapHtml(hostileMd);
    expect(html.toLowerCase()).not.toContain('<script');
    expect(html.toLowerCase()).not.toContain('onerror');
    expect(html.toLowerCase()).not.toContain('javascript:');
    expect(html).toContain('正常正文段落。');
  });

  it('preserves <!-- mdset:toc:start/end --> anchors cleanly across WYSIWYG round-trip', () => {
    const md = [
      '# 首页概览',
      '',
      '手写导语。',
      '',
      '<!-- mdset:toc:start -->',
      '- [快速开始](./01_快速开始.md)',
      '<!-- mdset:toc:end -->',
      '',
      '尾部手写说明。',
    ].join('\n');

    const editor = createHeadlessEditor(md);
    const serialized = serializeTipTapDocToMarkdown(editor.state.doc);
    editor.destroy();

    expect(serialized).toContain('<!-- mdset:toc:start -->');
    expect(serialized).toContain('<!-- mdset:toc:end -->');
    expect(serialized).toContain('[快速开始](./01_快速开始.md)');
    expect(serialized).toContain('手写导语。');
    expect(serialized).toContain('尾部手写说明。');
  });
});

describe('MDSet Sidecar Annotation Anchoring Gate (TextQuote + Weighted Disambiguation)', () => {
  it('disambiguates repeated phrases using prefix/suffix context and degrades missing quotes to orphaned', () => {
    const md = [
      '# 重复词消歧测试',
      '',
      '第一段提到了 核心架构 并且讨论了存储设计。',
      '',
      '第二段再次提到 核心架构 并强调了加密归档。',
    ].join('\n');

    const editor = createHeadlessEditor(md);
    const { flatText } = flattenProseMirrorDoc(editor.state.doc);
    const secondIdx = flatText.lastIndexOf('核心架构');

    const threadSecond: CommentThread = {
      id: 't-2',
      pageId: 'p-1',
      resolved: false,
      anchor: {
        quote: '核心架构',
        prefix: '第二段再次提到 ',
        suffix: ' 并强调了加密归档',
        fromOffset: secondIdx,
        toOffset: secondIdx + 4,
      },
      items: [],
    };

    const match = resolveThreadInDoc(editor.state.doc, threadSecond);
    expect(match).not.toBeNull();
    expect(match!.exact).toBe(true);
    expect(match!.flatStart).toBe(secondIdx);

    // 模拟外部修改微调正文（模糊回退应仍能命中）
    const fuzzyHit = matchQuoteInFlatText('第二段再次提到 核心架沟 并强调了加密归档。', threadSecond.anchor);
    expect(fuzzyHit).not.toBeNull();
    expect(fuzzyHit!.score).toBeGreaterThanOrEqual(0.72);

    // 模拟整段被删除 -> 返回 null，安全降级为 orphaned
    const orphanHit = matchQuoteInFlatText('完全无关的新文档内容。', threadSecond.anchor);
    expect(orphanHit).toBeNull();

    // 验证选区抽取三元组
    const extracted = extractAnchorFromSelection(editor.state.doc, match!.pmFrom, match!.pmTo);
    expect(extracted?.quote).toBe('核心架构');
    expect(extracted?.prefix).toContain('第二段再次提到');
    editor.destroy();
  });
});
