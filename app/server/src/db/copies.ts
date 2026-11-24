import { bounds, titleOf, type Item } from '@parallel/shared';
import { fail } from '../works/paths.js';
import type { WorkHandle } from '../works/catalog.js';
import type { Step } from './history.js';
import { create, writeVersion } from './item-writes.js';
import { getItem, versions } from './records.js';
import { protectedReason } from './protection.js';

type Shape = Pick<Item, 'x' | 'y' | 'w' | 'h' | 'rotation'>;
export function emptyRight(h: WorkHandle, shape: Shape, source?: Shape) {
  const objects = h.db
    .prepare("SELECT x,y,w,h,rotation FROM items WHERE archived_at IS NULL AND kind<>'stroke'")
    .all()
    .map((row) => bounds(row as Shape));
  const box = bounds({ ...shape, x: 0, y: shape.y });
  let left = source
    ? bounds(source).x + bounds(source).w + 24
    : objects.reduce((x, b) => Math.max(x, b.x + b.w + 24), 0);
  for (const other of objects.sort((a, b) => a.x - b.x)) {
    if (other.x < left + box.w && left < other.x + other.w && other.y < box.y + box.h && box.y < other.y + other.h)
      left = other.x + other.w + 24;
  }
  return left - box.x;
}
export function copy(s: Step, original: Item, x?: number, y = original.y, parent = original.parent_id, suffix = true) {
  const { h } = s;
  const { kind, w, h: height, rotation, data_json } = original;
  const fields = kind === 'stroke' || !suffix ? data_json : { ...data_json, name: `${titleOf(original)}（副本）` };
  const item = create(s, {
    kind,
    w,
    h: height,
    rotation,
    parent_id: parent,
    data_json: fields,
    x: x ?? emptyRight(h, { ...original, y }, original),
    y,
  });
  const current =
    original.current_version_id && versions(h.db, original.id).find((v) => v.id === original.current_version_id);
  if (current) {
    writeVersion(
      s,
      item,
      {
        blob_sha: current.blob_sha,
        mime: current.mime,
        width: current.width,
        height: current.height,
        parent_version_id: null,
        media_json: current.media_json,
        source_tool: current.source_tool,
        gen_meta_json: current.gen_meta_json,
      },
      true,
      current.id,
    );
  } else s.notify({ type: 'item.created', payload: item });
  return getItem(h.db, h.id, item.id);
}
export function contentTarget(s: Step, item: Item) {
  const reason = protectedReason(s.h, s.actor, item);
  if (!reason) return { item };
  if (s.actor === 'user' || !['video', 'html', 'image'].includes(item.kind)) fail(423, reason);
  const parent = item.parent_id && getItem(s.h.db, s.h.id, item.parent_id);
  const duplicate = copy(
    s,
    item,
    undefined,
    item.y,
    parent && protectedReason(s.h, s.actor, parent) ? null : item.parent_id,
  );
  return { item: duplicate, copied_from: item.id, reason: `${reason}，已改在副本上` };
}
