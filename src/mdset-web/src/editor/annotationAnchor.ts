import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { CommentAnchor, CommentThread } from '../types/workspace';

export interface TextSegment {
  textStart: number;
  textEnd: number;
  pmFrom: number;
  pmTo: number;
}

export interface FlattenedDocText {
  flatText: string;
  segments: TextSegment[];
}

export interface AnchorMatchResult {
  pmFrom: number;
  pmTo: number;
  flatStart: number;
  flatEnd: number;
  score: number;
  exact: boolean;
}

export const ANNOTATION_PLUGIN_KEY = new PluginKey<AnnotationPluginState>('mdsetSidecarAnnotations');

export interface AnnotationPluginState {
  decorations: DecorationSet;
  activeThreadId: string | null;
  orphanedIds: Set<string>;
}

/** 将 ProseMirror 文档扁平化为纯文本 + [flatIndex <-> pmPos] 映射段（不污染文档节点） */
export function flattenProseMirrorDoc(doc: PMNode): FlattenedDocText {
  const segments: TextSegment[] = [];
  let flatText = '';
  let lastBlockEnd = -1;

  doc.descendants((node, pos) => {
    if (node.isTextblock && flatText.length > 0 && lastBlockEnd !== flatText.length) {
      flatText += '\n';
      lastBlockEnd = flatText.length;
    }

    if (node.isText && node.text) {
      const start = flatText.length;
      flatText += node.text;
      segments.push({
        textStart: start,
        textEnd: flatText.length,
        pmFrom: pos,
        pmTo: pos + node.nodeSize,
      });
    }
    return true;
  });

  return { flatText, segments };
}

/** 将扁平文本坐标映射回 ProseMirror 文档位置 */
export function flatOffsetToPmPos(segments: TextSegment[], flatOffset: number, preferEnd = false): number | null {
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (flatOffset >= seg.textStart && flatOffset <= seg.textEnd) {
      if (!preferEnd && flatOffset === seg.textEnd && i + 1 < segments.length && segments[i + 1].textStart === flatOffset) {
        continue;
      }
      return seg.pmFrom + (flatOffset - seg.textStart);
    }
  }
  if (segments.length > 0) {
    if (flatOffset <= segments[0].textStart) return segments[0].pmFrom;
    const last = segments[segments.length - 1];
    if (flatOffset >= last.textEnd) return last.pmTo;
  }
  return null;
}

/** 从当前选区抽取持久化用纯文本上下文三元组（prefix 32字 + quote + suffix 32字） */
export function extractAnchorFromSelection(doc: PMNode, pmFrom: number, pmTo: number): CommentAnchor | null {
  if (pmTo <= pmFrom) return null;
  const { flatText, segments } = flattenProseMirrorDoc(doc);
  let flatStart = -1;
  let flatEnd = -1;

  for (const seg of segments) {
    if (flatStart < 0 && pmFrom <= seg.pmTo && pmTo >= seg.pmFrom) {
      const clampedStart = Math.max(pmFrom, seg.pmFrom);
      flatStart = seg.textStart + (clampedStart - seg.pmFrom);
    }
    if (pmTo >= seg.pmFrom && pmFrom <= seg.pmTo) {
      const clampedEnd = Math.min(pmTo, seg.pmTo);
      flatEnd = seg.textStart + (clampedEnd - seg.pmFrom);
    }
  }

  if (flatStart < 0 || flatEnd <= flatStart) return null;
  const quote = flatText.slice(flatStart, flatEnd);
  if (!quote.trim()) return null;

  return {
    quote,
    prefix: flatText.slice(Math.max(0, flatStart - 32), flatStart),
    suffix: flatText.slice(flatEnd, Math.min(flatText.length, flatEnd + 32)),
    fromOffset: flatStart,
    toOffset: flatEnd,
  };
}

/** 计算短串编辑距离（Levenshtein，用于上下文相似度与模糊回退） */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[b.length];
}

function similarity(actual: string, expected: string): number {
  if (!expected) return 1.0;
  if (!actual) return 0.0;
  if (actual === expected) return 1.0;
  const maxLen = Math.max(actual.length, expected.length);
  return Math.max(0, 1 - levenshtein(actual, expected) / maxLen);
}

/**
 * 源自 hypothesis/client match-quote.ts 的两阶段加权文本锚定算法：
 * 阶段 1：快速精确 indexOf 全量枚举 + prefix/suffix/hint 加权消歧
 * 阶段 2：无精确命中时启用受控滑窗模糊回退，低于 0.72 阈值返回 null（降级为孤立批注）
 */
