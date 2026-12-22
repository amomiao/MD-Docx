import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  CheckSquare,
  Code2,
  FileText,
  GitBranch,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Info,
  List,
  ListOrdered,
  Minus,
  Quote,
  Sigma,
  Sparkles,
  Table2,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import type { PageNode } from '../types/workspace';

export interface SlashMenuItem {
  id: string;
  category: '页面链接' | '基础块' | '提示与图表';
  label: string;
  subtitle?: string;
  keywords: string[];
  icon: ReactNode;
  run: () => void;
}

export interface SlashTriggerState {
  query: string;
  from: number;
  to: number;
  top: number;
  left: number;
}

export function buildSlashMenuItems(params: {
  pages: PageNode[];
  onInsertPageLink: (page: PageNode) => void;
  onHeading: (level: 1 | 2 | 3) => void;
  onTaskList: () => void;
  onBulletList: () => void;
  onOrderedList: () => void;
  onTable: () => void;
  onCodeBlock: () => void;
  onBlockquote: () => void;
  onHorizontalRule: () => void;
  onCallout: (kind: 'info' | 'tip' | 'warning' | 'danger') => void;
  onMermaid: () => void;
  onMath: () => void;
  onImage: () => void;
  onTimestamp: () => void;
}): SlashMenuItem[] {
  const pageItems: SlashMenuItem[] = params.pages
    .filter((p) => p.status !== 'missing')
    .map((p) => {
      const fileName = p.path.split('/').pop() || p.path;
      return {
        id: `link-${p.id}`,
        category: '页面链接',
        label: p.title,
        subtitle: fileName,
        keywords: ['link', 'page', '链接', '页面', p.title, fileName, p.path],
        icon: <FileText size={14} style={{ color: 'var(--brand-primary)' }} />,
        run: () => params.onInsertPageLink(p),
      };
    });

  const blockItems: SlashMenuItem[] = [
    {
      id: 'h1',
      category: '基础块',
      label: '一级标题',
      subtitle: 'H1',
      keywords: ['h1', 'heading', '标题', '一级'],
      icon: <Heading1 size={14} />,
      run: () => params.onHeading(1),
    },
    {
      id: 'h2',
      category: '基础块',
      label: '二级标题',
      subtitle: 'H2',
      keywords: ['h2', 'heading', '标题', '二级'],
      icon: <Heading2 size={14} />,
      run: () => params.onHeading(2),
    },
    {
      id: 'h3',
      category: '基础块',
      label: '三级标题',
      subtitle: 'H3',
      keywords: ['h3', 'heading', '标题', '三级'],
      icon: <Heading3 size={14} />,
      run: () => params.onHeading(3),
    },
    {
      id: 'todo',
      category: '基础块',
      label: '任务待办清单',
      subtitle: '- [ ]',
      keywords: ['todo', 'task', 'check', '待办', '任务', '清单'],
      icon: <CheckSquare size={14} />,
      run: params.onTaskList,
    },
    {
      id: 'bullet',
      category: '基础块',
      label: '无序列表',
      subtitle: '- 列表',
      keywords: ['ul', 'bullet', 'list', '无序', '列表'],
      icon: <List size={14} />,
      run: params.onBulletList,
    },
    {
      id: 'ordered',
      category: '基础块',
      label: '有序列表',
      subtitle: '1. 列表',
      keywords: ['ol', 'ordered', 'number', '有序', '编号'],
      icon: <ListOrdered size={14} />,
      run: params.onOrderedList,
    },
    {
      id: 'table',
      category: '基础块',
      label: '插入表格 (3×3)',
      subtitle: 'GFM Table',
      keywords: ['table', 'grid', '表格', '表'],
      icon: <Table2 size={14} />,
      run: params.onTable,
    },
    {
      id: 'code',
      category: '基础块',
      label: '代码块',
      subtitle: '```',
      keywords: ['code', 'fence', '代码', '代码块'],
      icon: <Code2 size={14} />,
      run: params.onCodeBlock,
    },
    {
      id: 'quote',
      category: '基础块',
      label: '引用块',
      subtitle: '> Quote',
      keywords: ['quote', 'blockquote', '引用'],
      icon: <Quote size={14} />,
      run: params.onBlockquote,
    },
    {
      id: 'hr',
      category: '基础块',
      label: '分割线',
      subtitle: '---',
      keywords: ['hr', 'divider', 'line', '分割线'],
      icon: <Minus size={14} />,
      run: params.onHorizontalRule,
    },
    {
      id: 'image',
      category: '基础块',
      label: '插入本地图片',
      subtitle: '自动托管入库',
      keywords: ['img', 'image', 'pic', '图片', '插图'],
      icon: <ImageIcon size={14} />,
      run: params.onImage,
    },
    {
      id: 'time',
      category: '基础块',
      label: '插入当前时间戳',
      subtitle: 'Date & Time',
      keywords: ['time', 'date', 'now', '时间', '日期'],
      icon: <CalendarClock size={14} />,
      run: params.onTimestamp,
    },
  ];

  const richItems: SlashMenuItem[] = [
    {
      id: 'callout-info',
      category: '提示与图表',
      label: 'Info 提示框',
      subtitle: '> [!INFO]',
      keywords: ['callout', 'info', 'note', '提示', '信息'],
      icon: <Info size={14} style={{ color: 'var(--brand-primary)' }} />,
      run: () => params.onCallout('info'),
    },
    {
      id: 'callout-tip',
      category: '提示与图表',
      label: 'Tip 技巧框',
      subtitle: '> [!TIP]',
      keywords: ['callout', 'tip', '技巧', '建议'],
      icon: <Sparkles size={14} style={{ color: 'var(--success)' }} />,
      run: () => params.onCallout('tip'),
    },
    {
      id: 'callout-warn',
      category: '提示与图表',
      label: 'Warning 警告框',
      subtitle: '> [!WARNING]',
      keywords: ['callout', 'warn', 'warning', '警告', '注意'],
      icon: <AlertTriangle size={14} style={{ color: '#D97706' }} />,
      run: () => params.onCallout('warning'),
    },
    {
      id: 'callout-danger',
      category: '提示与图表',
      label: 'Danger 危险框',
      subtitle: '> [!DANGER]',
      keywords: ['callout', 'danger', 'error', '危险', '错误'],
      icon: <AlertCircle size={14} style={{ color: 'var(--danger)' }} />,
      run: () => params.onCallout('danger'),
    },
    {
      id: 'mermaid',
      category: '提示与图表',
      label: 'Mermaid 流程图',
      subtitle: '```mermaid',
      keywords: ['mermaid', 'diagram', 'chart', '流程图', '图表'],
      icon: <GitBranch size={14} />,
      run: params.onMermaid,
    },
    {
      id: 'math',
      category: '提示与图表',
      label: 'LaTeX 公式块',
      subtitle: '```math',
      keywords: ['math', 'latex', 'katex', '公式'],
      icon: <Sigma size={14} />,
      run: params.onMath,
    },
  ];

  return [...pageItems, ...blockItems, ...richItems];
}

