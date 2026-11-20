import { AGENT_COLORS, strokeDataSchema, type Actor, type Item, type StrokeData } from '@parallel/shared';
import type { WorkHandle } from '../works/catalog.js';
import { fail } from '../works/paths.js';
import { contentTarget, emptyRight } from './copies.js';
import { create, liveItem } from './item-writes.js';
import { editCanvas, type Step } from './history.js';
import { authorize } from './permissions.js';

type MarkInput = Omit<StrokeData, 'color' | 'width'> & {
  text?: string;
  font_size?: number;
  background?: string | null;
  color?: string;
  width?: number;
};
function marks(s: Step, item: Item, inputs: MarkInput[]) {
  const agent = authorize(s.h, s.actor, 'mark') ?? fail(400, '請提供 agent');
  if (item.kind !== 'image') fail(400, '標記需要圖片');
  const target = contentTarget(s, item);
  const strokes = inputs.map((input) => {
    const data = strokeDataSchema.safeParse({ ...input, width: 2, color: AGENT_COLORS[agent.kind] });
    if (!data.success) fail(400, '標記資料無效');
    const stroke = create(s, { kind: 'stroke', parent_id: target.item.id, data_json: data.data });
    s.notify({ type: 'item.created', payload: stroke });
    return stroke;
  });
  return { ...target, strokes };
}
export function addMarks(h: WorkHandle, actor: Actor, id: string, inputs: MarkInput[]) {
  return editCanvas(h, actor, 'mark', (s) => {
    if (!inputs.length) fail(400, '需要至少一個標記');
    const result = marks(s, liveItem(h, id), inputs);
    s.description = { kind: 'mark', item: result.item };
    return result;
  });
}
export function addNote(
  h: WorkHandle,
  actor: Actor,
  input: { text: string; x?: number; y?: number; item_id?: string; marks?: MarkInput[] },
) {
  return editCanvas(h, actor, 'note', (s) => {
    if (!input.text.trim()) fail(400, '備註不能空白');
    const original = input.item_id ? liveItem(h, input.item_id) : undefined;
    const marked = input.marks?.length ? marks(s, original ?? fail(400, '標記需要圖片'), input.marks) : undefined;
    const target = marked?.item ?? original;
    const y = input.y ?? target?.y ?? 0;
    const x = input.x ?? emptyRight(h, { x: 0, y, w: 220, h: 80, rotation: 0 }, target);
    const note = create(s, {
      kind: 'note',
      x,
      y,
      w: 220,
      h: 80,
      data_json: { text: input.text, ...(target ? { target_item_id: target.id } : {}) },
    });
    s.notify({ type: 'item.created', payload: note });
    s.description = { kind: 'note', item: note };
    return {
      note,
      strokes: marked?.strokes ?? [],
      ...(marked ? { item: marked.item, copied_from: marked.copied_from, reason: marked.reason } : {}),
    };
  });
}
