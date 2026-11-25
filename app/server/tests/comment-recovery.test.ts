import { expect, vi } from 'vitest';
import { ulid } from 'ulid';
import { existsSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, host } from './fixture.js';
import { createServer } from '../src/http/app.js';
import { conversation, screenshot } from './discussion-fixture.js';
vi.mock('node:fs', async (load) => {
  const fs = await load<typeof import('node:fs')>();
  return { ...fs, renameSync: vi.fn(fs.renameSync), writeFileSync: vi.fn(fs.writeFileSync) };
});
test('a retry after a lost response returns the same committed message', async ({ f }) => {
  const { id, body } = await conversation(f);
  const request = { ...body, client_key: ulid() };
  const first = await f.success('createMessage', { id }, request);
  expect(await f.success('createMessage', { id }, request)).toEqual(first);
  expect((await f.success('getThread', { id, thread_id: first.thread.id })).messages).toHaveLength(1);
});
test('browser credential cannot authorize an agent reply', async ({ f }) => {
  const { id, body } = await conversation(f);
  const { thread } = await f.success('createMessage', { id }, body);
  const res = await f.inject({
    method: 'POST',
    url: `/api/agent/works/${id}/threads/${thread.id}/replies`,
    headers: { authorization: `Bearer ${f.cookie}` },
    payload: { text: '測試' },
  });
  expect(res.statusCode).toBe(401);
});
test('browser login survives server restart', async ({ f }) => {
  await f.app.close();
  const restarted = await createServer(f.env, { adapters: false });
  try {
    expect(
      (await restarted.app.inject({ url: '/api/health', headers: { host, cookie: `parallel=${f.cookie}` } }))
        .statusCode,
    ).toBe(200);
  } finally {
    await restarted.app.close();
  }
});
test('restores the original anchor if publishing a follow-up selection fails', async ({ f }) => {
  const { id, body } = await conversation(f);
  const item = await f.success('createItem', { id }, { kind: 'image' });
  const { thread, message } = await f.success('createMessage', { id }, { ...body, anchor_item_id: item.id });
  expect(thread.anchor_item_id).toBe(item.id);
  const selections = [
    { kind: 'area' as const, images: [], world_rect_json: { x: 0, y: 0, w: 1, h: 1 }, screenshot: await screenshot() },
  ];
  vi.mocked(renameSync).mockImplementationOnce(() => {
    throw Error('cannot rename');
  });
  const result = await f.call('createMessage', { id }, { ...body, client_key: ulid(), anchor_x: 80, selections });
  expect(result.statusCode).toBe(500);
  expect(await f.success('getThread', { id, thread_id: thread.id })).toEqual({
    thread,
    messages: [{ message, selections: [] }],
    archived_items: [],
    permissions: [],
  });
});
for (const fault of ['partial write', 'commit', 'rename'])
  test(`no orphan screenshot on ${fault} failure`, async ({ f }) => {
    const { id, body } = await conversation(f),
      h = f.works.get(id),
      db = h.db;
    const dir = join(h.dir, 'selections');
    const input = {
      ...body,
      selections: [
        { kind: 'area', images: [], world_rect_json: { x: 0, y: 0, w: 1, h: 1 }, screenshot: await screenshot() },
      ],
    };
    if (fault === 'partial write') {
      const fs = await vi.importActual<typeof import('node:fs')>('node:fs');
      vi.mocked(writeFileSync).mockImplementationOnce((path) => {
        fs.writeFileSync(path, Buffer.from([1]));
        throw Error('disk full');
      });
    } else if (fault === 'rename') {
      vi.mocked(renameSync).mockImplementationOnce(() => {
        throw Error('cannot rename');
      });
    } else {
      const exec = db.exec.bind(db);
      vi.spyOn(db, 'exec').mockImplementation((sql) => {
        if (sql === 'COMMIT') throw Error('commit failed');
        exec(sql);
      });
    }
    try {
      expect((await f.call('createMessage', { id }, input)).statusCode).toBe(500);
      expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]);
      expect(db.prepare('SELECT COUNT(*) n FROM messages').get()?.n).toBe(0);
    } finally {
      vi.restoreAllMocks();
    }
  });
