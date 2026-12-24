import MarkdownIt from 'markdown-it';
import type { Node as PMNode, Schema, Slice } from '@tiptap/pm/model';
import {
  MarkdownSerializer,
  type MarkdownSerializerState,
  defaultMarkdownSerializer,
} from 'prosemirror-markdown';

export type AssetUrlResolver = (mdSrc: string) => string;

const CALLOUT_HEADER_RE = /^\[!(INFO|TIP|WARNING|DANGER|NOTE|CAUTION)\]\s*/i;
const DANGEROUS_TAGS = new Set([
  'SCRIPT',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'FORM',
  'META',
  'LINK',
  'STYLE',
  'BASE',
  'APPLET',
  'TEMPLATE',
]);
const UNSAFE_HREF_RE = /^\s*(javascript|vbscript|data):/i;
const UNSAFE_IMG_SRC_RE = /^\s*(javascript|vbscript|data:(?!image\/(?:png|jpe?g|gif|webp|svg\+xml|bmp|ico);))/i;

/** 将代码块外的 <!-- mdset:toc:start/end --> 与 $$...$$ 块级公式预处理为受控占位标签 */
function protectSpecialBlocksBeforeParse(markdown: string): string {
  const lines = (markdown ?? '').replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inFence = false;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inFence = !inFence;
      out.push(lines[i]);
      continue;
    }

    if (inFence) {
      out.push(lines[i]);
      continue;
    }

    if (trimmed === '<!-- mdset:toc:start -->') {
      out.push('', '<div data-mdset-toc-marker="start"></div>', '');
      continue;
    }

    if (trimmed === '<!-- mdset:toc:end -->') {
      out.push('', '<div data-mdset-toc-marker="end"></div>', '');
      continue;
    }

    // 单行 $$ ... $$ 块级公式
    if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) {
      const latex = trimmed.slice(2, -2).trim();
      out.push('', `<div data-mdset-math-block="${encodeURIComponent(latex)}"></div>`, '');
      continue;
    }

    // 多行 $$ ... $$ 块级公式
    if (trimmed === '$$') {
      let closeIdx = -1;
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j].trim() === '$$') {
          closeIdx = j;
          break;
        }
      }
      if (closeIdx > i) {
        const latex = lines.slice(i + 1, closeIdx).join('\n').trim();
        out.push('', `<div data-mdset-math-block="${encodeURIComponent(latex)}"></div>`, '');
        i = closeIdx;
        continue;
      }
    }

    out.push(lines[i]);
  }

  return out.join('\n');
}

/** 对 DOMParser 产出的惰性文档树执行严格 XSS 清洗（绝不触发内联事件；对 href 拦截全部 data: URI） */
function sanitizeParsedDom(root: HTMLElement): void {
  const elements = Array.from(root.querySelectorAll('*'));
  for (const el of elements) {
    if (DANGEROUS_TAGS.has(el.tagName)) {
      el.remove();
      continue;
    }
    for (const attr of Array.from(el.attributes)) {
      const nameLower = attr.name.toLowerCase();
      if (nameLower.startsWith('on') || nameLower === 'srcdoc' || nameLower === 'formaction') {
        el.removeAttribute(attr.name);
        continue;
      }
      if (nameLower === 'href' || nameLower === 'xlink:href') {
        if (UNSAFE_HREF_RE.test(attr.value)) {
          el.removeAttribute(attr.name);
        }
        continue;
      }
      if (nameLower === 'src') {
        const isImg = el.tagName === 'IMG';
        const re = isImg ? UNSAFE_IMG_SRC_RE : UNSAFE_HREF_RE;
        if (re.test(attr.value)) {
          el.removeAttribute(attr.name);
        }
      }
    }
  }
}

/** 对工作区相对路径链接安全解码（还原 %E6%9B%B4 等中文路径原文，外部 http/https/mailto 保持原样） */
export function decodeRelativeLinkHref(rawHref: string): string {
  const trimmed = (rawHref ?? '').trim();
  if (!trimmed) return '';
  if (/^(https?:|mailto:|data:|mdset:)/i.test(trimmed)) {
    return trimmed;
  }
  try {
    return decodeURI(trimmed);
  } catch {
    return trimmed;
  }
}

/**
 * 蒸馏自 aguingand/tiptap-markdown：
 * 1. 剥离 markdown-it 渲染器尾换行（withoutNewLine），避免代码块与段落注入多余空行
 * 2. 解析 ==高亮==、任务列表 (- [ ] / - [x])、GitHub Callout (> [!INFO])
 * 3. 图片节点保留 data-md-src 原始相对路径与渲染态 src 隔离，严禁将 mdset:// 泄漏进 .md
 */
