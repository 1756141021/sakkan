import { ulid } from 'ulid';
import {
  itemSchema,
  rest,
  versionSchema,
  type Item,
  type RequestOf,
  type Version,
  type FileRecord,
} from '@parallel/shared';
import { getItem, insert, now, update } from './records.js';
import { mutation, latest, type Notify } from './events.js';
import type { WorkHandle } from '../works/catalog.js';
import { fail } from '../works/paths.js';
import { fileRecord } from '../blobs/store.js';

type Changes = Partial<
  Pick<
    Item,
    | 'x'
    | 'y'
    | 'w'
    | 'h'
    | 'rotation'
    | 'z'
    | 'parent_id'
    | 'hidden'
    | 'locked'
    | 'archived_at'
    | 'current_version_id'
    | 'data_json'
  >
>;
type Operation = { id: string; changes: Changes };
function history(h: WorkHandle, id: string, forward: Changes, inverse: Changes) {
  h.db.prepare('DELETE FROM history WHERE applied=0').run();
  insert(h.db, 'history', {
    id: ulid(),
    actor: 'user',
    forward_json: { id, changes: forward },
    inverse_json: { id, changes: inverse },
    created_at: now(),
  });
}
function validateLinks(h: WorkHandle, id: string, changes: Changes) {
  if (
    changes.current_version_id &&
    !h.db.prepare('SELECT 1 FROM versions WHERE id=? AND item_id=?').get(changes.current_version_id, id)
  )
    fail(400, '版本不屬於這個物件');
  if (changes.parent_id) {
    const parents = h.db
      .prepare(
        `WITH RECURSIVE p(id,parent_id) AS (SELECT id,parent_id FROM items WHERE id=? AND kind='group' AND archived_at IS NULL
      UNION SELECT i.id,i.parent_id FROM items i JOIN p ON i.id=p.parent_id) SELECT id FROM p`,
      )
      .all(changes.parent_id);
    if (!parents.length || parents.some((p) => p.id === id)) fail(400, '群組無效');
  }
}
function apply(h: WorkHandle, item: Item, changes: Changes, notify: Notify) {
  update(h.db, 'items', item.id, { ...changes, updated_at: now(), rev: item.rev + 1 });
  const result = getItem(h.db, h.id, item.id);
  notify({
    type: changes.archived_at === undefined ? 'item.updated' : changes.archived_at ? 'item.archived' : 'item.restored',
    payload: result,
  });
  return result;
}
function change(h: WorkHandle, item: Item, changes: Changes, notify: Notify) {
  validateLinks(h, item.id, changes);
  const result = apply(h, item, changes, notify);
  history(h, item.id, changes, Object.fromEntries(Object.keys(changes).map((k) => [k, item[k as keyof Changes]])));
  return result;
}
function newItem(h: WorkHandle, fields: RequestOf<'createItem'>['body']) {
  const time = now();
  const top = String(h.db.prepare('SELECT MAX(z) z FROM items WHERE archived_at IS NULL').get()?.z ?? '');
  const counter = /^a[0-9a-z]{10}$/.test(top) ? parseInt(top.slice(1), 36) + 1 : 0;
  const index = `a${counter.toString(36).padStart(10, '0')}`;
  const item = itemSchema.parse({
    id: ulid(),
    work_id: h.id,
    parent_id: null,
    x: 0,
    y: 0,
    w: 200,
    h: 150,
    rotation: 0,
    z: index > top ? index : top + 'V',
    hidden: false,
    locked: false,
    owner: 'user',
    current_version_id: null,
    data_json: {},
    rev: 1,
    created_at: time,
    updated_at: time,
    archived_at: null,
    ...fields,
  });
  validateLinks(h, item.id, item);
  insert(h.db, 'items', item);
  return item;
}
function created(h: WorkHandle, item: Item, notify: Notify) {
  notify({ type: 'item.created', payload: item });
  history(h, item.id, { archived_at: null }, { archived_at: now() });
  return item;
}
export function createItem(h: WorkHandle, fields: RequestOf<'createItem'>['body']) {
  return mutation(h, (notify) => created(h, newItem(h, fields), notify));
}
export function patchItem(h: WorkHandle, id: string, { rev, ...changes }: RequestOf<'patchItem'>['body']) {
  return mutation(h, (notify) => {
    const item = getItem(h.db, h.id, id);
    if (item.locked && !(changes.locked === false && Object.keys(changes).length === 1))
      fail(423, '物件已鎖定，請先解鎖');
    if (item.rev !== rev)
      throw Object.assign(new Error('物件已更新'), {
        statusCode: 409,
        publicBody: rest.patchItem.errors[409].parse({ latest: item }),
      });
    if (item.archived_at) fail(409, '請先還原物件');
    return change(h, item, changes, notify);
  });
}
export function archiveItem(h: WorkHandle, id: string, archive: boolean) {
  return mutation(h, (notify) => {
    const item = getItem(h.db, h.id, id);
    if (item.locked) fail(423, '物件已鎖定，請先解鎖');
    if (archive === !!item.archived_at) fail(409, '物件已處於指定狀態');
    return change(h, item, { archived_at: archive ? now() : null }, notify);
  });
}
function newVersion(h: WorkHandle, item: Item, fields: RequestOf<'createVersion'>['body']) {
  const { mime, width, height } = fileRecord(h, fields.blob_sha);
  if (fields.parent_version_id) validateLinks(h, item.id, { current_version_id: fields.parent_version_id });
  const num = Number(h.db.prepare('SELECT MAX(num) n FROM versions WHERE item_id=?').get(item.id)?.n ?? 0) + 1;
  const version: Version = versionSchema.parse({
    ...fields,
    mime,
    width,
    height,
    id: ulid(),
    item_id: item.id,
    num,
    created_by: 'user',
    created_at: now(),
  });
  insert(h.db, 'versions', version);
  return version;
}
export function addVersion(h: WorkHandle, id: string, fields: RequestOf<'createVersion'>['body']) {
  return mutation(h, (notify) => {
    const item = getItem(h.db, h.id, id);
    if (item.locked) fail(423, '物件已鎖定，請先解鎖');
    if (item.archived_at) fail(409, '請先還原物件');
    const version = newVersion(h, item, fields);
    notify({ type: 'version.created', payload: version });
    change(h, item, { current_version_id: version.id }, notify);
    return version;
  });
}
export function uploaded(h: WorkHandle, file: FileRecord, name: string) {
  return mutation(h, (notify) => {
    const item = newItem(h, { kind: 'image', w: file.width, h: file.height, data_json: { name } });
    const version = newVersion(h, item, {
      parent_version_id: null,
      blob_sha: file.sha,
      mime: file.mime,
      width: file.width,
      height: file.height,
      source_tool: null,
      gen_meta_json: null,
    });
    item.current_version_id = version.id;
    update(h.db, 'items', item.id, { current_version_id: version.id });
    created(h, item, notify);
    notify({ type: 'version.created', payload: version });
    return { item, version };
  });
}
export function undoRedo(h: WorkHandle, undo: boolean) {
  return mutation(h, (notify) => {
    const row = h.db
      .prepare(`SELECT * FROM history WHERE applied=? ORDER BY rowid ${undo ? 'DESC' : 'ASC'} LIMIT 1`)
      .get(Number(undo));
    if (!row) return { applied: false, seq: latest(h) };
    const op: Operation = JSON.parse(String(row[undo ? 'inverse_json' : 'forward_json']));
    // Stored operations can only restore mutable item fields, never SQL identifiers from disk.
    const fields = itemSchema
      .pick({
        x: true,
        y: true,
        w: true,
        h: true,
        rotation: true,
        z: true,
        parent_id: true,
        hidden: true,
        locked: true,
        archived_at: true,
        current_version_id: true,
        data_json: true,
      })
      .partial()
      .parse(op.changes);
    apply(h, getItem(h.db, h.id, op.id), fields, notify);
    h.db.prepare('UPDATE history SET applied=? WHERE id=?').run(Number(!undo), row.id);
    return { applied: true, seq: latest(h) };
  });
}
