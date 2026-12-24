import { parseMarkdownToTipTapHtml } from '../editor/markdownCodec';
import type { IWorkspaceBridge, ProjectManifest } from '../types/workspace';

export type ExportScope = 'workspace' | 'current-page';

/** 面向未来格式扩展的标准导出上下文 */
export interface ExportContext {
  bridge: IWorkspaceBridge;
  manifest: ProjectManifest;
  activePageId: string | null;
  activePagePath: string | null;
  activePageTitle: string;
  currentMarkdown: string;
  targetPath: string;
  scope: ExportScope;
  options: Record<string, unknown>;
}

/** 标准导出返回结果 */
export interface ExportExecutionResult {
  outputPath: string;
  bytes: number;
  summary: string;
}

/** 可插拔导出器接口（新增 PDF / DOCX / HTML 等格式只需实现此接口并调用 registerExporter） */
export interface IWorkspaceExporter {
  readonly id: string;
  readonly label: string;
  readonly extension: string;
  readonly filterLabel: string;
  readonly description: string;
  readonly supportedScopes: ExportScope[];
  export(ctx: ExportContext): Promise<ExportExecutionResult>;
}

const exporterRegistry = new Map<string, IWorkspaceExporter>();

/** 注册导出器（后注册同 id 覆盖旧实现） */
export function registerExporter(exporter: IWorkspaceExporter): void {
  exporterRegistry.set(exporter.id, exporter);
}

/** 列出全部已注册导出器 */
export function listExporters(): IWorkspaceExporter[] {
  return Array.from(exporterRegistry.values());
}

/** 按 id 获取导出器 */
export function getExporter(id: string): IWorkspaceExporter | undefined {
  return exporterRegistry.get(id);
}

/** 将页面内 <img> 转为内联 data URL，确保离线 SVG foreignObject 渲染到 Canvas 时无跨域污染 */
async function inlineImagesForExport(container: HTMLElement): Promise<void> {
  const imgs = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    imgs.map(async (img) => {
      const src = img.getAttribute('src');
      if (!src || src.startsWith('data:')) return;
      try {
        const resp = await fetch(src);
        if (!resp.ok) return;
        const blob = await resp.blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(reader.error ?? new Error('图片读取失败'));
          reader.readAsDataURL(blob);
        });
        img.setAttribute('src', dataUrl);
      } catch {
        // 无法读取的图片保持原样
      }
    })
  );
}

/** 将 HTML 内容离线栅格化为高分辨率 PNG Base64 */
async function renderArticleToPngBase64(htmlMarkup: string, scale = 2, widthPx = 860): Promise<string> {
  const sandbox = document.createElement('div');
  sandbox.style.cssText = [
    'position:fixed',
    'left:-10000px',
    'top:0',
    `width:${widthPx}px`,
    'padding:44px 52px',
    'background:#ffffff',
    'color:#1f2328',
    'font-family:"Segoe UI","Microsoft YaHei UI",system-ui,sans-serif',
    'font-size:15.5px',
    'line-height:1.75',
    'box-sizing:border-box',
  ].join(';');
  sandbox.innerHTML = htmlMarkup;
  document.body.appendChild(sandbox);

  try {
    await inlineImagesForExport(sandbox);
    const heightPx = Math.max(240, Math.ceil(sandbox.scrollHeight) + 24);
    const xhtml = new XMLSerializer().serializeToString(sandbox);
    const exportCss = `
      .md-export-root { width:${widthPx}px; padding:44px 52px; background:#ffffff; color:#1f2328; font-family:"Segoe UI","Microsoft YaHei UI",system-ui,sans-serif; font-size:15.5px; line-height:1.75; box-sizing:border-box; }
      .md-export-root h1 { font-size:28px; margin:0 0 16px; border-bottom:1px solid #e5e7eb; padding-bottom:8px; }
      .md-export-root h2 { font-size:21px; margin:24px 0 12px; }
      .md-export-root h3 { font-size:17px; margin:18px 0 8px; }
      .md-export-root p { margin:0 0 12px; }
      .md-export-root code { font-family:Cascadia Code,Consolas,monospace; background:#f3f4f6; padding:2px 5px; border-radius:4px; font-size:0.9em; }
      .md-export-root pre { background:#f6f8fa; border:1px solid #e5e7eb; border-radius:8px; padding:14px 16px; overflow:hidden; white-space:pre-wrap; word-break:break-word; }
      .md-export-root pre code { background:transparent; padding:0; }
      .md-export-root blockquote, .md-export-root .callout { border-left:4px solid #0f6cbd; background:#f3f8fd; padding:10px 14px; border-radius:6px; margin:12px 0; }
      .md-export-root table { width:100%; border-collapse:collapse; margin:14px 0; font-size:14px; }
      .md-export-root th, .md-export-root td { border:1px solid #d1d5db; padding:7px 10px; text-align:left; }
      .md-export-root th { background:#f3f4f6; font-weight:600; }
      .md-export-root img { max-width:100%; height:auto; border-radius:6px; }
      .md-export-root a { color:#0f6cbd; text-decoration:none; }
      .md-export-root hr { border:none; border-top:1px solid #e5e7eb; margin:20px 0; }
      .md-export-root ul, .md-export-root ol { padding-left:24px; margin:0 0 12px; }
    `;

    // 用独立外层容器确保样式命中
    const wrappedBody = xhtml.replace(/^<div\b/, '<div class="md-export-root"');
    const svgXml = `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}">
      <foreignObject width="100%" height="100%">
        <div xmlns="http://www.w3.org/1999/xhtml"><style>${exportCss}</style>${wrappedBody}</div>
      </foreignObject>
    </svg>`;

    const svgBlob = new Blob([svgXml], { type: 'image/svg+xml;charset=utf-8' });
    const svgUrl = URL.createObjectURL(svgBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('SVG 转 PNG 渲染失败'));
        el.src = svgUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(widthPx * scale);
      canvas.height = Math.round(heightPx * scale);
      const ctx2d = canvas.getContext('2d');
      if (!ctx2d) throw new Error('无法初始化 Canvas 2D 上下文');
      ctx2d.scale(scale, scale);
      ctx2d.fillStyle = '#ffffff';
      ctx2d.fillRect(0, 0, widthPx, heightPx);
      ctx2d.drawImage(img, 0, 0, widthPx, heightPx);
      const dataUrl = canvas.toDataURL('image/png');
      return dataUrl.slice(dataUrl.indexOf(',') + 1);
    } finally {
      URL.revokeObjectURL(svgUrl);
    }
  } finally {
    sandbox.remove();
  }
}