export function createPatchedMarkdownIt(): MarkdownIt {
  const md = new MarkdownIt({
    html: true,
    linkify: false,
    breaks: false,
    typographer: false,
  });

  // ==高亮== 内联规则
  md.inline.ruler.before('emphasis', 'mdset_highlight', (state, silent) => {
    const start = state.pos;
    if (state.src.charCodeAt(start) !== 0x3d || state.src.charCodeAt(start + 1) !== 0x3d) {
      return false;
    }
    const end = state.src.indexOf('==', start + 2);
    if (end === -1 || end === start + 2) {
      return false;
    }
    if (!silent) {
      const open = state.push('mark_open', 'mark', 1);
      open.markup = '==';
      const inner = state.src.slice(start + 2, end);
      const txt = state.push('text', '', 0);
      txt.content = inner;
      const close = state.push('mark_close', 'mark', -1);
      close.markup = '==';
    }
    state.pos = end + 2;
    return true;
  });

  // $...$ 行内 LaTeX 公式规则（规避货币金额如 $100 与空白起止）
  md.inline.ruler.before('escape', 'mdset_inline_math', (state, silent) => {
    const start = state.pos;
    if (state.src.charCodeAt(start) !== 0x24) return false; // '$'
    if (state.src.charCodeAt(start + 1) === 0x24) return false; // 跳过 '$$'
    if (start > 0 && state.src.charCodeAt(start - 1) === 0x5c) return false; // 跳过 '\$'
    const nextChar = state.src.charAt(start + 1);
    if (!nextChar || /\s/.test(nextChar)) return false;

    let end = start + 1;
    let found = -1;
    while (end < state.posMax) {
      const ch = state.src.charCodeAt(end);
      if (ch === 0x0a) break; // 行内公式不跨换行
      if (ch === 0x24 && state.src.charCodeAt(end - 1) !== 0x5c) {
        found = end;
        break;
      }
      end++;
    }
    if (found === -1 || found === start + 1) return false;
    const content = state.src.slice(start + 1, found);
    if (/\s$/.test(content)) return false;
    // 避免把纯数字价格（如 $100 与 $200 之间）误识别为公式
    const afterChar = state.src.charAt(found + 1);
    if (afterChar && /[0-9]/.test(afterChar)) return false;

    if (!silent) {
      const token = state.push('html_inline', '', 0);
      token.content = `<span data-mdset-inline-math="${encodeURIComponent(content)}"></span>`;
    }
    state.pos = found + 1;
    return true;
  });

  const withoutNewLine = <T extends (...args: any[]) => string>(renderer: T): T => {
    return ((...args: any[]) => {
      const rendered = renderer(...args);
      if (rendered === '\n') return rendered;
      if (rendered.endsWith('\n')) return rendered.slice(0, -1);
      return rendered;
    }) as T;
  };

  if (md.renderer.rules.hardbreak) md.renderer.rules.hardbreak = withoutNewLine(md.renderer.rules.hardbreak);
  if (md.renderer.rules.softbreak) md.renderer.rules.softbreak = withoutNewLine(md.renderer.rules.softbreak);
  if (md.renderer.rules.fence) md.renderer.rules.fence = withoutNewLine(md.renderer.rules.fence);
  if (md.renderer.rules.code_block) md.renderer.rules.code_block = withoutNewLine(md.renderer.rules.code_block);
  md.renderer.renderToken = withoutNewLine(md.renderer.renderToken.bind(md.renderer));

  return md;
}

const sharedMd = createPatchedMarkdownIt();