export function matchQuoteInFlatText(
  flatText: string,
  anchor: CommentAnchor,
  minFuzzyScore = 0.72
): { start: number; end: number; score: number; exact: boolean } | null {
  const quote = anchor.quote;
  if (!quote || !flatText) return null;

  const scoreCandidate = (start: number, end: number, quoteScore: number): number => {
    const quoteWeight = 50;
    const prefixWeight = 20;
    const suffixWeight = 20;
    const posWeight = 2;

    const actualPrefix = anchor.prefix
      ? flatText.slice(Math.max(0, start - anchor.prefix.length), start)
      : '';
    const actualSuffix = anchor.suffix
      ? flatText.slice(end, Math.min(flatText.length, end + anchor.suffix.length))
      : '';

    const prefixScore = anchor.prefix ? similarity(actualPrefix, anchor.prefix) : 1.0;
    const suffixScore = anchor.suffix ? similarity(actualSuffix, anchor.suffix) : 1.0;
    const posScore =
      typeof anchor.fromOffset === 'number' && flatText.length > 0
        ? Math.max(0, 1 - Math.abs(start - anchor.fromOffset) / flatText.length)
        : 1.0;

    return (
      (quoteWeight * quoteScore + prefixWeight * prefixScore + suffixWeight * suffixScore + posWeight * posScore) /
      (quoteWeight + prefixWeight + suffixWeight + posWeight)
    );
  };

  // Phase 1: Exact-first scan
  const exactCandidates: Array<{ start: number; end: number; score: number; exact: boolean }> = [];
  let idx = 0;
  while (idx <= flatText.length - quote.length) {
    const found = flatText.indexOf(quote, idx);
    if (found === -1) break;
    exactCandidates.push({
      start: found,
      end: found + quote.length,
      score: scoreCandidate(found, found + quote.length, 1.0),
      exact: true,
    });
    idx = found + 1;
  }

  if (exactCandidates.length > 0) {
    exactCandidates.sort((a, b) => b.score - a.score);
    return exactCandidates[0];
  }

  // Phase 2: Controlled fuzzy fallback (limit quote length for O(N*M) safety)
  if (quote.length < 3 || quote.length > 160 || flatText.length > 200_000) {
    return null;
  }

  const maxErrors = Math.max(1, Math.min(18, Math.floor(quote.length * 0.35)));
  const step = Math.max(1, Math.floor(quote.length / 8));
  let best: { start: number; end: number; score: number; exact: boolean } | null = null;

  for (let pos = 0; pos <= flatText.length - quote.length; pos += step) {
    const slice = flatText.slice(pos, pos + quote.length);
    const dist = levenshtein(slice, quote);
    if (dist <= maxErrors) {
      // 局部微调寻找最优起始点
      const refineStart = Math.max(0, pos - step);
      const refineEnd = Math.min(flatText.length - quote.length, pos + step);
      for (let r = refineStart; r <= refineEnd; r++) {
        const sub = flatText.slice(r, r + quote.length);
        const rDist = levenshtein(sub, quote);
        if (rDist > maxErrors) continue;
        const qScore = 1 - rDist / quote.length;
        const totalScore = scoreCandidate(r, r + quote.length, qScore);
        if (!best || totalScore > best.score) {
          best = { start: r, end: r + quote.length, score: totalScore, exact: false };
        }
      }
    }
  }

  if (best && best.score >= minFuzzyScore) {
    return best;
  }
  return null;
}

/** 在 ProseMirror 文档中解析单条批注线程的精确 PM 区间 */
export function resolveThreadInDoc(doc: PMNode, thread: CommentThread): AnchorMatchResult | null {
  const { flatText, segments } = flattenProseMirrorDoc(doc);
  const matched = matchQuoteInFlatText(flatText, thread.anchor);
  if (!matched) return null;

  const pmFrom = flatOffsetToPmPos(segments, matched.start, false);
  const pmTo = flatOffsetToPmPos(segments, matched.end, true);
  if (pmFrom === null || pmTo === null || pmTo <= pmFrom) return null;

  return {
    pmFrom,
    pmTo,
    flatStart: matched.start,
    flatEnd: matched.end,
    score: matched.score,
    exact: matched.exact,
  };
}

/** 构造 ProseMirror 旁路批注 DecorationSet 插件（编辑期零抖动 tr.mapping 跟随） */
export function createAnnotationDecorationPlugin(onClickThread?: (threadId: string) => void): Plugin<AnnotationPluginState> {
  return new Plugin<AnnotationPluginState>({
    key: ANNOTATION_PLUGIN_KEY,
    state: {
      init: () => ({
        decorations: DecorationSet.empty,
        activeThreadId: null,
        orphanedIds: new Set<string>(),
      }),
      apply(tr, prev) {
        const meta = tr.getMeta(ANNOTATION_PLUGIN_KEY) as
          | { threads: CommentThread[]; activeThreadId: string | null }
          | undefined;

        if (meta) {
          const decos: Decoration[] = [];
          const orphanedIds = new Set<string>();
          for (const thread of meta.threads) {
            if (thread.resolved) continue;
            const resolved = resolveThreadInDoc(tr.doc, thread);
            if (!resolved) {
              orphanedIds.add(thread.id);
              continue;
            }
            const isActive = meta.activeThreadId === thread.id;
            decos.push(
              Decoration.inline(resolved.pmFrom, resolved.pmTo, {
                class: isActive ? 'comment-hl active' : 'comment-hl',
                'data-thread-id': thread.id,
              })
            );
          }
          return {
            decorations: DecorationSet.create(tr.doc, decos),
            activeThreadId: meta.activeThreadId,
            orphanedIds,
          };
        }

        if (tr.docChanged) {
          return {
            ...prev,
            decorations: prev.decorations.map(tr.mapping, tr.doc),
          };
        }

        return prev;
      },
    },
    props: {
      decorations(state) {
        return ANNOTATION_PLUGIN_KEY.getState(state)?.decorations ?? DecorationSet.empty;
      },
      handleClick(_view, _pos, event) {
        const target = event.target as HTMLElement | null;
        const hl = target?.closest?.('[data-thread-id]') as HTMLElement | null;
        if (hl?.dataset.threadId) {
          onClickThread?.(hl.dataset.threadId);
          return true;
        }
        return false;
      },
    },
  });
}
