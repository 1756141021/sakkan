import { ulid } from 'ulid';
import {
  itemSchema,
  rest,
  strokeDataSchema,
  versionSchema,
  type Actor,
  type Item,
  type RequestOf,
} from '@parallel/shared';
import { fail } from '../works/paths.js';
import type { WorkHandle } from '../works/catalog.js';
import { fileRecord } from '../blobs/store.js';

import { getItem, insert, now, update } from './records.js';
import { apply, type Changes, type Step } from './history.js';
import { authorize } from './permissions.js';
import { requireAvailable } from './protection.js';

function requireStrokeParent(h: WorkHandle, id: string | null | undefined) {
  if (
    !id ||
    !h.db.prepare("SELECT 1 FROM items WHERE id=? AND kind IN ('image','video','html') AND archived_at IS NULL").get(id)
  )
    fail(400, '標註需要同作品的未封存圖片、影片或網頁');
}

function validateLinks(h: WorkHandle, id: string, changes: Changes, stroke = false) {
  if (
    changes.current_version_id &&
    !h.db.prepare('SELECT 1 FROM versions WHERE id=? AND item_id=?').get(changes.current_version_id, id)
  )
    fail(400, '版本不屬於這個物件');
  if (stroke) {
    requireStrokeParent(h, changes.parent_id);
    if (!strokeDataSchema.safeParse(changes.data_json).success) fail(400, '標註資料無效');
  } else if (changes.parent_id) {
    const parents = h.db
      .prepare(
        `WITH RECURSIVE p(id,parent_id) AS (SELECT id,parent_id FROM items WHERE id=? AND kind='group' AND archived_at IS NULL UNION SELECT i.id,i.parent_id FROM items i JOIN p ON i.id=p.parent_id) SELECT id FROM p`,
      )
      .all(changes.parent_id);
    if (!parents.length || parents.some((p) => p.id === id)) fail(400, '群組無效');
  }
}
export function liveItem(h: WorkHandle, id: string) {
  const item = getItem(h.db, h.id, id);
  if (item.archived_at) fail(409, '請先還原物件');
  return item;
}
export function newMark(actor: Actor) {
  return actor === 'user' ? {} : { new_by: actor, new_at: now() };
}
export function change(s: Step, item: Item, changes: Changes) {
  const { actor, h } = s;
  if (changes.locked !== undefined) authorize(h, actor, 'lock');
  const unlock = changes.locked === false && Object.keys(changes).length === 1;
  const moved = ['x', 'y', 'w', 'h', 'rotation', 'parent_id'].some((key) => key in changes);
  if (!unlock) requireAvailable(h, actor, item, moved);
  validateLinks(h, item.id, item.kind === 'stroke' ? { ...item, ...changes } : changes, item.kind === 'stroke');
  if (changes.parent_id && actor !== 'user') requireAvailable(h, actor, liveItem(h, changes.parent_id));
  const inverse = Object.fromEntries(Object.keys(changes).map((key) => [key, item[key as keyof Changes]]));
  s.record(item.id, changes, inverse);
  if ('parent_id' in changes) {
    if (item.parent_id) s.ids.add(item.parent_id);
    if (changes.parent_id) s.ids.add(changes.parent_id);
  }
  const mark = ['x', 'y', 'w', 'h'].some((k) => k in changes);
  return apply(h, item, { ...changes, ...(mark ? newMark(actor) : {}) }, s.notify);
}
export function create(s: Step, fields: RequestOf<'createItem'>['body']) {
  const { h, actor } = s;
  const input = rest.createItem.request.safeParse({ params: { id: h.id }, body: fields });
  if (!input.success) fail(400, '物件欄位無效');
  if (fields.locked !== undefined && actor !== 'user') authorize(h, actor, 'lock');
  const time = now();
  const top = String(h.db.prepare('SELECT MAX(z) z FROM items WHERE archived_at IS NULL').get()?.z ?? '');
  const counter = /^a[0-9a-z]{10}$/.test(top) ? parseInt(top.slice(1), 36) + 1 : 0;
  const index = `a${counter.toString(36).padStart(10, '0')}`;
  const item = itemSchema.parse({
    parent_id: null,
    x: 0,
    y: 0,
    w: 200,
    h: 150,
    rotation: 0,
    z: index > top ? index : top + 'V',
    hidden: false,
    locked: false,
    data_json: {},
    ...input.data.body,
    id: ulid(),
    work_id: h.id,
    owner: actor,
    current_version_id: null,
    rev: 1,
    created_at: time,
    updated_at: time,
    archived_at: null,
    ...newMark(actor),
  });
  validateLinks(h, item.id, item, item.kind === 'stroke');
  if (item.parent_id) {
    const addingMark = item.kind === 'stroke' && (s.action === 'mark' || s.action === 'note');
    if (actor !== 'user' && !addingMark) requireAvailable(h, actor, liveItem(h, item.parent_id));
    s.ids.add(item.parent_id);
  }
  insert(h.db, 'items', item);
  s.record(item.id, { archived_at: null }, { archived_at: time });
  return item;
}
export type VersionInput = RequestOf<'createVersion'>['body'];
export function writeVersion(s: Step, item: Item, fields: VersionInput, initial = false, source?: string) {
  const { h, actor } = s;
  const { mime, width, height } = fileRecord(h, fields.blob_sha);
  const previous = h.db
    .prepare('SELECT media_json FROM versions WHERE blob_sha=? ORDER BY num DESC LIMIT 1')
    .get(fields.blob_sha);
  const known = previous?.media_json ? JSON.parse(String(previous.media_json)) : null;
  const inspected =
    mime === 'text/html'
      ? fields.media_json && 'csp_domains' in fields.media_json
        ? fields.media_json
        : { csp_domains: [] }
      : previous
        ? known
        : fields.media_json;
  if (fields.parent_version_id) validateLinks(h, item.id, { current_version_id: fields.parent_version_id });
  const num = Number(h.db.prepare('SELECT MAX(num) n FROM versions WHERE item_id=?').get(item.id)?.n ?? 0) + 1;
  const version = versionSchema.parse({
    ...fields,
    mime,
    poster_sha: null,
    media_json: inspected ?? null,
    width: mime === 'text/html' ? fields.width : width,
    height: mime === 'text/html' ? fields.height : height,
    id: ulid(),
    item_id: item.id,
    num,
    created_by: actor,
    created_at: now(),
  });
  insert(h.db, 'versions', version);
  const parent = source ?? version.parent_version_id;
  if (parent)
    insert(h.db, 'lineage', { child_version_id: version.id, source_version_id: parent, relation: 'edit_from' });
  const changes = { current_version_id: version.id };
  if (initial) {
    update(h.db, 'items', item.id, changes);
    s.notify({ type: 'item.created', payload: { ...item, ...changes } });
  }
  s.notify({ type: 'version.created', payload: version });
  if (!initial) {
    s.record(item.id, changes, { current_version_id: item.current_version_id });
    apply(h, item, { ...changes, ...newMark(actor) }, s.notify);
  }
  return version;
}
