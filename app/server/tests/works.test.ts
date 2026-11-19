import { expect } from 'vitest';
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { ulid } from 'ulid';
import { rest } from '@parallel/shared';
import { environment, programRoot, resolveEnv, safeName } from '../src/works/paths.js';
import { test, host } from './fixture.js';

test('rejects program directory including a nonexistent descendant; env arg takes priority', ({ f }) => {
  for (const dir of [programRoot, join(programRoot, 'new-env')])
    expect(() => environment(dir)).toThrow('請在你的工作資料夾啟動');
  expect(resolveEnv(['--env', f.dir], { PARALLEL_ENV: programRoot })).toEqual(f.env);
});
test('security checks Host, Origin, single-use login, strict cookie and authorization', async ({ f }) => {
  expect(f.login.cookies[0]).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
  expect((await f.inject({ url: f.loginPath })).statusCode).toBe(403);
  expect((await f.app.inject({ url: rest.health.path, headers: { host } })).statusCode).toBe(401);
  expect((await f.inject({ url: rest.health.path, headers: { host: 'evil.test:8800' } })).statusCode).toBe(403);
  expect(
    (
      await f.inject({
        url: rest.createWork.path,
        method: 'POST',
        headers: { origin: 'http://localhost:5173' },
        payload: {},
      })
    ).statusCode,
  ).toBe(403);
  expect((await f.inject({ url: `/api/works/${ulid()}/events`, headers: { origin: 'null' } })).statusCode).toBe(403);
  await f.success('health');
});
test('work lifecycle, filters, viewport, collision suffix, rename guard, agent copy without sessions', async ({
  f,
}) => {
  const w = await f.success('createWork', {}, { title: '酒杯:.' }),
    p = { id: w.id },
    h = f.works.get(w.id);
  expect(w.folder).toMatch(/^\d{4}-\d{2}-\d{2}_\d{4}_酒杯_$/);
  expect((await f.success('createWork', {}, { title: w.title })).folder).toBe(w.folder + '_2');
  const agent = ulid(),
    session = ulid();
  h.db.prepare('INSERT INTO agents VALUES(?,?,?,?,?,?,?)').run(agent, 'pi', 'A', null, 'edit', null, w.created_at);
  h.db
    .prepare('INSERT INTO sessions VALUES(?,?,?,?,?,?,?,?)')
    .run(session, agent, null, 'S', 'managed', null, w.created_at, w.created_at);
  expect((await f.success('listWorks')).find((x) => x.id === w.id)?.busy).toBe(true);
  expect((await f.call('patchWork', p, { title: 'x' })).statusCode).toBe(409);
  const copy = await f.success('createWork', {}, { copy_settings_from: w.id });
  const s = await f.success('getWork', { id: copy.id });
  expect(s.sessions).toEqual([]);
  expect(s.agents[0]).toMatchObject({ kind: 'pi', name: 'A', permission: 'edit', work_id: copy.id });
  expect(s.agents[0].id).not.toBe(agent);
  await f.success('patchWork', p, { viewport_json: { x: 22, y: 11, scale: 2 } });
  expect((await f.success('getWork', p)).seq).toBe(0);
  h.db.exec("UPDATE sessions SET writer_mode='idle'");
  const moved = await f.success('patchWork', p, { title: '新作品' });
  expect(existsSync(join(f.env.root, w.folder))).toBe(false);
  expect(existsSync(join(f.env.root, moved.folder, 'work.db'))).toBe(true);
  await f.success('archiveWork', p);
  expect((await f.success('listWorks', {}, undefined, '?archived=1')).map((x) => x.id)).toEqual([w.id]);
  await f.success('restoreWork', p);
  expect((await f.success('listWorks')).length).toBe(3);
  await f.success('revealWork', p);
  expect(f.revealed).toEqual([h.dir]);
});
test('keeps portable filename stems for device names with an extension', () => {
  expect(safeName('con.sketch')).toBe('_con.sketch');
  expect(safeName('contrast')).toBe('contrast');
});
test('creates long Unicode work names within filesystem component limits', async ({ f }) => {
  const title = '🌷新作品'.repeat(50);
  const w = await f.success('createWork', {}, { title });
  expect(w.title).toBe(title);
  expect(Buffer.byteLength(w.folder)).toBeLessThanOrEqual(255);
  expect(Buffer.from(w.folder).toString('utf8')).toBe(w.folder);
  expect(existsSync(join(f.env.root, w.folder, 'work.db'))).toBe(true);
});
test('copied folder receives a distinct stable id, requests stay scoped to it', async ({ f }) => {
  const w = await f.success('createWork', {}, {}),
    h = f.works.get(w.id);
  const i = await f.success('createItem', { id: w.id }, { kind: 'note' });
  h.close();
  const backup = join(f.env.root, 'backup');
  mkdirSync(backup);
  mkdirSync(join(backup, 'images'));
  copyFileSync(join(h.dir, 'work.db'), join(backup, 'work.db'));
  const list = await f.success('listWorks');
  const copy = list.find((x) => x.folder === 'backup')!;
  expect(copy.id).not.toBe(w.id);
  expect((await f.success('listWorks')).map((x) => x.id)).toEqual(list.map((x) => x.id));
  await f.success('patchItem', { id: copy.id, item_id: i.id }, { x: 55, rev: i.rev });
  expect((await f.success('getWork', { id: w.id })).items[0].x).toBe(0);
});
test('idle expiry and orderly server shutdown checkpoint all open WAL databases', async ({ f }) => {
  const a = await f.success('createWork', {}, {}),
    b = await f.success('createWork', {}, {});
  for (const w of [a, b]) await f.success('createItem', { id: w.id }, { kind: 'note' });
  const first = f.works.get(a.id),
    second = f.works.get(b.id);
  const files = (dir: string) =>
    readdirSync(dir)
      .filter((n) => n.startsWith('work.db'))
      .sort();
  expect(files(first.dir)).toContain('work.db-wal');
  first.touched -= 300_001;
  first.expire();
  expect(files(first.dir)).toEqual(['work.db']);
  expect(files(second.dir)).toContain('work.db-wal');
  await f.app.close();
  for (const h of [first, second]) {
    expect(files(h.dir)).toEqual(['work.db']);
    const copy = join(f.dir, `${h.id}.db`);
    copyFileSync(join(h.dir, 'work.db'), copy);
    const verify = new DatabaseSync(copy, { readOnly: true });
    try {
      expect(verify.prepare('SELECT COUNT(*) n FROM items').get()?.n).toBe(1);
    } finally {
      verify.close();
    }
  }
});
test('each endpoint rejects a malformed or missing resource', async ({ f }) => {
  const bad = { id: 'not-ulid', item_id: 'x', size: '2', sha: 'x' };
  for (const name of [
    'getWork',
    'patchWork',
    'archiveWork',
    'restoreWork',
    'revealWork',
    'getCover',
    'putCover',
    'putBackground',
    'createItem',
    'patchItem',
    'archiveItem',
    'restoreItem',
    'undo',
    'redo',
    'upload',
    'createVersion',
    'listVersions',
    'getThumb',
    'getBlob',
    'events',
  ] as const) {
    expect((await f.call(name, bad)).statusCode, name).toBe(400);
  }
  expect((await f.call('listWorks', {}, undefined, '?archived=0')).statusCode).toBe(400);
  expect((await f.call('createWork', {}, { copy_settings_from: ulid() })).statusCode).toBe(404);
});
