import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bold,
  CalendarClock,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clipboard,
  ClipboardPaste,
  Code,
  Code2,
  Columns2,
  Copy,
  Eraser,
  Eye,
  FileCode2,
  FilePlus,
  FileText,
  GitBranch,
  Highlighter,
  Image as ImageIcon,
  IndentDecrease,
  IndentIncrease,
  Info,
  Italic,
  Leaf,
  Link2,
  List,
  ListOrdered,
  Maximize2,
  MessageSquarePlus,
  Minus,
  PanelLeft,
  PanelRight,
  PenTool,
  Pilcrow,
  Quote,
  Redo2,
  Replace,
  Rows3,
  Search,
  ShieldCheck,
  Sigma,
  Sparkles,
  Strikethrough,
  Table2,
  Trash2,
  Undo2,
  Wand2,
} from 'lucide-react';
import { type RefObject, useEffect, useState } from 'react';
import { flattenPages, useStudioStore } from '../stores/useStudioStore';
import type { DocTheme } from '../types/workspace';
import type { WysiwygEditorHandle } from './WysiwygEditor';

interface RibbonBarProps {
  editorRef: RefObject<WysiwygEditorHandle | null>;
  onTriggerImageUpload: () => void;
  onOpenDrawingBoard: () => void;
  onPromptAddComment: () => void;
  onStepComment: (delta: 1 | -1) => void;
}

const THEME_CARDS: Array<{ id: DocTheme; name: string; sub: string }> = [
  { id: 'modern', name: '现代简约', sub: 'Fluent' },
  { id: 'academic', name: '学术论文', sub: 'Serif' },
  { id: 'tech', name: '技术文档', sub: 'Code' },
  { id: 'dark', name: '极客暗黑', sub: 'Dark' },
];

const CODE_LANGS = ['ts', 'js', 'csharp', 'python', 'bash', 'json', 'sql', 'yaml', 'markdown'];

const MERMAID_TEMPLATES: Array<{ label: string; snippet: string }> = [
  {
    label: '流程图 (Flowchart)',
    snippet: '```mermaid\nflowchart LR\n  A[需求] --> B[设计] --> C[实现]\n```\n',
  },
  {
    label: '时序图 (Sequence)',
    snippet: '```mermaid\nsequenceDiagram\n  User->>App: Alt+Shift+N\n  App-->>User: 瞬时弹出速记\n```\n',
  },
  {
    label: '状态图 (State)',
    snippet: '```mermaid\nstateDiagram-v2\n  [*] --> 草稿\n  草稿 --> 审阅\n  审阅 --> 已归档\n```\n',
  },
  {
    label: '甘特图 (Gantt)',
    snippet: '```mermaid\ngantt\n  title 项目里程碑\n  section 核心\n  内核开发 :a1, 2026-12-21, 3d\n```\n',
  },
];

