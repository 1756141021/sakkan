import { rest, type Actor, type Item, type RequestOf, type FileRecord } from '@parallel/shared';
import type { WorkHandle } from '../works/catalog.js';
import { fail } from '../works/paths.js';
import { apply, editCanvas, type Changes, type Step } from './history.js';
import { change, create, liveItem, writeVersion, type VersionInput } from './item-writes.js';
import { contentTarget, emptyRight } from './copies.js';
import { getItem } from './records.js';
import { requireAvailable } from './protection.js';

export function createItem(h: WorkHandle, actor: Actor, fields: RequestOf<'createItem'>['body']) {
  return editCanvas(h, actor, 'place', (s) => {
    const item = create(s, fields);
    s.notify({ type: 'item.created', payload: item });
    s.description = { kind: 'place', item };
    return item;
  });
}
export function updateFields(s: Step, item: Item, changes: Changes) {
  const result = change(s, item, changes);
  if (item.kind === 'group' && (changes.x !== undefined || changes.y !== undefined)) {
    const dx = result.x - item.x,
      dy = result.y - item.y;
    for (const { id } of s.h.db
      .prepare(
        `WITH RECURSIVE tree(id) AS (SELECT id FROM items WHERE parent_id=? AND archived_at IS NULL AND kind<>'stroke' UNION SELECT i.id FROM items i JOIN tree t ON i.parent_id=t.id WHERE i.archived_at IS NULL AND i.kind<>'stroke') SELECT id FROM tree`,
      )
      .all(item.id)) {
      const member = liveItem(s.h, String(id));
      change(s, member, { x: member.x + dx, y: member.y + dy });
    }
  }
  return result;
}
type ItemPatch = Omit<RequestOf<'patchItem'>['body'], 'rev'> & { rev?: number; title?: string };
export function patchItem(h: WorkHandle, actor: Actor, id: string, { rev, title, ...fields }: ItemPatch) {
  return editCanvas(h, actor, 'edit', (s) => {
    const item = liveItem(h, id);
    if (rev !== undefined && item.rev !== rev)
      throw Object.assign(new Error('物件已更新'), {
        statusCode: 409,
        publicBody: rest.patchItem.errors[409].parse({ latest: item }),
      });
    const changes =
      title === undefined ? fields : { ...fields, data_json: { ...item.data_json, ...fields.data_json, name: title } };
    const checked = rest.patchItem.request.safeParse({
      params: { id: h.id, item_id: id },
      body: { ...changes, rev: item.rev },
    });
    if (!checked.success) fail(400, '物件欄位無效');
    const result = updateFields(s, item, changes);
    s.description = { kind: 'change', item: result, changes };
    return result;
  });
}
export function archiveItem(h: WorkHandle, actor: Actor, id: string, archive = true) {
  return editCanvas(h, actor, 'archive', (s) => {
    const item = getItem(h.db, h.id, id);
    if (archive === !!item.archived_at) fail(409, '物件已處於指定狀態');
    if (!archive && item.parent_id && getItem(h.db, h.id, item.parent_id).archived_at) fail(409, '請先還原上層物件');
    const last = h.db.prepare('SELECT MAX(archived_at) stamp FROM items').get()?.stamp;
    const stamp = archive
      ? new Date(Math.max(Date.now(), last ? Date.parse(String(last)) + 1 : 0)).toISOString()
      : null;
    const rows = h.db
      .prepare(
        `WITH RECURSIVE tree(id) AS (SELECT ? UNION ALL SELECT i.id FROM items i JOIN tree ON i.parent_id=tree.id WHERE i.archived_at IS ?) SELECT id FROM tree`,
      )
      .all(id, item.archived_at);
    for (const row of rows) {
      const member = getItem(h.db, h.id, String(row.id));
      requireAvailable(h, actor, member);
      s.record(member.id, { archived_at: stamp }, { archived_at: member.archived_at });
      apply(h, member, { archived_at: stamp }, s.notify);
    }
    s.description = { kind: archive ? 'archive' : 'restore', item };
    return getItem(h.db, h.id, id);
  });
}
export function addVersion(h: WorkHandle, actor: Actor, id: string, fields: VersionInput) {
  return editCanvas(h, actor, 'version', (s) => {
    if (!rest.createVersion.request.safeParse({ params: { id: h.id, item_id: id }, body: fields }).success)
      fail(400, '版本欄位無效');
    const original = liveItem(h, id);
    if (original.kind !== 'image') fail(400, '只有圖片能加入版本');
    if (
      fields.parent_version_id &&
      !h.db.prepare('SELECT 1 FROM versions WHERE id=? AND item_id=?').get(fields.parent_version_id, id)
    )
      fail(400, '版本不屬於這個物件');
    const target = contentTarget(s, original);
    const source = fields.parent_version_id ?? original.current_version_id;
    const parent = target.copied_from ? target.item.current_version_id : source;
    const version = writeVersion(s, target.item, { ...fields, parent_version_id: parent }, false, source ?? undefined);
    const item = getItem(h.db, h.id, target.item.id);
    s.description = { kind: 'version', item, version: version.num };
    return { ...target, item, version };
  });
}
export function placeItem(
  h: WorkHandle,
  actor: Actor,
  file: FileRecord,
  options: { title?: string; x?: number; y?: number; w?: number; sourceUrl?: string } = {},
) {
  return editCanvas(h, actor, 'place', (s) => {
    const w = options.w ?? file.width,
      height = (file.height * w) / file.width,
      y = options.y ?? 0;
    const x = options.x ?? emptyRight(h, { x: 0, y, w, h: height, rotation: 0 });
    const item = create(s, { kind: 'image', x, y, w, h: height, data_json: { name: options.title ?? '圖片' } });
    const version = writeVersion(
      s,
      item,
      {
        parent_version_id: null,
        blob_sha: file.sha,
        mime: file.mime,
        width: file.width,
        height: file.height,
        source_tool: null,
        gen_meta_json: options.sourceUrl ? { source_url: options.sourceUrl } : null,
      },
      true,
    );
    s.description = { kind: 'place', item };
    return { item: { ...item, current_version_id: version.id }, version };
  });
}
