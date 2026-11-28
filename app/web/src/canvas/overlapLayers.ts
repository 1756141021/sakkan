import { bounds, PSD_BLEND_LABELS } from '@sakkan/shared';
import { byZ, type Tile } from './geometry';
import type { TilePosition } from './media/session';

export const blendModes = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
] as const;
export type BlendMode = (typeof blendModes)[number];
export const blendLabel = (mode: BlendMode) =>
  PSD_BLEND_LABELS[mode.replaceAll('-', ' ') as keyof typeof PSD_BLEND_LABELS];
export function blendOf(t: Tile): BlendMode {
  const mode = t.data_json.blend_mode as BlendMode;
  return t.kind === 'image' && blendModes.includes(mode) ? mode : 'normal';
}
export function compositeOp(t: Tile): GlobalCompositeOperation {
  const mode = blendOf(t);
  return mode === 'normal' ? 'source-over' : mode;
}
// This flag belongs only to the drawing projection; never copy it into data_json or a PATCH.
export type RenderTile = Tile & { inOverlapUpper?: boolean };
export const cutout = (t: RenderTile) => !!t.inOverlapUpper || blendOf(t) !== 'normal';
export type Cluster = { layers: Tile[]; box: ReturnType<typeof bounds> };
export type OverlapPreview = { solo: string | null; opacity: { id: string; value: number } | null };
export const noPreview: OverlapPreview = { solo: null, opacity: null };

/** Sweep AABBs along x, union intersecting components, then emit *paint* order. Hidden images
 * still participate. Touching at exactly an edge has zero area; one overlapping pixel is enough. */
export function overlapIndex(items: Tile[], positions?: ReadonlyMap<string, TilePosition>) {
  const images = items.filter((t) => t.kind === 'image').sort(byZ);
  const boxes = images.map((t) => bounds(positions?.get(t.id) ?? t));
  const root = images.map((_, i) => i);
  function find(i: number) {
    while (i !== root[i]) {
      root[i] = root[root[i]];
      i = root[i];
    }
    return i;
  }
  let active: number[] = [];
  for (const i of images.map((_, i) => i).sort((a, b) => boxes[a].x - boxes[b].x)) {
    const b = boxes[i];
    if (!b.w || !b.h) continue;
    active = active.filter((j) => boxes[j].x + boxes[j].w > b.x);
    for (const j of active) if (boxes[j].y < b.y + b.h && b.y < boxes[j].y + boxes[j].h) root[find(j)] = find(i);
    active.push(i);
  }
  const groups = new Map<number, Cluster>();
  const byId = new Map<string, Cluster>(),
    upper = new Set<string>();
  images.forEach((t, i) => {
    const r = find(i),
      b = boxes[i],
      group = groups.get(r);
    if (!group) {
      groups.set(r, { layers: [t], box: { ...b } });
      return;
    }
    group.layers.push(t);
    const a = group.box,
      x = Math.min(a.x, b.x),
      y = Math.min(a.y, b.y);
    group.box = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
    upper.add(t.id);
  });
  for (const group of groups.values()) if (group.layers.length > 1) for (const t of group.layers) byId.set(t.id, group);
  return { byId, upper };
}