export function RibbonBar({
  editorRef,
  onTriggerImageUpload,
  onOpenDrawingBoard,
  onPromptAddComment,
  onStepComment,
}: RibbonBarProps) {
  const {
    activeTab,
    ribbonMode,
    manifest,
    appearance,
    fontPreset,
    lineHeight,
    viewMode,
    splitSyncScroll,
    paragraphIndent,
    leftSidebarVisible,
    rightPanelVisible,
    showResolvedComments,
    activePageId,
    setRibbonMode,
    toggleRibbonMode,
    setAppearance,
    setDocTheme,
    setLayoutWidth,
    setFontPreset,
    setLineHeight,
    setViewMode,
    setZoomPercent,
    toggleSplitSyncScroll,
    toggleParagraphIndent,
    toggleLeftSidebar,
    toggleRightPanel,
    setFocusMode,
    setFindBarOpen,
    createNewPage,
    refreshHealth,
    cleanOrphanAssets,
    toggleShowResolved,
    setStatsModalOpen,
    formatCurrentMarkdown,
    currentMarkdown,
    showToast,
  } = useStudioStore();

  const [openMenu, setOpenMenu] = useState<'table' | 'code' | 'mermaid' | 'pagelink' | null>(null);
  const [tableHover, setTableHover] = useState<{ r: number; c: number }>({ r: 3, c: 3 });

  useEffect(() => {
    if (!openMenu) return;
    const close = () => setOpenMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [openMenu]);

  const currentTheme = manifest?.theme ?? 'modern';
  const currentWidth = manifest?.layoutWidth ?? 'standard';
  const allPages = manifest ? flattenPages(manifest.pages) : [];

  const handleCopyMarkdown = async () => {
    await navigator.clipboard.writeText(currentMarkdown);
    showToast('已复制纯净 Markdown 正文');
  };

  const handleCopyRichHtml = async () => {
    const html = editorRef.current?.getHtml() || '';
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([currentMarkdown], { type: 'text/plain' }),
        }),
      ]);
      showToast('已复制为富文本（可直接粘贴至 Word/微信）');
    } catch {
      await navigator.clipboard.writeText(html);
      showToast('已复制 HTML 片段');
    }
  };

  const handleSmartPaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        editorRef.current?.insertMarkdownSnippet(text);
        showToast('已按纯净 Markdown 粘贴');
      }
    } catch {
      showToast('请直接使用 Ctrl+V 粘贴（自动拦截图片入库）');
    }
  };

  const handleInsertLink = () => {
    const href = window.prompt('输入链接地址（支持相对路径 ./arch.md 或 https://...）:', './');
    if (!href) return;
    editorRef.current?.insertLink(href.trim(), '参考文档');
  };

  return (
    <section
      id="ribbon-wrapper"
      className={ribbonMode === 'compact' ? 'ribbon-compact' : undefined}
    >
      <div id="ribbon-card">
        {activeTab === 'home' && (
          <>
            <div className="ribbon-group">
              <div className="ribbon-group-body">
                <button type="button" className="r-btn r-btn-lg" data-alt-tip={ribbonMode === 'compact' ? '粘贴' : undefined} onClick={() => void handleSmartPaste()}>
                  <ClipboardPaste size={16} />
                  <span>粘贴</span>
                </button>
                <div className="r-col">
                  <button type="button" className="r-btn r-btn-icon" data-alt-tip="复MD" title="复制纯 Markdown" onClick={() => void handleCopyMarkdown()}>
                    <Copy size={13} />
                  </button>
                  <button type="button" className="r-btn r-btn-icon" data-alt-tip="富文" title="复制为富文本 HTML" onClick={() => void handleCopyRichHtml()}>
                    <FileText size={13} />
                  </button>
                </div>
                <div className="r-col">
                  <button type="button" className="r-btn r-btn-icon" data-alt-tip="撤销" title="撤销 (Ctrl+Z)" onClick={() => editorRef.current?.undo()}>
                    <Undo2 size={13} />
                  </button>
                  <button type="button" className="r-btn r-btn-icon" data-alt-tip="重做" title="重做 (Ctrl+Y)" onClick={() => editorRef.current?.redo()}>
                    <Redo2 size={13} />
                  </button>
                </div>
              </div>
              <div className="ribbon-group-label">剪贴板</div>
            </div>

            <div className="ribbon-group">
              <div className="ribbon-group-body">
                <div className="r-col">
                  <div className="r-row">
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="加粗" title="加粗" onClick={() => editorRef.current?.toggleBold()}>
                      <Bold size={14} />
                    </button>
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="斜体" title="斜体" onClick={() => editorRef.current?.toggleItalic()}>
                      <Italic size={14} />
                    </button>
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="删线" title="删除线" onClick={() => editorRef.current?.toggleStrike()}>
                      <Strikethrough size={14} />
                    </button>
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="代码" title="行内代码" onClick={() => editorRef.current?.toggleCode()}>
                      <Code size={14} />
                    </button>
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="高亮" title="高亮标记 (==)" onClick={() => editorRef.current?.toggleHighlight()}>
                      <Highlighter size={14} />
                    </button>
                  </div>
                  <div className="r-row">
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="链接" title="插入链接" onClick={handleInsertLink}>
                      <Link2 size={13} />
                    </button>
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="清格" title="清除格式" onClick={() => editorRef.current?.clearFormatting()}>
                      <Eraser size={13} />
                    </button>
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="整理" title="规范格式化 Markdown" onClick={formatCurrentMarkdown}>
                      <Wand2 size={13} />
                    </button>
                  </div>
                </div>
              </div>
              <div className="ribbon-group-label">行内语义</div>
            </div>

            <div className="ribbon-group">
              <div className="ribbon-group-body">
                <div className="r-col">
                  <div className="r-row">
                    <select
                      className="r-select"
                      defaultValue="0"
                      title="切换标题层级"
                      onChange={(e) => {
                        const lvl = Number(e.target.value) as 0 | 1 | 2 | 3 | 4 | 5 | 6;
                        editorRef.current?.setHeading(lvl);
                      }}
                    >
                      <option value="0">正文</option>
                      <option value="1">H1 标题</option>
                      <option value="2">H2 标题</option>
                      <option value="3">H3 标题</option>
                      <option value="4">H4 标题</option>
                      <option value="5">H5 标题</option>
                    </select>
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="引用" title="块引用" onClick={() => editorRef.current?.toggleBlockquote()}>
                      <Quote size={14} />
                    </button>
                  </div>
                  <div className="r-row">
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="无序" title="无序列表" onClick={() => editorRef.current?.toggleBulletList()}>
                      <List size={14} />
                    </button>
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="有序" title="有序列表" onClick={() => editorRef.current?.toggleOrderedList()}>
                      <ListOrdered size={14} />
                    </button>
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="待办" title="任务清单" onClick={() => editorRef.current?.toggleTaskList()}>
                      <CheckSquare size={14} />
                    </button>
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="缩进" title="增加列表缩进" onClick={() => editorRef.current?.indentList()}>
                      <IndentIncrease size={14} />
                    </button>
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="退格" title="减少列表缩进" onClick={() => editorRef.current?.outdentList()}>
                      <IndentDecrease size={14} />
                    </button>
                  </div>
                </div>
              </div>
              <div className="ribbon-group-label">段落</div>
            </div>

            <div className="ribbon-group">
              <div className="ribbon-group-body">
                <div className="style-gallery">
                  {THEME_CARDS.map((card) => (
                    <button
                      key={card.id}
                      type="button"
                      className={`style-card${currentTheme === card.id ? ' active' : ''}`}
                      onClick={() => void setDocTheme(card.id)}
                    >
                      <div className="style-card-title">{card.name}</div>
                      <div className="style-card-sub">{card.sub}</div>
                    </button>
                  ))}
                </div>
              </div>
              <div className="ribbon-group-label">全局样式库</div>
            </div>

            <div className="ribbon-group">
              <div className="ribbon-group-body">
                <button type="button" className="r-btn r-btn-lg" data-alt-tip={ribbonMode === 'compact' ? '查找' : undefined} onClick={() => setFindBarOpen(true)}>
                  <Search size={16} />
                  <span>查找</span>
                </button>
              </div>
              <div className="ribbon-group-label">编辑</div>
            </div>
          </>
        )}

        {activeTab === 'insert' && (
          <>
            <div className="ribbon-group">
              <div className="ribbon-group-body">
                <button type="button" className="r-btn r-btn-lg" data-alt-tip="插图" onClick={onTriggerImageUpload}>
                  <ImageIcon size={16} />
                  <span>图片</span>
                </button>
                <button
                  type="button"
                  className="r-btn r-btn-lg"
                  data-alt-tip="绘制图"
                  title="手绘一张 PNG 图片并自动入库插入"
                  onClick={onOpenDrawingBoard}
                >
                  <PenTool size={16} />
                  <span>绘制图</span>
                </button>

                {/* 悬浮网格插表选择器 */}
                <div className="ribbon-popover-host" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className={`r-btn r-btn-lg${openMenu === 'table' ? ' active' : ''}`}
                    data-alt-tip="插表"
                    onClick={() => setOpenMenu(openMenu === 'table' ? null : 'table')}
                  >
                    <Table2 size={16} />
                    <span>表格</span>
                  </button>
                  {openMenu === 'table' && (
                    <div className="ribbon-popover-card">
                      <div style={{ fontSize: 11.5, fontWeight: 600 }}>
                        插入 {tableHover.r} × {tableHover.c} 表格
                      </div>
                      <div className="table-grid-matrix">
                        {Array.from({ length: 6 * 7 }).map((_, idx) => {
                          const r = Math.floor(idx / 7) + 1;
                          const c = (idx % 7) + 1;
                          const lit = r <= tableHover.r && c <= tableHover.c;
                          return (
                            <div
                              key={`${r}-${c}`}
                              className={`table-grid-cell${lit ? ' lit' : ''}`}
                              onMouseEnter={() => setTableHover({ r, c })}
                              onClick={() => {
                                editorRef.current?.insertTable(r, c);
                                setOpenMenu(null);
                              }}
                            />
                          );
                        })}
                      </div>
                      <div style={{ display: 'flex', gap: 4, marginTop: 8, flexWrap: 'wrap' }}>
                        <button type="button" className="r-btn r-btn-sm" onClick={() => { editorRef.current?.addTableRowAfter(); setOpenMenu(null); }}>+行</button>
                        <button type="button" className="r-btn r-btn-sm" onClick={() => { editorRef.current?.addTableColAfter(); setOpenMenu(null); }}>+列</button>
                        <button type="button" className="r-btn r-btn-sm" onClick={() => { editorRef.current?.deleteTableRow(); setOpenMenu(null); }}>-行</button>
                        <button type="button" className="r-btn r-btn-sm" onClick={() => { editorRef.current?.deleteTableCol(); setOpenMenu(null); }}>-列</button>
                        <button type="button" className="r-btn r-btn-sm" style={{ color: 'var(--danger)' }} onClick={() => { editorRef.current?.deleteTable(); setOpenMenu(null); }}>删表</button>
                      </div>
                    </div>
                  )}
                </div>

                {/* 代码块语言选择器 */}
                <div className="ribbon-popover-host" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className={`r-btn r-btn-lg${openMenu === 'code' ? ' active' : ''}`}
                    data-alt-tip="代码块"
                    onClick={() => setOpenMenu(openMenu === 'code' ? null : 'code')}
                  >
                    <Code2 size={16} />
                    <span>代码块</span>
                  </button>
                  {openMenu === 'code' && (
                    <div className="ribbon-popover-card" style={{ minWidth: 130 }}>
                      {CODE_LANGS.map((lang) => (
                        <button
                          key={lang}
                          type="button"
                          className="tree-ctx-item"
                          style={{ width: '100%' }}
                          onClick={() => {
                            editorRef.current?.insertCodeBlock(lang);
                            setOpenMenu(null);
                          }}
                        >
                          {lang}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button type="button" className="r-btn r-btn-icon" data-alt-tip="分割线" title="插入分割线" onClick={() => editorRef.current?.insertHorizontalRule()}>
                  <Minus size={15} />
                </button>
                <button
                  type="button"
                  className="r-btn r-btn-icon"
                  data-alt-tip="时间戳"
                  title="插入当前日期时间"
                  onClick={() => editorRef.current?.insertMarkdownSnippet(new Date().toLocaleString('zh-CN', { hour12: false }))}
                >
                  <CalendarClock size={15} />
                </button>
              </div>
              <div className="ribbon-group-label">媒体与结构</div>
            </div>

            <div className="ribbon-group">
              <div className="ribbon-group-body">
                <div className="r-col">
                  <div className="r-row">
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="提示框" title="Info 提示框" onClick={() => editorRef.current?.insertCallout('info')}>
                      <Info size={14} />
                    </button>
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="技巧框" title="Tip 技巧框" onClick={() => editorRef.current?.insertCallout('tip')}>
                      <Sparkles size={14} />
                    </button>
                  </div>
                  <div className="r-row">
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="警告框" title="Warning 警告框" onClick={() => editorRef.current?.insertCallout('warning')}>
                      <AlertTriangle size={14} />
                    </button>
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="危险框" title="Danger 危险框" onClick={() => editorRef.current?.insertCallout('danger')}>
                      <AlertCircle size={14} />
                    </button>
                  </div>
                </div>
              </div>
              <div className="ribbon-group-label">Callout</div>
            </div>

            <div className="ribbon-group">
              <div className="ribbon-group-body">
                <div className="ribbon-popover-host" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className={`r-btn r-btn-lg${openMenu === 'mermaid' ? ' active' : ''}`}
                    data-alt-tip="图表"
                    onClick={() => setOpenMenu(openMenu === 'mermaid' ? null : 'mermaid')}
                  >
                    <GitBranch size={16} />
                    <span>Mermaid</span>
                  </button>
                  {openMenu === 'mermaid' && (
                    <div className="ribbon-popover-card" style={{ minWidth: 170 }}>
                      {MERMAID_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.label}
                          type="button"
                          className="tree-ctx-item"
                          style={{ width: '100%' }}
                          onClick={() => {
                            editorRef.current?.insertMarkdownSnippet(tpl.snippet);
                            setOpenMenu(null);
                          }}
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className="r-btn r-btn-lg"
                  data-alt-tip="公式"
                  onClick={() => editorRef.current?.insertMarkdownSnippet('```math\nE = mc^2\n```\n')}
                >
                  <Sigma size={16} />
                  <span>公式</span>
                </button>
              </div>
              <div className="ribbon-group-label">图表与公式</div>
            </div>

            <div className="ribbon-group">
              <div className="ribbon-group-body">
                <button type="button" className="r-btn r-btn-icon" data-alt-tip="新同页" title="新建同级页" onClick={() => void createNewPage(null)}>
                  <FilePlus size={15} />
                </button>
                <button type="button" className="r-btn r-btn-icon" data-alt-tip="新子页" title="新建当前页的子页" onClick={() => void createNewPage(activePageId)}>
                  <ArrowRight size={15} />
                </button>

                {/* 跨页链接选择器 */}
                <div className="ribbon-popover-host" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className={`r-btn r-btn-lg${openMenu === 'pagelink' ? ' active' : ''}`}
                    data-alt-tip="跨页链"
                    onClick={() => setOpenMenu(openMenu === 'pagelink' ? null : 'pagelink')}
                  >
                    <Link2 size={16} />
                    <span>跨页链</span>
                  </button>
                  {openMenu === 'pagelink' && (
                    <div className="ribbon-popover-card" style={{ minWidth: 210, maxHeight: 240, overflowY: 'auto' }}>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', padding: '2px 6px 6px' }}>选择目标页面插入相对链接</div>
                      {allPages.map((p) => {
                        const fileName = p.path.split('/').pop() || p.path;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            className="tree-ctx-item"
                            style={{ width: '100%' }}
                            onClick={() => {
                              editorRef.current?.insertLink(`./${fileName}`, p.title);
                              setOpenMenu(null);
                            }}
                          >
                            {p.title}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
              <div className="ribbon-group-label">页面</div>
            </div>
          </>
        )}

        {activeTab === 'layout' && (
          <>
            <div className="ribbon-group">
              <div className="ribbon-group-body">
                <button type="button" className={`r-btn r-btn-sm${currentWidth === 'narrow' ? ' active' : ''}`} data-alt-tip="窄栏" onClick={() => void setLayoutWidth('narrow')}>
                  窄栏 720
                </button>
                <button type="button" className={`r-btn r-btn-sm${currentWidth === 'standard' ? ' active' : ''}`} data-alt-tip="标准宽" onClick={() => void setLayoutWidth('standard')}>
                  标准 920
                </button>
                <button type="button" className={`r-btn r-btn-sm${currentWidth === 'full' ? ' active' : ''}`} data-alt-tip="全宽" onClick={() => void setLayoutWidth('full')}>
                  全宽 100%
                </button>
              </div>
              <div className="ribbon-group-label">画布宽度</div>
            </div>

            <div className="ribbon-group">
              <div className="ribbon-group-body">
                <button type="button" className={`r-btn r-btn-sm${appearance === 'light' ? ' active' : ''}`} data-alt-tip="浅色" onClick={() => setAppearance('light')}>
                  浅色
                </button>
                <button type="button" className={`r-btn r-btn-sm${appearance === 'eyecare' ? ' active' : ''}`} data-alt-tip="护眼绿" onClick={() => setAppearance('eyecare')}>
                  <Leaf size={12} /> 护眼绿
                </button>
                <button type="button" className={`r-btn r-btn-sm${appearance === 'sepia' ? ' active' : ''}`} data-alt-tip="暖纸" onClick={() => setAppearance('sepia')}>
                  暖纸
                </button>
                <button type="button" className={`r-btn r-btn-sm${appearance === 'dark' ? ' active' : ''}`} data-alt-tip="暗黑" onClick={() => setAppearance('dark')}>
                  暗黑
                </button>
              </div>
              <div className="ribbon-group-label">外观模式</div>
            </div>

            <div className="ribbon-group">
              <div className="ribbon-group-body">
                <div className="r-col">
                  <div className="r-row">
                    <button type="button" className={`r-btn r-btn-sm${fontPreset === 'sans' ? ' active' : ''}`} onClick={() => setFontPreset('sans')}>无衬线</button>
                    <button type="button" className={`r-btn r-btn-sm${fontPreset === 'serif' ? ' active' : ''}`} onClick={() => setFontPreset('serif')}>衬线</button>
                    <button type="button" className={`r-btn r-btn-sm${fontPreset === 'mono' ? ' active' : ''}`} onClick={() => setFontPreset('mono')}>等宽</button>
                  </div>
                  <div className="r-row">
                    {[1.5, 1.75, 2.0].map((lh) => (
                      <button key={lh} type="button" className={`r-btn r-btn-sm${lineHeight === lh ? ' active' : ''}`} onClick={() => setLineHeight(lh)}>
                        {lh}x
                      </button>
                    ))}
                    <button
                      type="button"
                      className={`r-btn r-btn-icon${paragraphIndent ? ' active' : ''}`}
                      data-alt-tip="首行缩"
                      title="切换中文段落首行缩进 2em"
                      onClick={toggleParagraphIndent}
                    >
                      <Pilcrow size={13} />
                    </button>
                  </div>
                </div>
              </div>
              <div className="ribbon-group-label">排版预设</div>
            </div>
          </>
        )}

        {activeTab === 'reference' && (
          <div className="ribbon-group">
            <div className="ribbon-group-body">
              <button type="button" className="r-btn r-btn-lg" data-alt-tip="页目录" onClick={() => editorRef.current?.insertMarkdownSnippet('\n[TOC]\n')}>
                <FileText size={16} />
                <span>页目录</span>
              </button>
              <button type="button" className="r-btn r-btn-lg" data-alt-tip="脚注" onClick={() => editorRef.current?.insertMarkdownSnippet('[^1]\n\n[^1]: 脚注说明内容\n')}>
                <Rows3 size={16} />
                <span>脚注</span>
              </button>
              <button type="button" className="r-btn r-btn-lg" data-alt-tip="反链" onClick={() => toggleRightPanel('backlinks')}>
                <Link2 size={16} />
                <span>反向链接</span>
              </button>
            </div>
            <div className="ribbon-group-label">索引与知识关联</div>
          </div>
        )}

        {activeTab === 'review' && (
          <>
            <div className="ribbon-group">
              <div className="ribbon-group-body">
                <button type="button" className="r-btn r-btn-lg" data-alt-tip="新批注" onClick={onPromptAddComment}>
                  <MessageSquarePlus size={16} />
                  <span>新建批注</span>
                </button>
                <div className="r-col">
                  <div className="r-row">
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="上条" title="上一条批注" onClick={() => onStepComment(-1)}>
                      <ArrowUp size={13} />
                    </button>
                    <button type="button" className="r-btn r-btn-icon" data-alt-tip="下条" title="下一条批注" onClick={() => onStepComment(1)}>
                      <ArrowDown size={13} />
                    </button>
                  </div>
                  <button type="button" className={`r-btn r-btn-sm${showResolvedComments ? ' active' : ''}`} data-alt-tip="已解决" onClick={toggleShowResolved}>
                    <Eye size={12} /> {showResolvedComments ? '隐藏已解' : '显已解决'}
                  </button>
                </div>
              </div>
              <div className="ribbon-group-label">旁路批注</div>
            </div>

            <div className="ribbon-group">
              <div className="ribbon-group-body">
                <button
                  type="button"
                  className="r-btn r-btn-lg"
                  data-alt-tip="体检"
                  onClick={async () => {
                    const rep = await refreshHealth();
                    toggleRightPanel('assets');
                    if (rep) showToast(`死链 ${rep.brokenLinks.length} 处 · 孤儿图 ${rep.orphanAssets.length} 张`);
                  }}
                >
                  <ShieldCheck size={16} />
                  <span>体检</span>
                </button>
                <button type="button" className="r-btn r-btn-lg" data-alt-tip="清孤儿" onClick={() => void cleanOrphanAssets()}>
                  <Trash2 size={16} />
                  <span>清孤儿</span>
                </button>
                <button type="button" className="r-btn r-btn-lg" data-alt-tip="统计" onClick={() => setStatsModalOpen(true)}>
                  <Clipboard size={16} />
                  <span>统计</span>
                </button>
              </div>
              <div className="ribbon-group-label">校验与统计</div>
            </div>
          </>
        )}

        {activeTab === 'view' && (
          <>
            <div className="ribbon-group">
              <div className="ribbon-group-body">
                <button type="button" className={`r-btn r-btn-lg${viewMode === 'wysiwyg' ? ' active' : ''}`} data-alt-tip="所见" onClick={() => setViewMode('wysiwyg')}>
                  <Eye size={16} />
                  <span>所见</span>
                </button>
                <button type="button" className={`r-btn r-btn-lg${viewMode === 'source' ? ' active' : ''}`} data-alt-tip="源码" onClick={() => setViewMode('source')}>
                  <FileCode2 size={16} />
                  <span>源码</span>
                </button>
                <button type="button" className={`r-btn r-btn-lg${viewMode === 'split' ? ' active' : ''}`} data-alt-tip="分栏" onClick={() => setViewMode('split')}>
                  <Columns2 size={16} />
                  <span>分栏</span>
                </button>
                <button type="button" className={`r-btn r-btn-sm${splitSyncScroll ? ' active' : ''}`} data-alt-tip="同滚" onClick={toggleSplitSyncScroll}>
                  双栏同滚
                </button>
              </div>
              <div className="ribbon-group-label">编辑模式</div>
            </div>

            <div className="ribbon-group">
              <div className="ribbon-group-body">
                <button type="button" className={`r-btn r-btn-sm${ribbonMode === 'classic' ? ' active' : ''}`} onClick={() => setRibbonMode('classic')}>经典功能区</button>
                <button type="button" className={`r-btn r-btn-sm${ribbonMode === 'compact' ? ' active' : ''}`} onClick={() => setRibbonMode('compact')}>单行精简</button>
                <button type="button" className={`r-btn r-btn-sm${leftSidebarVisible ? ' active' : ''}`} data-alt-tip="导航" onClick={() => toggleLeftSidebar()}>
                  <PanelLeft size={13} /> 导航栏
                </button>
                <button type="button" className={`r-btn r-btn-sm${rightPanelVisible ? ' active' : ''}`} data-alt-tip="旁路" onClick={() => toggleRightPanel()}>
                  <PanelRight size={13} /> 旁路栏
                </button>
                <button type="button" className="r-btn r-btn-sm" data-alt-tip="专注" onClick={() => setFocusMode(true)}>
                  <Maximize2 size={13} /> 专注
                </button>
                <button type="button" className="r-btn r-btn-icon" data-alt-tip="100%" title="重置缩放 100%" onClick={() => setZoomPercent(100)}>
                  <Replace size={13} />
                </button>
              </div>
              <div className="ribbon-group-label">工作区布局</div>
            </div>
          </>
        )}

        <button
          id="ribbon-collapse-btn"
          className="ribbon-collapse-btn"
          type="button"
          data-alt-tip={ribbonMode === 'classic' ? '精简' : '经典'}
          data-alt-pos="left"
          title="切换功能区形态（经典功能区 ↔ 单行精简）"
          onClick={toggleRibbonMode}
        >
          {ribbonMode === 'classic' ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      </div>
    </section>
  );
}
