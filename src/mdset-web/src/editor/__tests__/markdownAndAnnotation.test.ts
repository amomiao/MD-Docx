import { Editor } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { upsertQuickNoteStash } from '../../pages/QuickNoteApp';
import type { CommentThread, QuickNoteStashItem } from '../../types/workspace';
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
    extensions: buildMdSetExtensions({ enableNodeViews: false }),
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

  it('sanitizes XSS payloads (<script>, onerror, javascript:, href data:) while keeping safe data:image img src', () => {
    const hostileMd = [
      '# 不可信文档',
      '',
      '<script>window.__pwned = true;</script>',
      '<img src="x" onerror="window.__pwned = true" alt="bad" />',
      '<a href="javascript:alert(1)">恶意链接</a>',
      '<a href="data:image/svg+xml;base64,PHN2Zz4=">SVG外链</a>',
      '<img src="data:image/png;base64,iVBORw0KGgo=" alt="safe" />',
      '正常正文段落。',
    ].join('\n');

    const html = parseMarkdownToTipTapHtml(hostileMd);
    expect(html.toLowerCase()).not.toContain('<script');
    expect(html.toLowerCase()).not.toContain('onerror');
    expect(html.toLowerCase()).not.toContain('javascript:');
    expect(html.toLowerCase()).not.toContain('href="data:');
    expect(html).toContain('data:image/png;base64,iVBORw0KGgo=');
    expect(html).toContain('正常正文段落。');
  });

  it('round-trips block math ($$...$$) and inline math ($...$) while keeping literal currency ($100) untouched', () => {
    const md = [
      '# 公式测试',
      '',
      '质能方程 $E = mc^2$ 非常简洁，而价格 $100 与 $200 不应被误判。',
      '',
      '$$',
      '\\int_0^\\infty e^{-x^2} dx = \\frac{\\sqrt{\\pi}}{2}',
      '$$',
      '',
    ].join('\n');

    const editor = createHeadlessEditor(md);
    const serialized = serializeTipTapDocToMarkdown(editor.state.doc);
    editor.destroy();

    expect(serialized).toContain('$E = mc^2$');
    expect(serialized).toContain('$100');
    expect(serialized).toContain('$200');
    expect(serialized).toContain('$$\n\\int_0^\\infty e^{-x^2} dx = \\frac{\\sqrt{\\pi}}{2}\n$$');
  });

  it('deletes empty nested list items safely across all variants (empty, ZWSP, NBSP, child-bearing, siblings, non-empty start, taskList)', () => {
    const dispatchBs = (ed: Editor) => {
      const ev = new KeyboardEvent('keydown', {
        key: 'Backspace',
        code: 'Backspace',
        keyCode: 8,
        which: 8,
        bubbles: true,
        cancelable: true,
      });
      return Boolean(ed.view.someProp('handleKeyDown', (f) => f(ed.view, ev)));
    };

    const assertVariant = (
      html: string,
      pickTarget: (text: string) => boolean,
      verify: (afterMd: string) => void
    ) => {
      const ed = new Editor({
        extensions: buildMdSetExtensions({ enableNodeViews: false }),
        content: html,
      });
      let posHit = -1;
      ed.state.doc.descendants((node, pos) => {
        if (node.isTextblock && pickTarget(node.textContent)) {
          posHit = pos + 1;
        }
      });
      expect(posHit).toBeGreaterThan(0);
      ed.commands.setTextSelection(posHit);
      expect(dispatchBs(ed)).toBe(true);
      const after = serializeTipTapDocToMarkdown(ed.state.doc);
      ed.destroy();
      verify(after);
    };

    // 1. 普通空嵌套项
    assertVariant('<ol><li><p>文字</p><ol><li><p></p></li></ol></li></ol>', (t) => t === '', (after) => {
      expect(after).toBe('1. 文字\n');
    });

    // 2. 含空格 / NBSP / 零宽字符(ZWSP)的空嵌套项
    assertVariant('<ol><li><p>文字</p><ol><li><p>\u200B</p></li></ol></li></ol>', (t) => t === '\u200B', (after) => {
      expect(after).toBe('1. 文字\n');
    });
    assertVariant('<ol><li><p>文字</p><ol><li><p>\u00A0</p></li></ol></li></ol>', (t) => t === '\u00A0', (after) => {
      expect(after).toBe('1. 文字\n');
    });

    // 3. 带子列表的空嵌套项：剥离空壳并提升子项，保留父级文字
    assertVariant(
      '<ol><li><p>文字</p><ol><li><p></p><ol><li><p>子项</p></li></ol></li></ol></li></ol>',
      (t) => t === '',
      (after) => {
        expect(after).toContain('1. 文字');
        expect(after).toContain('   1. 子项');
        expect(after).not.toContain('      1.');
      }
    );

    // 4. 兄弟节点中的第 1 项 / 第 2 项为空
    assertVariant(
      '<ol><li><p>文字</p><ol><li><p></p></li><li><p>乙</p></li></ol></li></ol>',
      (t) => t === '',
      (after) => {
        expect(after).toContain('1. 文字');
        expect(after).toContain('   1. 乙');
      }
    );
    assertVariant(
      '<ol><li><p>文字</p><ol><li><p>甲</p></li><li><p></p></li></ol></li></ol>',
      (t) => t === '',
      (after) => {
        expect(after).toContain('1. 文字');
        expect(after).toContain('   1. 甲');
      }
    );

    // 5. 非空嵌套项首字符前 Backspace -> 提升一级为顶层 2. 子正文（不摧毁列表项）
    assertVariant(
      '<ol><li><p>文字</p><ol><li><p>子正文</p></li></ol></li></ol>',
      (t) => t === '子正文',
      (after) => {
        expect(after).toContain('1. 文字');
        expect(after).toContain('2. 子正文');
      }
    );

    // 6. 混合列表与任务列表嵌套空项
    assertVariant('<ol><li><p>文字</p><ul><li><p></p></li></ul></li></ol>', (t) => t === '', (after) => {
      expect(after).toBe('1. 文字\n');
    });
    assertVariant(
      '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>任务</p><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul></li></ul>',
      (t) => t === '',
      (after) => {
        expect(after).toBe('- [ ] 任务\n');
      }
    );

    // 7. 列表项内多余的第 2 空段落
    assertVariant('<ol><li><p>文字</p><p></p></li></ol>', (t) => t === '', (after) => {
      expect(after).toBe('1. 文字\n');
    });
  });

  it('preserves CJK punctuation separator when typing closing backtick in `AAA`、`BBB` without merging code marks', () => {
    const editor = createHeadlessEditor('`AAA`、`BBB');
    const endPos = editor.state.doc.content.size - 1;
    editor.commands.setTextSelection(endPos);

    // 模拟用户在 `BBB 末尾实际键入闭合反引号 `，触发 ProseMirror handleTextInput -> InputRule
    const handled = editor.view.someProp('handleTextInput', (f) =>
      f(editor.view, endPos, endPos, '`', () => editor.state.tr.insertText('`', endPos, endPos))
    );
    expect(handled).toBe(true);

    const html = editor.getHTML();
    const md = serializeTipTapDocToMarkdown(editor.state.doc);

    expect(html).toContain('<code>AAA</code>、<code>BBB</code>');
    expect(md).toBe('`AAA`、`BBB`\n');

    // 验证闭合后继续输入普通字符不会继承 code mark
    const afterPos = editor.state.selection.from;
    editor.view.dispatch(editor.state.tr.insertText('普通', afterPos, afterPos));
    expect(serializeTipTapDocToMarkdown(editor.state.doc)).toBe('`AAA`、`BBB`普通\n');

    // 验证紧邻其他中文标点（，、；）、汉字及空格时也互不吞并、不合并
    const mdCases = ['`AAA`，`BBB', '`AAA`；`BBB', '`AAA`和`BBB', '`AAA` `BBB'];
    const expected = ['`AAA`，`BBB`\n', '`AAA`；`BBB`\n', '`AAA`和`BBB`\n', '`AAA` `BBB`\n'];
    mdCases.forEach((raw, idx) => {
      const ed = createHeadlessEditor(raw);
      const pos = ed.state.doc.content.size - 1;
      ed.commands.setTextSelection(pos);
      ed.view.someProp('handleTextInput', (f) =>
        f(ed.view, pos, pos, '`', () => ed.state.tr.insertText('`', pos, pos))
      );
      const out = serializeTipTapDocToMarkdown(ed.state.doc);
      ed.destroy();
      expect(out).toBe(expected[idx]);
    });

    editor.destroy();
  });

  it('handles top-level empty list item double Backspace without resurrecting item 2', () => {
    const dispatchBs = (ed: Editor) => {
      const ev = new KeyboardEvent('keydown', {
        key: 'Backspace',
        code: 'Backspace',
        keyCode: 8,
        which: 8,
        bubbles: true,
        cancelable: true,
      });
      return Boolean(ed.view.someProp('handleKeyDown', (f) => f(ed.view, ev)));
    };

    const ed = new Editor({
      extensions: buildMdSetExtensions({ enableNodeViews: false }),
      content: '<ol><li><p>第一项</p></li><li><p></p></li></ol>',
    });
    let emptyPos = -1;
    ed.state.doc.descendants((node, pos) => {
      if (node.isTextblock && node.textContent === '') emptyPos = pos + 1;
    });
    expect(emptyPos).toBeGreaterThan(0);
    ed.commands.setTextSelection(emptyPos);

    // 第 1 次 Backspace：删除顶级 "2." 退回空段落
    expect(dispatchBs(ed)).toBe(true);
    expect(ed.getHTML()).toBe('<ol><li><p>第一项</p></li></ol><p></p>');

    // 第 2 次 Backspace：直接删除空段落并回到 "1. 第一项" 末尾，绝不复活 "2."
    expect(dispatchBs(ed)).toBe(true);
    expect(ed.getHTML()).toBe('<ol><li><p>第一项</p></li></ol>');
    expect(serializeTipTapDocToMarkdown(ed.state.doc)).toBe('1. 第一项\n');
    ed.destroy();
  });

  it('keeps text + image tight without ghost empty paragraph and persists resized image width', () => {
    const mdDefault = '第一行文字\n\n![示意图](../assets/demo.png)\n';
    const ed1 = createHeadlessEditor(mdDefault, (raw) => `mdset://${raw.replace(/^\.\.\//, '')}`);
    // 不应出现 <p>第一行文字</p><p></p><img ...> 幽灵空行
    expect(ed1.getHTML()).not.toContain('<p></p>');
    expect(serializeTipTapDocToMarkdown(ed1.state.doc)).toBe('第一行文字\n\n![示意图](../assets/demo.png)\n');
    ed1.destroy();

    const mdResized = '第一行文字\n\n<img src="../assets/demo.png" alt="示意图" width="360" />\n';
    const ed2 = createHeadlessEditor(mdResized, (raw) => `mdset://${raw.replace(/^\.\.\//, '')}`);
    expect(ed2.getHTML()).not.toContain('<p></p>');
    expect(ed2.getHTML()).toContain('width="360"');
    expect(serializeTipTapDocToMarkdown(ed2.state.doc)).toBe(
      '第一行文字\n\n<img src="../assets/demo.png" alt="示意图" width="360" />\n'
    );
    ed2.destroy();
  });

  it('converts backticks automatically when inserting text inside empty backtick pair ``', () => {
    const ed = new Editor({
      extensions: buildMdSetExtensions({ enableNodeViews: false }),
      content: '<p>``</p>',
    });
    // 空反引号对 `` 不应被误转义
    expect(ed.getHTML()).toBe('<p>``</p>');

    // 将光标放到 `` 中间 (`|`) 并插入内容
    ed.commands.setTextSelection(2);
    ed.view.dispatch(ed.state.tr.insertText('AAA', 2, 2));

    expect(ed.getHTML()).toBe('<p><code>AAA</code></p>');
    expect(serializeTipTapDocToMarkdown(ed.state.doc)).toBe('`AAA`\n');

    // 继续输入应自然留在 code 区域内
    const pos = ed.state.selection.from;
    ed.view.dispatch(ed.state.tr.insertText('B', pos, pos));
    expect(serializeTipTapDocToMarkdown(ed.state.doc)).toBe('`AAAB`\n');
    ed.destroy();
  });

  it('preserves line breaks inside table cells across round-trip via <br>', () => {
    const md = [
      '| 节点类型 | 说明 |',
      '| --- | --- |',
      '| 文字节点<br>收 \\| 发 | 第一行<br>第二行 |',
      '',
    ].join('\n');

    const editor = createHeadlessEditor(md);
    const out1 = serializeTipTapDocToMarkdown(editor.state.doc);
    editor.destroy();

    expect(out1).toContain('文字节点<br>收 \\| 发');
    expect(out1).toContain('第一行<br>第二行');

    // 验证多段落 (<p>A</p><p>B</p>) 与 hardBreak (<p>A<br>B</p>) 在序列化时均输出 <br>
    const ed2 = new Editor({
      extensions: buildMdSetExtensions({ enableNodeViews: false }),
      content: '<table><tr><th>标题</th></tr><tr><td><p>甲</p><p>乙</p></td></tr></table>',
    });
    const out2 = serializeTipTapDocToMarkdown(ed2.state.doc);
    ed2.destroy();
    expect(out2).toContain('| 甲<br>乙 |');
  });

  it('preserves block image links inside table cells when serializing WYSIWYG to Markdown', () => {
    const md = [
      '| 节点类型 | 图例 |',
      '| --- | --- |',
      '| 文字节点 | ![节点图例](../assets/8f3a1c2d_node.png) |',
      '',
    ].join('\n');

    const editor = createHeadlessEditor(md, (raw) => `mdset://${raw.replace(/^\.\.\//, '')}`);
    const out1 = serializeTipTapDocToMarkdown(editor.state.doc);
    expect(out1).toContain('![节点图例](../assets/8f3a1c2d_node.png)');
    expect(out1).not.toContain('mdset://');

    // 模拟在表格单元格内段落中通过 setImage 插入新图片（T-02：inline: true，无 ProseMirror TextSelection 告警）
    let cellParagraphPos = -1;
    editor.state.doc.descendants((node, pos, parent) => {
      if (parent?.type.name === 'tableCell' && node.isTextblock) {
        cellParagraphPos = pos + 1;
      }
    });
    expect(cellParagraphPos).toBeGreaterThan(0);
    editor
      .chain()
      .setTextSelection(cellParagraphPos)
      .setImage({
        src: 'mdset://assets/deadbeef_shot.png',
        alt: '粘贴截图',
        mdSrc: '../assets/deadbeef_shot.png',
      } as any)
      .run();

    const out2 = serializeTipTapDocToMarkdown(editor.state.doc);
    editor.destroy();

    expect(out2).toContain('![粘贴截图](../assets/deadbeef_shot.png)');
    expect(out2).not.toContain('mdset://');
  });

  it('T-01: preserves inline marks and backticked TOC comments in table cells across 2-pass round-trip', () => {
    const md = [
      '| 标记类型 | 内容 |',
      '| --- | --- |',
      '| 综合 | **加粗** *斜体* ~~删除~~ ==高亮== `行内代码` [链接](./a.md) |',
      '| TOC锚点 | `<!-- mdset:toc:start -->` 与 `<!-- mdset:toc:end -->` |',
      '',
    ].join('\n');

    // Pass 1
    const ed1 = createHeadlessEditor(md);
    const pass1 = serializeTipTapDocToMarkdown(ed1.state.doc);
    ed1.destroy();

    // Pass 2（验证两轮往返幂等，不会丢失反引号导致注释被删）
    const ed2 = createHeadlessEditor(pass1);
    const pass2 = serializeTipTapDocToMarkdown(ed2.state.doc);
    ed2.destroy();

    expect(pass1).toBe(pass2);
    expect(pass2).toContain('**加粗**');
    expect(pass2).toContain('*斜体*');
    expect(pass2).toContain('~~删除~~');
    expect(pass2).toContain('==高亮==');
    expect(pass2).toContain('`行内代码`');
    expect(pass2).toContain('[链接](./a.md)');
    expect(pass2).toContain('`<!-- mdset:toc:start -->`');
    expect(pass2).toContain('`<!-- mdset:toc:end -->`');
  });

  it('T-04: exits code mark when emptied in indented list and supports forward backtick lookahead without breaking fences', () => {
    // 1. 列表缩进内 `1. `abc`` 删光 abc 后继续输入应退出 code 态
    const ed1 = createHeadlessEditor('1. `abc`\n');
    let textStart = -1;
    let textEnd = -1;
    ed1.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === 'abc') {
        textStart = pos;
        textEnd = pos + node.text.length;
      }
    });
    expect(textStart).toBeGreaterThan(0);
    // 逐字或整段删除 abc
    ed1.view.dispatch(ed1.state.tr.delete(textStart, textEnd));
    const afterDelPos = ed1.state.selection.from;
    ed1.view.dispatch(ed1.state.tr.insertText('普通正文', afterDelPos, afterDelPos));
    expect(ed1.getHTML()).not.toContain('<code>');
    expect(serializeTipTapDocToMarkdown(ed1.state.doc)).toBe('1. 普通正文\n');
    ed1.destroy();

    // 2. 向前判定补正：在已有 `1`` 左侧输入开启反引号 ` -> 自动补正为 `1`
    const ed2 = new Editor({
      extensions: buildMdSetExtensions({ enableNodeViews: false }),
      content: '<p>1`</p>',
    });
    ed2.commands.setTextSelection(1);
    ed2.view.dispatch(ed2.state.tr.insertText('`', 1, 1));
    expect(ed2.getHTML()).toBe('<p><code>1</code></p>');
    expect(serializeTipTapDocToMarkdown(ed2.state.doc)).toBe('`1`\n');
    ed2.destroy();

    // 3. 连续输入 ``` 围栏前缀不被误伤为行内代码
    const ed3 = new Editor({
      extensions: buildMdSetExtensions({ enableNodeViews: false }),
      content: '<p></p>',
    });
    ed3.view.dispatch(ed3.state.tr.insertText('```', 1, 1));
    expect(ed3.getHTML()).not.toContain('<code>');
    ed3.destroy();
  });

  it('T-03: deduplicates QuickNote stash on reload-edit, identical hash, and matching header title', () => {
    const initial: QuickNoteStashItem[] = [
      { id: 'qn-1', title: '架构思路', markdown: '# 架构思路\n\n第一版', updatedAt: '10:00' },
      { id: 'qn-2', title: '待办清单', markdown: '待办清单\n- A', updatedAt: '09:50' },
    ];

    // 1. 从暂存列表读出并修改后再次暂存 -> 原地覆写，总数不变
    const r1 = upsertQuickNoteStash(initial, '# 架构思路\n\n第二版更新', 'qn-1', '10:05');
    expect(r1.action).toBe('updated');
    expect(r1.nextItems).toHaveLength(2);
    expect(r1.nextItems[0].id).toBe('qn-1');
    expect(r1.nextItems[0].markdown).toContain('第二版更新');

    // 2. 完全相同文本重复暂存（未携带 activeStashId） -> 哈希去重，不新增
    const r2 = upsertQuickNoteStash(r1.nextItems, '# 架构思路\n\n第二版更新', null, '10:06');
    expect(r2.action).toBe('deduped');
    expect(r2.nextItems).toHaveLength(2);

    // 3. 相同首行标题但内容变更 -> 按标题覆写，不产生重复条目
    const r3 = upsertQuickNoteStash(r2.nextItems, '# 架构思路\n\n第三版', null, '10:07');
    expect(r3.action).toBe('merged-title');
    expect(r3.nextItems).toHaveLength(2);
    expect(r3.nextItems[0].markdown).toContain('第三版');

    // 4. 新建不同标题内容 -> 正常新增
    const r4 = upsertQuickNoteStash(r3.nextItems, '# 全新灵感\n\n内容', null, '10:08');
    expect(r4.action).toBe('created');
    expect(r4.nextItems).toHaveLength(3);
    expect(r4.nextItems[0].title).toBe('全新灵感');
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
