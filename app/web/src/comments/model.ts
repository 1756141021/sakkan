import type { Agent, Selection, Session, ThreadSummary } from '@parallel/shared';
import { titleOf, type Point, type Tile, type View } from '../canvas/geometry';

export type Rect = Selection['world_rect_json'];
export type Mark = { kind: 'area' | 'element'; item_id?: string; world_rect_json: Rect };
export type Target = { agentId: string | null; sessionId: string | null };
export type Size = { width: number; height: number };
export const newSessionTitle = '新的 session';
export const agentNames = { 'claude-code': 'Claude Code', pi: 'pi' };
export const screen = (p: Point, v: View) => ({ x: v.x + p.x * v.scale, y: v.y + p.y * v.scale });
export const screenRect = (r: Rect, v: View): Rect => ({ ...screen(r, v), w: r.w * v.scale, h: r.h * v.scale });
export function box(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}
export function bounds(t: Tile): Rect {
  const a = (t.rotation * Math.PI) / 180;
  const dx = t.w * Math.cos(a),
    dy = t.w * Math.sin(a),
    ex = -t.h * Math.sin(a),
    ey = t.h * Math.cos(a);
  return box(
    { x: t.x + Math.min(0, dx, ex, dx + ex), y: t.y + Math.min(0, dy, ey, dy + ey) },
    { x: t.x + Math.max(0, dx, ex, dx + ex), y: t.y + Math.max(0, dy, ey, dy + ey) },
  );
}
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export function panelPosition(r: Rect, size: Size, height: number) {
  const width = Math.min(300, size.width - 24),
    right = r.x + r.w + 12,
    left = r.x - width - 12;
  const useRight = right + width <= size.width - 12,
    useLeft = left >= 12;
  const x = useRight ? right : useLeft ? left : r.x;
  const y = useRight || useLeft ? r.y : r.y + r.h + 12;
  return {
    left: Math.max(12, Math.min(size.width - width - 12, x)),
    top: Math.max(12, Math.min(size.height - height - 12, y)),
    width,
  };
}
export function selectionLabel(n: number, kind: Selection['kind'], tile?: Tile, version = tile?.current_version?.num) {
  if (!tile) return `#${n} 畫布的區域`;
  const chars = Array.from(titleOf(tile));
  const name = chars.length > 10 ? chars.slice(0, 10).join('') + '…' : chars.join('');
  return `#${n} ${name}${version ? ` v${version}` : ''}${kind === 'area' ? ' 的區域' : ''}`;
}
export function owner(mark: Mark, items: Tile[]) {
  if (mark.kind === 'element') return items.find((t) => t.id === mark.item_id);
  const r = mark.world_rect_json;
  const hits = items.filter((t) => t.kind === 'image' && overlaps(bounds(t), r));
  if (hits.length !== 1) return;
  const t = hits[0],
    a = (t.rotation * Math.PI) / 180;
  const inside = [r.x, r.x + r.w].every((x) =>
    [r.y, r.y + r.h].every((y) => {
      const dx = x - t.x,
        dy = y - t.y,
        u = dx * Math.cos(a) + dy * Math.sin(a),
        v = -dx * Math.sin(a) + dy * Math.cos(a);
      return u >= 0 && u <= t.w && v >= 0 && v <= t.h;
    }),
  );
  return inside ? t : undefined;
}
export function defaultTarget(
  agents: Agent[],
  sessions: Session[],
  threads: ThreadSummary[],
  recent?: string | null,
): Target {
  const latest = (rows: Session[]) =>
    [...rows].sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id))[0];
  const used = new Set(threads.map((t) => t.session_id));
  const session =
    sessions.find((s) => s.id === recent) ??
    latest(sessions.filter((s) => used.has(s.id))) ??
    latest(sessions.filter((s) => s.agent_id === agents[0]?.id));
  return { agentId: session?.agent_id ?? agents[0]?.id ?? null, sessionId: session?.id ?? null };
}
export function captureSize(r: Rect, items: Tile[]): Size {
  const longest = Math.max(r.w, r.h);
  const lengths = items
    .filter((t) => t.current_version && overlaps(bounds(t), r))
    .map((t) => {
      const v = t.current_version!;
      const sx = (v.width ?? t.w) / Math.max(t.w, 1),
        sy = (v.height ?? t.h) / Math.max(t.h, 1);
      const angle = (t.rotation * Math.PI) / 180,
        c = Math.cos(angle),
        s = Math.sin(angle);
      return Math.max(r.w * Math.hypot(c * sx, s * sy), r.h * Math.hypot(s * sx, c * sy));
    });
  const density = Math.min(2048, lengths.length ? Math.max(...lengths) : longest) / (longest || 1);
  return { width: Math.max(1, Math.round(r.w * density)), height: Math.max(1, Math.round(r.h * density)) };
}
