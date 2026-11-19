import { strokeDataSchema, type StrokeData } from '@parallel/shared';
import { byZ, isShown, type Tile } from '../geometry';

export type Stroke = { id: string; data: StrokeData };
export type Drawing = ReturnType<typeof arrangeDrawing>;
export function arrangeDrawing(items: Tile[], show: boolean) {
  const index = new Map(items.map((t) => [t.id, t]));
  const tiles: Tile[] = [],
    strokes = new Map<string, Stroke[]>();
  for (const t of items.filter((t) => t.kind !== 'group' && isShown(t, index)).sort(byZ)) {
    if (t.kind !== 'stroke') {
      tiles.push(t);
      continue;
    }
    if (!t.parent_id || (!show && t.owner === 'user')) continue;
    const data = strokeDataSchema.safeParse(t.data_json);
    if (!data.success || !data.data.points.length) continue;
    const siblings = strokes.get(t.parent_id) ?? [];
    siblings.push({ id: t.id, data: data.data });
    strokes.set(t.parent_id, siblings);
  }
  return { tiles, strokes };
}