/** 将纯文本 Markdown 转换为供 TipTap 解析的规范化安全 HTML（惰性 DOMParser 清洗 + TOC 锚块与公式保护 + Callout / TaskList / 双源 Image） */
export function parseMarkdownToTipTapHtml(markdown: string, resolveAssetUrl?: AssetUrlResolver): string {
  const preparedMd = protectSpecialBlocksBeforeParse(markdown ?? '');
  const rendered = sharedMd.render(preparedMd);
  // 使用 DOMParser 惰性文档解析，防止不可信 Markdown 中的 <img onerror=...> 在进入 TipTap 前执行脚本
  const parsedDoc = new DOMParser().parseFromString(rendered, 'text/html');
  const container = parsedDoc.body;
  sanitizeParsedDom(container);

  // 1. 清洗代码块尾换行
  container.querySelectorAll('pre > code').forEach((codeEl) => {
    if (codeEl.textContent?.endsWith('\n')) {
      codeEl.textContent = codeEl.textContent.slice(0, -1);
    }
  });

  // 2. 转换任务列表 (- [ ] / - [x]) 为 TipTap TaskList/TaskItem DOM
  container.querySelectorAll('ul').forEach((ul) => {
    const items = Array.from(ul.children).filter((el) => el.tagName === 'LI');
    if (items.length === 0) return;

    const parsedItems = items.map((li) => {
      const firstP = li.querySelector(':scope > p');
      const host = firstP ?? li;
      const firstChild = host.firstChild;
      if (firstChild && firstChild.nodeType === Node.TEXT_NODE) {
        const match = /^\[([ xX])\]\s+/.exec(firstChild.textContent ?? '');
        if (match) {
          return { li, checked: match[1].toLowerCase() === 'x', textNode: firstChild, prefixLen: match[0].length };
        }
      }
      return null;
    });

    if (parsedItems.some((x) => x !== null)) {
      ul.setAttribute('data-type', 'taskList');
      for (const entry of parsedItems) {
        if (!entry) continue;
        entry.textNode.textContent = (entry.textNode.textContent ?? '').slice(entry.prefixLen);
        entry.li.setAttribute('data-type', 'taskItem');
        entry.li.setAttribute('data-checked', entry.checked ? 'true' : 'false');
      }
    }
  });

  // 3. 转换 GitHub Callout (> [!INFO] ...) 为结构化 Callout 块（不污染原语法）
  container.querySelectorAll('blockquote').forEach((bq) => {
    const firstP = bq.querySelector(':scope > p');
    if (!firstP) return;
    const rawFirst = firstP.innerHTML.trim();
    const match = CALLOUT_HEADER_RE.exec(rawFirst);
    if (!match) return;

    const rawType = match[1].toUpperCase();
    const normalizedType =
      rawType === 'NOTE' ? 'INFO' : rawType === 'CAUTION' ? 'DANGER' : rawType;

    const rest = rawFirst.slice(match[0].length).replace(/^(<br\s*\/?>|\n)+/i, '').trim();
    if (rest) {
      firstP.innerHTML = rest;
    } else {
      firstP.remove();
    }

    const calloutDiv = document.createElement('div');
    calloutDiv.setAttribute('data-callout', normalizedType.toLowerCase());
    calloutDiv.className = `callout callout-${normalizedType.toLowerCase()}`;
    while (bq.firstChild) {
      calloutDiv.appendChild(bq.firstChild);
    }
    if (!calloutDiv.firstChild) {
      const p = document.createElement('p');
      calloutDiv.appendChild(p);
    }
    bq.replaceWith(calloutDiv);
  });

  // 4. 图片双源隔离：保留解码后的 data-md-src，同时将渲染态 src 映射为 mdset:// 或 Mock URL
  container.querySelectorAll('img').forEach((img) => {
    const rawSrc = decodeRelativeLinkHref(img.getAttribute('src') ?? '');
    img.setAttribute('data-md-src', rawSrc);
    if (resolveAssetUrl) {
      img.setAttribute('src', resolveAssetUrl(rawSrc));
    }
  });

  // 4.1 剥离仅包裹单张图片的 <p><img ...></p>：MdImageNode 为块级节点，若保留外层 <p> 会被 ProseMirror 拆出幽灵空行 <p></p>
  container.querySelectorAll('p').forEach((p) => {
    const meaningfulChildren = Array.from(p.childNodes).filter(
      (n) => !(n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length === 0)
    );
    if (meaningfulChildren.length === 1 && meaningfulChildren[0] instanceof HTMLElement && meaningfulChildren[0].tagName === 'IMG') {
      p.replaceWith(meaningfulChildren[0]);
    }
  });

  // 5. 相对链接解码：防止 markdown-it 将中文路径编码为 %E6%9B%B4 后在编辑态残留
  container.querySelectorAll('a[href]').forEach((a) => {
    const rawHref = a.getAttribute('href') ?? '';
    const decoded = decodeRelativeLinkHref(rawHref);
    if (decoded && decoded !== rawHref) {
      a.setAttribute('href', decoded);
    }
  });

  return container.innerHTML;
}

/** 校验表格是否满足 GFM 纯 Markdown 序列化条件 */
function isTableMarkdownSerializable(tableNode: PMNode): boolean {
  let ok = true;
  tableNode.forEach((row, _offset, rowIdx) => {
    row.forEach((cell) => {
      if ((cell.attrs.colspan ?? 1) > 1 || (cell.attrs.rowspan ?? 1) > 1) {
        ok = false;
      }
      if (rowIdx === 0 && cell.type.name !== 'tableHeader') {
        ok = false;
      }
      if (rowIdx > 0 && cell.type.name === 'tableHeader') {
        ok = false;
      }
    });
  });
  return ok;
}