export function filterSlashItems(items: SlashMenuItem[], query: string): SlashMenuItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items.slice(0, 14);
  return items.filter(
    (item) =>
      item.label.toLowerCase().includes(q) ||
      (item.subtitle && item.subtitle.toLowerCase().includes(q)) ||
      item.keywords.some((kw) => kw.toLowerCase().includes(q))
  );
}

interface SlashCommandMenuProps {
  trigger: SlashTriggerState;
  items: SlashMenuItem[];
  activeIndex: number;
  onSelect: (item: SlashMenuItem) => void;
  onHoverIndex: (idx: number) => void;
}

/** 仿 AFFiNE 不抢焦点的 `/` 快捷插入悬浮窗（无匹配时自动不渲染，绝不打断输入心流） */
export function SlashCommandMenu({
  trigger,
  items,
  activeIndex,
  onSelect,
  onHoverIndex,
}: SlashCommandMenuProps) {
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const listEl = listRef.current;
    if (!listEl) return;
    const activeEl = listEl.querySelector('.slash-menu-item.active') as HTMLElement | null;
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, items]);

  if (items.length === 0) return null;

  let lastCat: string | null = null;

  return (
    <div
      className="slash-menu-popup"
      style={{
        top: `${Math.min(window.innerHeight - 300, Math.max(48, trigger.top + 6))}px`,
        left: `${Math.min(window.innerWidth - 290, Math.max(16, trigger.left))}px`,
      }}
      onMouseDown={(e) => {
        // 严禁抢占编辑器焦点，保证继续打字可自然过滤或关闭菜单
        e.preventDefault();
      }}
    >
      <div className="slash-menu-hdr">
        <span>快捷插入 {trigger.query ? `· "${trigger.query}"` : '· 输入关键词过滤或继续打字'}</span>
        <span style={{ opacity: 0.7 }}>↑↓ Enter</span>
      </div>
      <div ref={listRef} className="slash-menu-list">
        {items.map((item, idx) => {
          const showCat = item.category !== lastCat;
          lastCat = item.category;
          return (
            <div key={item.id}>
              {showCat && <div className="slash-menu-cat">{item.category}</div>}
              <button
                type="button"
                className={`slash-menu-item${idx === activeIndex ? ' active' : ''}`}
                onMouseEnter={() => onHoverIndex(idx)}
                onClick={() => onSelect(item)}
              >
                <span className="slash-menu-icon">{item.icon}</span>
                <span className="slash-menu-label">{item.label}</span>
                {item.subtitle && <span className="slash-menu-sub">{item.subtitle}</span>}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
