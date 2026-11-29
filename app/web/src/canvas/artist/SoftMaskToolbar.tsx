import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Check, Eraser, Paintbrush, RotateCcw } from 'lucide-react';
import { patch, run, toast, useSpace } from '../../api/workspace';
import { world, type Tile } from '../geometry';
import { localPoint, naturalSize } from '../pen/geometry';
import { artworkPoint } from './useCanvasInspect';
import { finishTool } from './useArtistTools';
import { clearMaskDraft, maskLimits, maskOf, useMaskDraft, type SoftMaskStroke } from './softMask';

export function SoftMaskToolbar({ t, work }: { t: Tile; work: string }) {
  const [mode, setMode] = useState<SoftMaskStroke['mode']>('erase'),
    [size, setSize] = useState(0.22),
    [softness, setSoftness] = useState(0.65);
  const ring = useRef<HTMLDivElement>(null),
    active = useRef<{ pointer: number; stroke: SoftMaskStroke } | null>(null),
    saving = useRef(false);
  const view = useSpace((s) => s.view),
    natural = naturalSize(t),
    min = Math.min(natural.width, natural.height),
    diameter = Math.min(t.w, t.h) * size * view.scale;
  const cancel = () => {
    active.current = null;
    clearMaskDraft();
  };
  useEffect(() => {
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('blur', cancel);
      cancel();
    };
  }, []);
  function point(e: PointerEvent) {
    const p = localPoint(world(artworkPoint(e), view), t);
    return { x: p.x / t.w, y: p.y / t.h };
  }
  function track(e: PointerEvent) {
    const el = ring.current;
    if (el) {
      el.hidden = false;
      el.style.left = `${e.clientX}px`;
      el.style.top = `${e.clientY}px`;
    }
    const d = active.current;
    if (!d || d.pointer !== e.pointerId) return;
    const p = point(e),
      x = Math.max(0, Math.min(1, p.x)),
      y = Math.max(0, Math.min(1, p.y)),
      pts = d.stroke.points;
    if ((pts.at(-2) === x && pts.at(-1) === y) || pts.length >= 2 * maskLimits.points) return;
    pts.push(x, y);
    useMaskDraft.setState({ id: t.id, stroke: d.stroke }, true);
  }
  function commit(stroke?: SoftMaskStroke) {
    if (saving.current) return;
    const live = useSpace.getState().scene?.items.find((i) => i.id === t.id);
    if (!live || live.locked) {
      cancel();
      return;
    }
    const strokes = stroke ? [...maskOf(live).strokes, stroke] : [];
    if (
      strokes.length > maskLimits.strokes ||
      strokes.reduce((n, s) => n + s.points.length / 2, 0) > maskLimits.points
    ) {
      cancel();
      toast('遮罩筆畫已達上限');
      return;
    }
    saving.current = true;
    run(async () => {
      try {
        await patch(work, t.id, { rev: live.rev, data_json: { ...live.data_json, soft_mask: { strokes } } });
      } finally {
        saving.current = false;
        if (useMaskDraft.getState()?.stroke === stroke) clearMaskDraft();
      }
    });
  }
  return (
    <>
      <div
        className="artist-pointer mask-paint"
        aria-label="軟邊遮罩畫布"
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary || saving.current || active.current) return;
          const p = point(e);
          if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          active.current = { pointer: e.pointerId, stroke: { mode, size, softness, points: [] } };
          track(e);
        }}
        onPointerMove={track}
        onPointerUp={(e) => {
          if (active.current?.pointer !== e.pointerId) return;
          track(e);
          const s = active.current.stroke;
          active.current = null;
          commit(s);
        }}
        onLostPointerCapture={() => {
          if (active.current) cancel();
        }}
        onPointerCancel={cancel}
        onPointerLeave={() => {
          if (!active.current && ring.current) ring.current.hidden = true;
        }}
      >
        <div hidden ref={ring} className="brush-ring" style={{ width: diameter, height: diameter }} />
      </div>
      <div role="toolbar" aria-label="軟邊遮罩工具列" className="artist-float artist-mask-bar glass">
        <div className="artist-segments">
          <button aria-pressed={mode === 'erase'} onClick={() => setMode('erase')}>
            <Eraser size={14} />
            擦除
          </button>
          <button aria-pressed={mode === 'restore'} onClick={() => setMode('restore')}>
            <Paintbrush size={14} />
            還原
          </button>
        </div>
        <label>
          筆刷
          <input
            aria-label="筆刷"
            type="range"
            min="1"
            max="80"
            value={Math.round(size * 100)}
            onChange={(e) => setSize(+e.target.value / 100)}
          />
          <output>{Math.max(1, Math.round(size * min))} px</output>
        </label>
        <label>
          柔邊
          <input
            aria-label="柔邊"
            type="range"
            min="0"
            max="100"
            value={Math.round(softness * 100)}
            onChange={(e) => setSoftness(+e.target.value / 100)}
          />
          <output>{Math.round(softness * 100)}%</output>
        </label>
        <button disabled={!maskOf(t).strokes.length} onClick={() => commit()}>
          <RotateCcw size={14} />
          重設遮罩
        </button>
        <button className="artist-primary" onClick={finishTool}>
          <Check size={14} />
          完成
        </button>
      </div>
    </>
  );
}
