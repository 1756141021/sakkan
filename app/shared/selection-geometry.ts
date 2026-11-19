import type { Item } from './schemas/item.js';
import type { Selection } from './schemas/discussion.js';
export const titleOf = (t: Pick<Item, 'kind' | 'data_json'>) =>
  String(
    t.data_json.name ??
      t.data_json.text ??
      { image: '圖片', note: '備註', stroke: '標註', group: '群組', html: '網頁' }[t.kind],
  );

type Rect = Selection['world_rect_json'];
type ImageRect = Pick<Item, 'x' | 'y' | 'w' | 'h' | 'rotation'>;
const corners = (w: number, h: number) => [
  [0, 0],
  [w, 0],
  [0, h],
  [w, h],
];
const clamp = (n: number) => Math.min(1, Math.max(0, n));

// Test both rectangles' axes. A canvas rotation pivots around the image's top-left corner.
export function intersection(image: ImageRect, area: Rect) {
  if (image.w <= 0 || image.h <= 0 || area.w <= 0 || area.h <= 0) return null;
  const a = (image.rotation * Math.PI) / 180;
  const c = Math.cos(a),
    s = Math.sin(a);
  const local = corners(area.w, area.h).map(([dx, dy]) => {
    const x = area.x + dx - image.x,
      y = area.y + dy - image.y;
    return [(c * x + s * y) / image.w, (c * y - s * x) / image.h];
  });
  const left = Math.min(...local.map(([x]) => x)),
    right = Math.max(...local.map(([x]) => x));
  const top = Math.min(...local.map(([, y]) => y)),
    bottom = Math.max(...local.map(([, y]) => y));
  if (left >= 1 || right <= 0 || top >= 1 || bottom <= 0) return null;
  const world = corners(image.w, image.h).map(([x, y]) => [image.x + c * x - s * y, image.y + s * x + c * y]);
  if (
    world.every(([x]) => x <= area.x) ||
    world.every(([x]) => x >= area.x + area.w) ||
    world.every(([, y]) => y <= area.y) ||
    world.every(([, y]) => y >= area.y + area.h)
  )
    return null;
  const eps = 1e-12;
  const contained = left >= -eps && right <= 1 + eps && top >= -eps && bottom <= 1 + eps;
  const x = clamp(left),
    y = clamp(top);
  return { norm: contained ? { x, y, w: clamp(right) - x, h: clamp(bottom) - y } : null };
}