// ============================================================================
// 内置默认导出器注册（*.mdset.zip / 合并单文件 *.md / 长图 *.png）
// ============================================================================

registerExporter({
  id: 'mdset-zip',
  label: 'MDSet 分发包',
  extension: 'mdset.zip',
  filterLabel: 'MDSet 归档分发包',
  description: '打包完整工作区（页面 + 托管图片 + 旁路批注），支持剔除孤儿图与 AES-256-GCM 认证加密。',
  supportedScopes: ['workspace'],
  async export(ctx) {
    const excludeOrphanAssets = ctx.options.excludeOrphanAssets !== false;
    const password = typeof ctx.options.password === 'string' && ctx.options.password ? ctx.options.password : undefined;
    const res = await ctx.bridge.exportArchive({
      targetZipPath: ctx.targetPath,
      excludeOrphanAssets,
      password,
    });
    return {
      outputPath: res.outputPath,
      bytes: res.totalBytes,
      summary: `已导出归档包 (${(res.totalBytes / 1024).toFixed(1)} KB${res.isEncrypted ? ' · AES-256-GCM 加密' : ''})`,
    };
  },
});

registerExporter({
  id: 'single-md',
  label: '单文件 Markdown',
  extension: 'md',
  filterLabel: 'Markdown 文档',
  description: '将整套文档集按页面树合并（或仅当前页）导出为单个纯净 .md 文件，便于外部平台发布。',
  supportedScopes: ['workspace', 'current-page'],
  async export(ctx) {
    const includeToc = ctx.options.includeToc !== false;
    const singlePageRel = ctx.scope === 'current-page' ? ctx.activePagePath || undefined : undefined;
    const res = await ctx.bridge.exportSingleMarkdown(ctx.targetPath, includeToc, singlePageRel);
    return {
      outputPath: res.outputPath,
      bytes: res.bytes,
      summary: `已导出单文件 Markdown（共 ${res.pageCount} 页 · ${(res.bytes / 1024).toFixed(1)} KB）`,
    };
  },
});

registerExporter({
  id: 'png-image',
  label: 'PNG 长图',
  extension: 'png',
  filterLabel: 'PNG 图片',
  description: '将当前页排版内容离线渲染为高清 PNG 长图，适合快速分享至即时通讯与文档汇报。',
  supportedScopes: ['current-page'],
  async export(ctx) {
    const scale = Number(ctx.options.scale) === 1 ? 1 : 2;
    const useLiveDom = ctx.options.useLiveDom !== false;
    const liveArticle = useLiveDom ? document.getElementById('wysiwyg-article') : null;
    const htmlMarkup =
      liveArticle && liveArticle.innerHTML.trim().length > 0
        ? liveArticle.innerHTML
        : parseMarkdownToTipTapHtml(ctx.currentMarkdown);
    const pngBase64 = await renderArticleToPngBase64(htmlMarkup, scale);
    const res = await ctx.bridge.writeExportFile(ctx.targetPath, pngBase64, true);
    return {
      outputPath: res.outputPath,
      bytes: res.bytes,
      summary: `已导出 ${scale}x 高清 PNG 长图 (${(res.bytes / 1024).toFixed(1)} KB)`,
    };
  },
});
