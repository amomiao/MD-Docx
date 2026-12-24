import {
  ArrowRight,
  Circle,
  Eraser,
  Minus,
  PenTool,
  Redo2,
  Square,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useRef, useState } from 'react';

type DrawTool = 'pen' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'eraser';

interface DrawingBoardModalProps {
  open: boolean;
  onClose: () => void;
  onInsertPng: (file: File, alt: string) => Promise<void>;
}

const COLOR_SWATCHES = ['#1F2937', '#0F6CBD', '#DC2626', '#16A34A', '#EA580C', '#7C3AED', '#FFFFFF'];
const STROKE_WIDTHS = [2, 4, 6, 10];
const SIZE_PRESETS = [
  { label: '800 × 480', w: 800, h: 480 },
  { label: '1000 × 600', w: 1000, h: 600 },
  { label: '640 × 640', w: 640, h: 640 },
];

export function DrawingBoardModal({ open, onClose, onInsertPng }: DrawingBoardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const snapshotBeforeShapeRef = useRef<ImageData | null>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);
  const isDrawingRef = useRef(false);

  const [tool, setTool] = useState<DrawTool>('pen');
  const [color, setColor] = useState('#1F2937');
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [transparentBg, setTransparentBg] = useState(false);
  const [canvasSize, setCanvasSize] = useState(SIZE_PRESETS[0]);
  const [altText, setAltText] = useState('手绘草图');
  const [saving, setSaving] = useState(false);
  const [historyTick, setHistoryTick] = useState(0);

  const undoStackRef = useRef<ImageData[]>([]);
  const redoStackRef = useRef<ImageData[]>([]);

  const initCanvas = useCallback(
    (w: number, h: number, transparent: boolean) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      if (!transparent) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
      }
      undoStackRef.current = [];
      redoStackRef.current = [];
      setHistoryTick((t) => t + 1);
    },
    []
  );

  useEffect(() => {
    if (!open) return;
    initCanvas(canvasSize.w, canvasSize.h, transparentBg);
  }, [open, canvasSize, transparentBg, initCanvas]);

  const pushUndoSnapshot = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const snap = ctx.getImageData(0, 0, canvas.width, canvas.height);
    undoStackRef.current.push(snap);
    if (undoStackRef.current.length > 30) {
      undoStackRef.current.shift();
    }
    redoStackRef.current = [];
    setHistoryTick((t) => t + 1);
  }, []);

  const handleUndo = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || undoStackRef.current.length === 0) return;
    redoStackRef.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    const prev = undoStackRef.current.pop();
    if (prev) ctx.putImageData(prev, 0, 0);
    setHistoryTick((t) => t + 1);
  }, []);

  const handleRedo = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || redoStackRef.current.length === 0) return;
    undoStackRef.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    const next = redoStackRef.current.pop();
    if (next) ctx.putImageData(next, 0, 0);
    setHistoryTick((t) => t + 1);
  }, []);

  const handleClear = useCallback(() => {
    pushUndoSnapshot();
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!transparentBg) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  }, [pushUndoSnapshot, transparentBg]);

  // 绘制弹窗打开时接管 Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z / Esc（避免穿透到后方正文编辑器）
  useEffect(() => {
    if (!open) return;
    // 打开画板时主动移出后方编辑器焦点
    const active = document.activeElement as HTMLElement | null;
    if (active && active.isContentEditable) {
      active.blur();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }

      if (isTextInput) return;

      if (e.ctrlKey || e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          handleUndo();
        } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
          e.preventDefault();
          e.stopPropagation();
          handleRedo();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, handleUndo, handleRedo, onClose]);

  const getCanvasPoint = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const drawShape = (
    ctx: CanvasRenderingContext2D,
    activeTool: DrawTool,
    from: { x: number; y: number },
    to: { x: number; y: number }
  ) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = strokeWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (activeTool === 'line') {
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    } else if (activeTool === 'arrow') {
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      const angle = Math.atan2(to.y - from.y, to.x - from.x);
      const headLen = Math.max(12, strokeWidth * 3.5);
      ctx.beginPath();
      ctx.moveTo(to.x, to.y);
      ctx.lineTo(to.x - headLen * Math.cos(angle - Math.PI / 6), to.y - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(to.x - headLen * Math.cos(angle + Math.PI / 6), to.y - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    } else if (activeTool === 'rect') {
      ctx.strokeRect(from.x, from.y, to.x - from.x, to.y - from.y);
    } else if (activeTool === 'ellipse') {
      const cx = (from.x + to.x) / 2;
      const cy = (from.y + to.y) / 2;
      const rx = Math.abs(to.x - from.x) / 2;
      const ry = Math.abs(to.y - from.y) / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    pushUndoSnapshot();
    const pt = getCanvasPoint(e);
    isDrawingRef.current = true;
    startPointRef.current = pt;

    if (tool === 'pen' || tool === 'eraser') {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = tool === 'eraser' ? strokeWidth * 3 : strokeWidth;
      if (tool === 'eraser') {
        if (transparentBg) {
          ctx.globalCompositeOperation = 'destination-out';
          ctx.strokeStyle = 'rgba(0,0,0,1)';
        } else {
          ctx.globalCompositeOperation = 'source-over';
          ctx.strokeStyle = '#FFFFFF';
        }
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = color;
      }
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y);
      ctx.lineTo(pt.x + 0.1, pt.y + 0.1);
      ctx.stroke();
      ctx.restore();
    } else {
      snapshotBeforeShapeRef.current = ctx.getImageData(0, 0, canvas.width, canvas.height);
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const pt = getCanvasPoint(e);
    if (tool === 'pen' || tool === 'eraser') {
      const from = startPointRef.current ?? pt;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = tool === 'eraser' ? strokeWidth * 3 : strokeWidth;
      if (tool === 'eraser') {
        if (transparentBg) {
          ctx.globalCompositeOperation = 'destination-out';
          ctx.strokeStyle = 'rgba(0,0,0,1)';
        } else {
          ctx.globalCompositeOperation = 'source-over';
          ctx.strokeStyle = '#FFFFFF';
        }
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = color;
      }
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      ctx.restore();
      startPointRef.current = pt;
    } else if (snapshotBeforeShapeRef.current && startPointRef.current) {
      ctx.putImageData(snapshotBeforeShapeRef.current, 0, 0);
      drawShape(ctx, tool, startPointRef.current, pt);
    }
  };

  const handlePointerUp = () => {
    isDrawingRef.current = false;
    startPointRef.current = null;
    snapshotBeforeShapeRef.current = null;
  };

  const handleConfirmInsert = async () => {
    const canvas = canvasRef.current;
    if (!canvas || saving) return;
    setSaving(true);
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('画布导出 PNG 失败');
      const ts = Date.now().toString(36);
      const file = new File([blob], `sketch_${ts}.png`, { type: 'image/png' });
      await onInsertPng(file, altText.trim() || '手绘草图');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  const canUndo = historyTick >= 0 && undoStackRef.current.length > 0;
  const canRedo = historyTick >= 0 && redoStackRef.current.length > 0;

  return (
    <div className="modal-backdrop open" onClick={onClose}>
      <div
        className="modal-box"
        style={{ width: 'min(940px, 94vw)', maxWidth: '94vw', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 14 }}>
            <PenTool size={16} color="var(--brand-primary)" />
            <span>绘制图（导出 PNG 并自动托管至 assets/）</span>
          </div>
          <button type="button" className="r-btn r-btn-icon" title="关闭" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        {/* 工具栏 */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '6px 8px', background: 'var(--bg-subtle-fill)', borderRadius: 6, border: '1px solid var(--border-subtle)' }}>
          <div style={{ display: 'inline-flex', gap: 3 }}>
            {(
              [
                ['pen', '画笔', <PenTool key="p" size={14} />],
                ['line', '直线', <Minus key="l" size={14} />],
                ['arrow', '箭头', <ArrowRight key="a" size={14} />],
                ['rect', '矩形', <Square key="r" size={14} />],
                ['ellipse', '椭圆', <Circle key="e" size={14} />],
                ['eraser', '橡皮', <Eraser key="er" size={14} />],
              ] as const
            ).map(([id, lbl, icon]) => (
              <button
                key={id}
                type="button"
                className={`r-btn r-btn-sm${tool === id ? ' active' : ''}`}
                title={lbl}
                onClick={() => setTool(id)}
              >
                {icon}
                <span>{lbl}</span>
              </button>
            ))}
          </div>

          <div className="ribbon-sep" style={{ height: 18 }} />

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            {COLOR_SWATCHES.map((swatch) => (
              <button
                key={swatch}
                type="button"
                title={swatch}
                onClick={() => {
                  setColor(swatch);
                  if (tool === 'eraser') setTool('pen');
                }}
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: '50%',
                  background: swatch,
                  border: color.toLowerCase() === swatch.toLowerCase() ? '2px solid var(--brand-primary)' : '1px solid var(--border-subtle)',
                  cursor: 'pointer',
                  padding: 0,
                }}
              />
            ))}
            <input
              type="color"
              value={color}
              onChange={(e) => {
                setColor(e.target.value);
                if (tool === 'eraser') setTool('pen');
              }}
              title="自定义颜色"
              style={{ width: 22, height: 22, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
            />
          </div>

          <div className="ribbon-sep" style={{ height: 18 }} />

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            {STROKE_WIDTHS.map((w) => (
              <button
                key={w}
                type="button"
                className={`r-btn r-btn-sm${strokeWidth === w ? ' active' : ''}`}
                onClick={() => setStrokeWidth(w)}
                title={`笔宽 ${w}px`}
              >
                {w}px
              </button>
            ))}
          </div>

          <div className="ribbon-sep" style={{ height: 18 }} />

          <button
            type="button"
            className={`r-btn r-btn-sm${transparentBg ? ' active' : ''}`}
            onClick={() => setTransparentBg((v) => !v)}
            title="切换画布背景（会重置当前画布）"
          >
            {transparentBg ? '透明底' : '白底'}
          </button>

          <select
            className="text-input"
            style={{ width: 108, padding: '2px 6px', fontSize: 12 }}
            value={canvasSize.label}
            onChange={(e) => {
              const found = SIZE_PRESETS.find((s) => s.label === e.target.value);
              if (found) setCanvasSize(found);
            }}
          >
            {SIZE_PRESETS.map((s) => (
              <option key={s.label} value={s.label}>
                {s.label}
              </option>
            ))}
          </select>

          <div style={{ flex: 1 }} />

          <div style={{ display: 'inline-flex', gap: 3 }}>
            <button type="button" className="r-btn r-btn-icon" title="撤销" disabled={!canUndo} onClick={handleUndo}>
              <Undo2 size={14} />
            </button>
            <button type="button" className="r-btn r-btn-icon" title="重做" disabled={!canRedo} onClick={handleRedo}>
              <Redo2 size={14} />
            </button>
            <button type="button" className="r-btn r-btn-icon" title="清空画布" onClick={handleClear}>
              <Trash2 size={14} />
            </button>
          </div>
        </div>

        {/* 画布区域 */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            overflow: 'auto',
            maxHeight: '58vh',
            padding: 12,
            borderRadius: 6,
            border: '1px solid var(--border-subtle)',
            background: transparentBg
              ? 'repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%) 50% / 16px 16px'
              : '#E5E7EB',
          }}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{
              maxWidth: '100%',
              maxHeight: '54vh',
              borderRadius: 4,
              boxShadow: '0 2px 10px rgba(0,0,0,0.12)',
              cursor: tool === 'eraser' ? 'cell' : 'crosshair',
              touchAction: 'none',
            }}
          />
        </div>

        {/* 底部提交栏 */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
            <span>图片说明</span>
            <input
              type="text"
              className="text-input"
              style={{ width: 220 }}
              value={altText}
              onChange={(e) => setAltText(e.target.value)}
              placeholder="例如：架构示意图"
            />
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="r-btn r-btn-sm" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="r-btn r-btn-sm active"
              style={{ background: 'var(--brand-primary)', color: '#fff', fontWeight: 600 }}
              disabled={saving}
              onClick={() => void handleConfirmInsert()}
            >
              {saving ? '保存插入中...' : '保存并插入图片'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
