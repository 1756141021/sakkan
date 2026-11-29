import { create } from 'zustand';
import type { Tile } from '../geometry';

export type SoftMaskStroke = { mode: 'erase' | 'restore'; size: number; softness: number; points: number[] };
export type SoftMask = { strokes: SoftMaskStroke[]; disabled?: boolean };
export const maskLimits = { strokes: 500, points: 10000 };
const empty: SoftMask = { strokes: [] };
const cache = new WeakMap<object, SoftMask>();
const unit = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1;
export function maskOf(t: Tile): SoftMask {
  const raw = t.data_json.soft_mask;
  if (!raw || typeof raw !== 'object') return empty;
  const cached = cache.get(raw);
  if (cached) return cached;
  const m = raw as Partial<SoftMask>;
  let pairs = 0;
  const valid =
    Array.isArray(m.strokes) &&
    m.strokes.length <= maskLimits.strokes &&
    m.strokes.every(
      (s) =>
        s &&
        (s.mode === 'erase' || s.mode === 'restore') &&
        unit(s.size) &&
        s.size >= 0.01 &&
        s.size <= 0.8 &&
        unit(s.softness) &&
        Array.isArray(s.points) &&
        s.points.length >= 2 &&
        s.points.length % 2 === 0 &&
        (pairs += s.points.length / 2) <= maskLimits.points &&
        s.points.every(unit),
    );
  const result = valid ? (m as SoftMask) : empty;
  cache.set(raw, result);
  return result;
}
export const hasMask = (t: Tile) => {
  const m = maskOf(t);
  return !m.disabled && !!m.strokes.length;
};
export const useMaskDraft = create<{ id: string; stroke: SoftMaskStroke } | null>(() => null);
export const clearMaskDraft = () => useMaskDraft.setState(null, true);

// Match the server's dab spacing, 92% flow and linear feather. Each point is
// normalized in original-image space; rotation, viewport zoom and DPR are external.
function paint(ctx: CanvasRenderingContext2D, s: SoftMaskStroke, from: number) {
  const { width: w, height: h } = ctx.canvas,
    r = Math.max(1, (Math.min(w, h) * s.size) / 2);
  ctx.globalCompositeOperation = s.mode === 'erase' ? 'destination-out' : 'source-over';
  ctx.globalAlpha = 0.92;
  const dab = (x: number, y: number) => {
    if (s.softness > 0) {
      const g = ctx.createRadialGradient(x, y, r * (1 - s.softness), x, y, r);
      g.addColorStop(0, 'white');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    } else {
      ctx.fillStyle = 'white';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.fill();
    }
  };
  const p = s.points;
  if (!from) dab(p[0] * w, p[1] * h);
  for (let i = Math.max(2, from); i < p.length; i += 2) {
    const x = p[i - 2] * w,
      y = p[i - 1] * h,
      dx = p[i] * w - x,
      dy = p[i + 1] * h - y;
    const n = Math.ceil(Math.hypot(dx, dy) / Math.max(1, r * 0.25));
    for (let k = 1; k <= n; k++) dab(x + (dx * k) / n, y + (dy * k) / n);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}
const surface = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};
export function renderMask(w: number, h: number, mask: SoftMask) {
  const c = surface(w, h),
    ctx = c.getContext('2d')!;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, w, h);
  for (const s of mask.strokes) paint(ctx, s, 0);
  return c;
}
// Live strokes use a mutable point list but a fresh store snapshot per input event.
// Replay saved strokes once; only stamp newly appended segments while dragging.
export function maskTexture(pixels: HTMLImageElement | HTMLCanvasElement, mask: SoftMask, draft?: SoftMaskStroke) {
  const w = pixels.width,
    h = pixels.height;
  let state = textureCache.get(pixels);
  if (!state || state.base !== mask || state.stroke?.points !== draft?.points) {
    state = { base: mask, stroke: draft, count: 0, mask: renderMask(w, h, mask), result: surface(w, h) };
    textureCache.set(pixels, state);
  }
  if (draft && state.count < draft.points.length) {
    paint(state.mask.getContext('2d')!, draft, state.count);
    state.count = draft.points.length;
  }
  const ctx = state.result.getContext('2d')!;
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(pixels, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(state.mask, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  return state.result;
}
const textureCache = new WeakMap<
  HTMLImageElement | HTMLCanvasElement,
  { base: SoftMask; stroke?: SoftMaskStroke; count: number; mask: HTMLCanvasElement; result: HTMLCanvasElement }
>();
