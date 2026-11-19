import { THUMB_SIZES, type ResponseOf, type Work } from '@parallel/shared';
export type View = NonNullable<Work['viewport_json']>;
export type Scene = ResponseOf<'getWork'>;
export type Tile = Scene['items'][number];
export type Point = { x: number; y: number };
export const initialView: View = { x: 0, y: 0, scale: 1 };
export const world = (p: Point, v: View) => ({ x: (p.x - v.x) / v.scale, y: (p.y - v.y) / v.scale });
export function zoom(p: Point, v: View, delta: number): View {
  const scale = Math.min(4, Math.max(0.1, v.scale * Math.exp(-delta * 0.0015)));
  const w = world(p, v);
  return { scale, x: p.x - w.x * scale, y: p.y - w.y * scale };
}
export function resolution(width: number, scale: number, dpr: number, focused: boolean) {
  const pixels = width * scale * dpr;
  return THUMB_SIZES.find((n) => pixels <= n) ?? (focused ? 'original' : THUMB_SIZES[1]);
}
export function visible(t: Pick<Tile, 'x' | 'y' | 'w' | 'h' | 'rotation'>, v: View, width: number, height: number) {
  const a = (t.rotation * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    dx = t.w * c,
    dy = t.w * s,
    ex = -t.h * s,
    ey = t.h * c;
  const x = t.x * v.scale + v.x,
    y = t.y * v.scale + v.y;
  return (
    x + v.scale * Math.max(0, dx, ex, dx + ex) >= -50 &&
    x + v.scale * Math.min(0, dx, ex, dx + ex) <= width + 50 &&
    y + v.scale * Math.max(0, dy, ey, dy + ey) >= -50 &&
    y + v.scale * Math.min(0, dy, ey, dy + ey) <= height + 50
  );
}
export const titleOf = (t: Tile) =>
  String(
    t.data_json.name ??
      t.data_json.text ??
      { image: '圖片', note: '備註', stroke: '標註', group: '群組', html: '網頁' }[t.kind],
  );
export const opacityOf = (t: Tile) =>
  typeof t.data_json.opacity === 'number' ? Math.min(1, Math.max(0, t.data_json.opacity)) : 1;
export const byZ = (a: Tile, b: Tile) => (a.z < b.z ? -1 : a.z > b.z ? 1 : a.id.localeCompare(b.id));
// Choose a printable lexical key strictly inside an interval. Existing server keys use ASCII base36.
export function between(low = '', high = ''): string {
  if (!high) return low + 'U';
  if (low >= high) throw Error('圖層順序衝突');
  let i = 0;
  while (i < low.length && low[i] === high[i]) i++;
  const lo = low.charCodeAt(i) || 32,
    hi = high.charCodeAt(i);
  if (hi - lo > 1) return low.slice(0, i) + String.fromCharCode(Math.floor((lo + hi) / 2));
  if (i < low.length) return low + 'U';
  return high.slice(0, i + 1) + between('', high.slice(i + 1));
}
export function isShown(t: Tile, index: Map<string, Tile>) {
  const seen = new Set<string>();
  let node: Tile | undefined = t;
  while (node) {
    if (node.hidden || seen.has(node.id)) return false;
    seen.add(node.id);
    node = node.parent_id ? index.get(node.parent_id) : undefined;
  }
  return true;
}
