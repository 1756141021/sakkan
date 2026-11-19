import {
  titleOf,
  imageBackground,
  rest,
  workSchema,
  eventSchema,
  type CanvasEvent,
  type Endpoint,
  type Item,
  type Version,
} from '@parallel/shared';
import { owner } from '../comments/model';
import { illustration, item, studyNames, uid, version, work } from './fixtures';

import { agents, commentDispatch, commentSnapshot, seedComments } from './mockComments';
const works = [work('山海之間 · 色彩研究'), work('林地光影'), work('霧港的午後'), work('夜行速寫'), work('海岸構圖')];
const items = new Map<string, Item>(),
  versions = new Map<string, Version[]>(),
  media = new Map<string, string>(),
  covers = new Map<string, string>();

const seq = new Map<string, number>(),
  subscribers = new Map<string, Set<(e: CanvasEvent) => void>>();
const undo = new Map<string, Item[][]>(),
  redo = new Map<string, Item[][]>();
const stamp = () => new Date().toISOString();
const fixture = new URLSearchParams(location.search).get('fixture');
const penFixture = fixture === 'pen' || fixture === 'ink200';
const count = fixture === '500' ? 500 : fixture === 'six' || fixture === 'threads' ? 6 : penFixture ? 1 : 0;
works.forEach((w, i) => {
  w.updated_at = new Date(Date.now() - i * 3610000).toISOString();
});
works[0].opened_at = stamp();
works[1].unread_count = 1;
works[2].busy = true;
covers.set(works[1].id, illustration(1));
works[1].has_cover = true;
for (let i = 0; i < count; i++) {
  const t = item(works[0].id, 'a' + i.toString(36).padStart(8, '0')),
    index = i % 6,
    sha = (index + 1).toString().padStart(64, '0');
  Object.assign(t, {
    x: 155 + (i % (count === 6 ? 3 : 25)) * 291,
    y: 122 + Math.floor(i / (count === 6 ? 3 : 25)) * 257,
    w: 251,
    h: 177,
    data_json: { name: studyNames[index] },
  });
  if (penFixture) Object.assign(t, { x: 80, y: 100, w: 640, h: 450 });
  const v = version(t, sha);
  if (penFixture) v.height = 450;
  t.current_version_id = v.id;
  versions.set(t.id, [v]);
  if (i === 0 && count === 6) {
    const v2 = { ...v, id: uid(), num: 2, parent_version_id: v.id, blob_sha: '4'.padStart(64, '0') };
    versions.set(t.id, [v, v2]);
  }
  media.set(sha, illustration(index));
  items.set(t.id, t);
}
const first = items.values().next().value;
if (fixture === 'ink200' && first) {
  for (let i = 0; i < 200; i++) {
    const s = item(works[0].id, 'b' + String(i).padStart(3, '0'));
    const x = (i % 20) / 20 + 0.006,
      y = Math.floor(i / 20) / 10 + 0.015;
    Object.assign(s, {
      kind: 'stroke',
      parent_id: first.id,
      data_json: {
        tool: 'pen',
        color: '#ffd64a',
        width: 3,
        points: [x, y, x + 0.014, y + 0.02, x + 0.032, y + 0.015, x + 0.035, y + 0.05],
      },
    });
    items.set(s.id, s);
  }
}
seedComments(works[0].id, penFixture ? 'six' : fixture, first?.id, first?.current_version_id);
function records(id: string) {
  return [...items.values()].filter((t) => t.work_id === id);
}
function signal(id: string) {
  const n = (seq.get(id) ?? 0) + 1;
  seq.set(id, n);
  subscribers.get(id)?.forEach((fn) => fn({ type: 'snapshot.reset', seq: n, payload: {} }));
}
function save(id: string) {
  undo.set(id, [...(undo.get(id) ?? []), structuredClone(records(id))]);
  redo.delete(id);
}
export function listen(id: string, fn: (e: CanvasEvent) => void) {
  const s = subscribers.get(id) ?? new Set();
  subscribers.set(id, s);
  s.add(fn);
  return () => {
    s.delete(fn);
  };
}
export function asset(key: string, p: Record<string, string | number>) {
  return (key === 'getCover' ? covers.get(String(p.id)) : media.get(String(p.sha))) ?? '';
}
export async function dispatch(key: Endpoint, input: unknown): Promise<unknown> {
  if (key === 'listWorks')
    return works.filter((w) => Boolean(w.archived_at) === Boolean(rest.listWorks.request.parse(input).query?.archived));
  if (key === 'createWork') {
    const { body } = rest.createWork.request.parse(input);
    const w = work(body.title ?? '未命名');
    const previous = works.find((row) => row.id === body.copy_settings_from);
    if (previous) w.background_json = structuredClone(previous.background_json);
    works.unshift(w);
    agents
      .filter((a) => a.work_id === body.copy_settings_from)
      .forEach((a) => agents.push({ ...a, id: uid(), work_id: w.id }));
    return workSchema.parse(strip(w));
  }
  const { id, item_id } = (input as { params: { id: string; item_id?: string } }).params;
  const w = works.find((row) => row.id === id)!;
  const t = item_id ? items.get(item_id) : undefined;
  const comment = await commentDispatch(
    key,
    input,
    id,
    (e) => {
      const n = (seq.get(id) ?? 0) + 1;
      seq.set(id, n);
      const event = eventSchema.parse({ ...e, seq: n });
      subscribers.get(id)?.forEach((fn) => fn(event));
    },
    async (url) => {
      const bytes = Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0));
      return (await storeImage(bytes, 'image/png')).sha;
    },
    (sel) => {
      const tiles = sel.images.flatMap((i) => {
        const t = items.get(i.item_id);
        return t ? [summary(t)] : [];
      });
      const t = sel.kind === 'element' ? items.get(sel.item_id) : owner(sel, tiles);
      const image = sel.images.find((i) => i.item_id === t?.id);
      const v = t && versions.get(t.id)?.find((v) => v.id === image?.version_id);
      return {
        item_id: t?.id ?? null,
        item_title: t ? titleOf(t) : null,
        version_id: v?.id ?? null,
        version_num: v?.num ?? null,
      };
    },
  );
  if (comment !== undefined) return comment;
  switch (key) {
    case 'getWork':
      w.opened_at = stamp();
      return {
        work: strip(w),
        ...commentSnapshot(id),
        seq: seq.get(id) ?? 0,
        items: records(id)
          .filter((t) => !t.archived_at)
          .map(summary),
      };
    case 'patchWork': {
      const { body } = rest.patchWork.request.parse(input);
      if (body.title && w.busy) throw Error('agent 正在工作，暫時不能改名');
      Object.assign(w, body);
      if (body.title || body.background_json) updatedWork(w);
      return strip(w);
    }
    case 'archiveWork':
    case 'restoreWork':
      w.archived_at = key === 'archiveWork' ? stamp() : null;
      return strip(w);
    case 'revealWork':
      return { ok: true };
    case 'putBackground': {
      const { body } = rest.putBackground.request.parse(input);
      const { sha } = await storeImage(body);
      w.background_json = imageBackground(sha);
      updatedWork(w);
      return strip(w);
    }
    case 'putCover': {
      const old = covers.get(id);
      if (old?.startsWith('blob:')) URL.revokeObjectURL(old);
      covers.set(
        id,
        URL.createObjectURL(new Blob([new Uint8Array(rest.putCover.request.parse(input).body)], { type: 'image/png' })),
      );
      w.has_cover = true;
      return { ok: true };
    }
    case 'listVersions':
      return versions.get(item_id!) ?? [];
    case 'undo':
    case 'redo': {
      const [src, dst] = key === 'undo' ? [undo, redo] : [redo, undo];
      const snap = src.get(id)?.pop();
      if (snap) {
        dst.set(id, [...(dst.get(id) ?? []), structuredClone(records(id))]);
        records(id).forEach((t) => items.delete(t.id));
        snap.forEach((t) => items.set(t.id, t));
        signal(id);
      }
      return { applied: !!snap, seq: seq.get(id) ?? 0 };
    }
  }
  const result = await mutate(key, input, id, t);
  w.updated_at = stamp();
  signal(id);
  return result;
}
async function mutate(key: Endpoint, input: unknown, id: string, t: Item | undefined) {
  let result: unknown;
  switch (key) {
    case 'patchItem': {
      const { body } = rest.patchItem.request.parse(input);
      if (t!.rev !== body.rev) throw Error('資料已變更，請重新操作');
      save(id);
      Object.assign(t!, body, { rev: t!.rev + 1, updated_at: stamp() });
      result = t;
      break;
    }
    case 'archiveItem':
    case 'restoreItem': {
      const rows = records(id),
        previous = t!.archived_at;
      const next =
        key === 'archiveItem'
          ? new Date(
              Math.max(Date.now(), ...rows.map((r) => (r.archived_at ? Date.parse(r.archived_at) + 1 : 0))),
            ).toISOString()
          : null;
      const tree = [t!];
      for (const parent of tree)
        tree.push(...rows.filter((r) => r.parent_id === parent.id && r.archived_at === previous));
      if (tree.some((r) => r.locked)) throw Error('物件已鎖定，請先解鎖');
      save(id);
      for (const row of tree) {
        row.archived_at = next;
        row.rev++;
      }
      result = t;
      break;
    }
    case 'createItem': {
      const n = Object.assign(
        item(id, 'a' + items.size.toString(36).padStart(8, '0')),
        rest.createItem.request.parse(input).body,
      );
      save(id);
      items.set(n.id, n);
      result = n;
      break;
    }
    case 'createVersion': {
      const b = rest.createVersion.request.parse(input).body;
      save(id);
      const vs = versions.get(t!.id) ?? [];
      const v = { ...version(t!, b.blob_sha), ...b, num: vs.length + 1 };
      versions.set(t!.id, [...vs, v]);
      t!.current_version_id = v.id;
      t!.rev++;
      result = v;
      break;
    }
    case 'upload': {
      const { body } = rest.upload.request.parse(input);
      if (body.kind === 'url') throw Error('測試資料只接受圖片檔');
      const { sha, width, height } = await storeImage(body.bytes, body.mime);
      const n = item(id, 'a' + items.size.toString(36).padStart(8, '0'));
      const v = version(n, sha, body.mime);
      v.width = width;
      v.height = height;
      n.w = Math.min(320, v.width);
      n.h = (n.w * v.height) / v.width;
      n.current_version_id = v.id;
      n.data_json.name = body.kind === 'file' ? body.name : '貼上圖片';
      save(id);
      items.set(n.id, n);
      versions.set(n.id, [v]);
      result = { item: n, version: v };
      break;
    }
    default:
      throw Error(`Mock endpoint unavailable: ${key}`);
  }
  return result;
}
async function storeImage(body: Uint8Array, type = '') {
  const bytes = new Uint8Array(body);
  const blob = new Blob([bytes], { type });
  const bitmap = await createImageBitmap(blob);
  const { width, height } = bitmap;
  bitmap.close();
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const sha = Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('');
  if (!media.has(sha)) media.set(sha, URL.createObjectURL(blob));
  return { sha, width, height };
}
function updatedWork(w: (typeof works)[number]) {
  w.updated_at = stamp();
  w.rev++;
  const n = (seq.get(w.id) ?? 0) + 1;
  seq.set(w.id, n);
  subscribers.get(w.id)?.forEach((fn) => fn({ type: 'work.updated', seq: n, payload: strip(w) }));
}
function strip({ unread_count: _, busy: __, has_cover: ___, ...w }: (typeof works)[number]) {
  return w;
}
function summary({ created_at: _, updated_at: __, archived_at: ___, work_id: ____, ...t }: Item) {
  const v = versions.get(t.id)?.find((v) => v.id === t.current_version_id);
  return {
    ...t,
    current_version: v ? { blob_sha: v.blob_sha, num: v.num, mime: v.mime, width: v.width, height: v.height } : null,
  };
}