/** 将 TipTap/ProseMirror 文档无损序列化回 100% 纯净 Markdown（绝不输出 mdset:// 或私密批注） */
export function serializeTipTapDocToMarkdown(doc: PMNode): string {
  const serializerRef: { current?: MarkdownSerializer } = {};
  const nodes: Record<string, (state: MarkdownSerializerState, node: PMNode, parent: PMNode, index: number) => void> = {
    doc(state, node) {
      state.renderContent(node);
    },
    paragraph(state, node) {
      state.renderInline(node);
      state.closeBlock(node);
    },
    blockquote(state, node) {
      state.wrapBlock('> ', null, node, () => state.renderContent(node));
    },
    callout(state, node) {
      const kind = String(node.attrs.calloutType || 'info').toUpperCase();
      state.write(`> [!${kind}]\n`);
      state.wrapBlock('> ', null, node, () => state.renderContent(node));
    },
    tocMarker(state, node) {
      const kind = node.attrs.markerKind === 'end' ? 'end' : 'start';
      state.write(`<!-- mdset:toc:${kind} -->`);
      state.closeBlock(node);
    },
    mathBlock(state, node) {
      const latex = String(node.attrs.latex || '').trim();
      state.write(`$$\n${latex}\n$$`);
      state.closeBlock(node);
    },
    inlineMath(state, node) {
      const latex = String(node.attrs.latex || '').trim();
      state.write(`$${latex}$`);
    },
    codeBlock(state, node) {
      const lang = node.attrs.language || '';
      state.write('```' + lang + '\n');
      state.text(node.textContent, false);
      state.ensureNewLine();
      state.write('```');
      state.closeBlock(node);
    },
    heading(state, node) {
      state.write(state.repeat('#', node.attrs.level) + ' ');
      state.renderInline(node);
      state.closeBlock(node);
    },
    horizontalRule(state, node) {
      state.write('---');
      state.closeBlock(node);
    },
    bulletList(state, node) {
      state.renderList(node, '  ', () => '- ');
    },
    orderedList(state, node) {
      const start = node.attrs.start ?? 1;
      const maxW = String(start + node.childCount - 1).length;
      const space = state.repeat(' ', maxW + 2);
      state.renderList(node, space, (i) => {
        const nStr = String(start + i);
        return state.repeat(' ', maxW - nStr.length) + nStr + '. ';
      });
    },
    listItem(state, node) {
      state.renderContent(node);
    },
    taskList(state, node) {
      state.renderList(node, '  ', () => '- ');
    },
    taskItem(state, node) {
      const box = node.attrs.checked ? '[x] ' : '[ ] ';
      state.write(box);
      state.renderContent(node);
    },
    table(state, node) {
      if (!isTableMarkdownSerializable(node)) {
        // 降级保护：仍输出基础竖线表
      }
      node.forEach((row, _p, rowIdx) => {
        state.write('| ');
        row.forEach((cell, _cp, colIdx) => {
          if (colIdx > 0) state.write(' | ');
          const textParts: string[] = [];
          cell.forEach((child) => {
            if (child.type.name === 'image') {
              // 严守双源隔离：tableCell 内的块级 image 是无子节点的叶子节点，
              // prosemirror-markdown 的 serialize(child) 仅渲染子节点会返回空串，必须显式序列化！
              const rawSrc = decodeRelativeLinkHref((child.attrs.mdSrc || child.attrs.src || '').trim());
              const alt = String(child.attrs.alt || '').replace(/\|/g, '\\|');
              const width = typeof child.attrs.width === 'number' && child.attrs.width > 0 ? child.attrs.width : null;
              if (width) {
                const safeAlt = alt.replace(/"/g, '&quot;');
                const safeSrc = rawSrc.replace(/"/g, '&quot;');
                textParts.push(`<img src="${safeSrc}" alt="${safeAlt}" width="${width}" />`);
              } else {
                const title = child.attrs.title ? ` "${String(child.attrs.title).replace(/"/g, '\\"')}"` : '';
                textParts.push(`![${alt}](${rawSrc}${title})`);
              }
              return;
            }
            if (child.type.name === 'mathBlock') {
              const latex = String(child.attrs.latex || '').replace(/\r?\n/g, ' ').trim();
              textParts.push(`$$${latex}$$`);
              return;
            }
            const sub = serializerRef.current ? serializerRef.current.serialize(child) : child.textContent;
            // GFM 表格单行约束：单元格内段落换行与 Shift+Enter 软/硬换行统一持久化为 <br>，避免重启后挤成一行
            const normalized = sub
              .trim()
              .replace(/\|/g, '\\|')
              .replace(/(?: {2}|\\)?\r?\n/g, '<br>');
            if (normalized) {
              textParts.push(normalized);
            }
          });
          state.write(textParts.join('<br>'));
        });
        state.write(' |');
        state.ensureNewLine();
        if (rowIdx === 0) {
          const sep = Array.from({ length: row.childCount }).map(() => '---').join(' | ');
          state.write(`| ${sep} |`);
          state.ensureNewLine();
        }
      });
      state.closeBlock(node);
    },
    tableRow() {},
    tableHeader() {},
    tableCell() {},
    image(state, node) {
      // 严守双源隔离：永远优先序列化解码后的 mdSrc，绝不将 mdset:// 或 %E6%9B%B4 写入磁盘 .md
      const rawSrc = decodeRelativeLinkHref((node.attrs.mdSrc || node.attrs.src || '').trim());
      const width = typeof node.attrs.width === 'number' && node.attrs.width > 0 ? node.attrs.width : null;
      if (width) {
        const safeAlt = String(node.attrs.alt || '').replace(/"/g, '&quot;');
        const safeSrc = rawSrc.replace(/"/g, '&quot;');
        const safeTitle = node.attrs.title ? ` title="${String(node.attrs.title).replace(/"/g, '&quot;')}"` : '';
        state.write(`<img src="${safeSrc}" alt="${safeAlt}"${safeTitle} width="${width}" />`);
      } else {
        const alt = state.esc(node.attrs.alt || '');
        const title = node.attrs.title ? ` "${String(node.attrs.title).replace(/"/g, '\\"')}"` : '';
        state.write(`![${alt}](${rawSrc}${title})`);
      }
      state.closeBlock(node);
    },
    hardBreak(state, node, parent, index) {
      for (let i = index + 1; i < parent.childCount; i++) {
        if (parent.child(i).type !== node.type) {
          state.write('  \n');
          return;
        }
      }
    },
    text(state, node) {
      // 禁用 prosemirror-markdown 激进转义，避免正文中的 [标签]、[TOC]、snake_case 被误写为 \[\] / \_
      state.text(node.text ?? '', false);
    },
  };

  const marks: Record<string, any> = {
    bold: { open: '**', close: '**', mixable: true, expelEnclosingWhitespace: true },
    italic: { open: '*', close: '*', mixable: true, expelEnclosingWhitespace: true },
    strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
    highlight: { open: '==', close: '==', mixable: true, expelEnclosingWhitespace: true },
    code: defaultMarkdownSerializer.marks.code,
    link: {
      open: '[',
      close(_state: MarkdownSerializerState, mark: any) {
        const href = decodeRelativeLinkHref(mark.attrs.href || '');
        const title = mark.attrs.title ? ` "${String(mark.attrs.title).replace(/"/g, '\\"')}"` : '';
        return `](${href}${title})`;
      },
      mixable: true,
    },
  };

  const serializer = new MarkdownSerializer(nodes, marks);
  serializerRef.current = serializer;
  return serializer.serialize(doc).trimEnd() + '\n';
}

/** 脏标记按需回写封装：未在 WYSIWYG 修改时直接返回原始磁盘字符串，实现零 Git Diff 噪点 */
export function resolveMarkdownForSaveOrSource(
  originalRawMarkdown: string,
  isWysiwygDirty: boolean,
  doc: PMNode
): string {
  if (!isWysiwygDirty) {
    return originalRawMarkdown;
  }
  return serializeTipTapDocToMarkdown(doc);
}

/** 将 ProseMirror 选区 Slice 无损序列化为纯净 Markdown（供 Ctrl+C 剪贴板携带标准 Markdown 格式） */
export function serializeSliceToMarkdown(schema: Schema, slice: Slice): string {
  if (slice.content.size === 0) return '';
  const first = slice.content.firstChild;
  const isInlineFragment = Boolean(first && first.isInline);
  try {
    const docNode = isInlineFragment
      ? schema.topNodeType.createAndFill(null, schema.nodes.paragraph.create(null, slice.content))
      : schema.topNodeType.createAndFill(null, slice.content);
    if (!docNode) {
      return slice.content.textBetween(0, slice.content.size, '\n');
    }
    const serialized = serializeTipTapDocToMarkdown(docNode).trimEnd();
    return serialized;
  } catch {
    return slice.content.textBetween(0, slice.content.size, '\n');
  }
}
