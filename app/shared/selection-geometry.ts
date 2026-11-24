import type { Item } from './schemas/item.js';
import type { Selection } from './schemas/discussion.js';
export const titleOf = (t: Pick<Item, 'kind' | 'data_json'>) =>
  String(
    t.data_json.name ??
      t.data_json.text ??
      { image: '圖片', video: '影片', note: '備註', stroke: '標註', group: '群組', html: '網頁' }[t.kind],
  );

type Rect = Selection['world_rect_json'];
type ImageRect = Pick<Item, 'x' | 'y' | 'w' | 'h' | 'rotation'>;
const corners = (w: number, h: number) => [
  [0, 0],
  [w, 0],
  [w, h],
  [0, h],
];
const clamp = (n: number) => Math.min(1, Math.max(0, n));

function extent(points: number[][]): Rect {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]),
    x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
function worldCorners(image: ImageRect, c: number, s: number) {
  return corners(image.w, image.h).map(([x, y]) => [image.x + c * x - s * y, image.y + s * x + c * y]);
}
export function bounds(image: ImageRect): Rect {
  const a = (image.rotation * Math.PI) / 180;
  return extent(worldCorners(image, Math.cos(a), Math.sin(a)));
}
// Intersect a convex polygon with one axis-aligned half-plane.
function clip(points: number[][], axis: number, edge: number, sign: number) {
  const result: number[][] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[(i + points.length - 1) % points.length],
      q = points[i];
    const dp = sign * (p[axis] - edge),
      dq = sign * (q[axis] - edge);
    if (dp < 0 !== dq < 0) {
      const t = dp / (dp - dq);
      result.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
    }
    if (dq >= 0) result.push(q);
  }
  return result;
}
// A canvas rotation pivots around the image's top-left corner.
export function intersection(image: ImageRect, area: Rect) {
  if (image.w <= 0 || image.h <= 0 || area.w <= 0 || area.h <= 0) return null;
  const a = (image.rotation * Math.PI) / 180;
  const c = Math.cos(a),
    s = Math.sin(a);
  const normalize = ([wx, wy]: number[]) => {
    const x = wx - image.x,
      y = wy - image.y;
    return [(c * x + s * y) / image.w, (c * y - s * x) / image.h];
  };
  const local = corners(area.w, area.h).map(([dx, dy]) => normalize([area.x + dx, area.y + dy]));
  const left = Math.min(...local.map(([x]) => x)),
    right = Math.max(...local.map(([x]) => x));
  const top = Math.min(...local.map(([, y]) => y)),
    bottom = Math.max(...local.map(([, y]) => y));
  if (left >= 1 || right <= 0 || top >= 1 || bottom <= 0) return null;
  const world = worldCorners(image, c, s);
  if (
    world.every(([x]) => x <= area.x) ||
    world.every(([x]) => x >= area.x + area.w) ||
    world.every(([, y]) => y <= area.y) ||
    world.every(([, y]) => y >= area.y + area.h)
  )
    return null;
  const eps = 1e-12;
  const contained = left >= -eps && right <= 1 + eps && top >= -eps && bottom <= 1 + eps;
  const outer = extent(world),
    whole = world.every(
      ([x, y]) => x >= area.x - eps && y >= area.y - eps && x <= area.x + area.w + eps && y <= area.y + area.h + eps,
    );
  if (whole)
    return {
      outer,
      world: outer,
      whole,
      clipped: { x: 0, y: 0, w: 1, h: 1 },
      norm: contained ? { x: 0, y: 0, w: 1, h: 1 } : null,
    };
  if (contained) {
    const norm = extent(local.map((p) => p.map(clamp)));
    return { outer, world: area, whole, norm, clipped: norm };
  }
  let polygon = world;
  for (const [axis, edge, sign] of [
    [0, area.x, 1],
    [0, area.x + area.w, -1],
    [1, area.y, 1],
    [1, area.y + area.h, -1],
  ])
    polygon = clip(polygon, axis, edge, sign);
  if (polygon.length < 3) return null;
  const clipped = extent(polygon.map((p) => normalize(p).map(clamp))),
    region = extent(polygon);
  if (region.w <= 0 || region.h <= 0 || clipped.w <= 0 || clipped.h <= 0) return null;
  return { outer, world: region, whole, norm: null, clipped };
}
