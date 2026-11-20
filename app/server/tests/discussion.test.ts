import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import { ulid } from 'ulid';
import { rest, type CanvasEvent } from '@parallel/shared';
import { test, host } from './fixture.js';
import { replay } from '../src/db/events.js';
import { conversation } from './discussion-fixture.js';

test('merges a session into one thread, keeps its anchor and first 16 Unicode characters', async ({ f }) => {
  const { id, session, agent, body } = await conversation(f);
  const events: CanvasEvent[] = [];
  f.works.get(id).listeners.add((e) => events.push(e));
  const firstText = '一起來畫一張新的插畫設計，開始🌷今天的創作';
  const first = await f.success('createMessage', { id }, { ...body, text: firstText });
  expect(first.message).toMatchObject({ role: 'user', status: 'queued', author: null });
  expect(first.selections).toEqual([]);
  expect(events.map((e) => e.type)).toEqual(['session.updated', 'thread.updated', 'message.created']);
  const title = Array.from(firstText).slice(0, 16).join('');
  expect((await f.success('getWork', { id })).sessions[0].title).toBe(title);
  const second = await f.success('createMessage', { id }, { ...body, client_key: ulid(), anchor_x: 2, anchor_y: 6 });
  expect(second.thread).toMatchObject({ id: first.thread.id, anchor_x: 40, anchor_y: -12 });
  const snap = await f.success('getWork', { id });
  expect(snap.threads).toEqual([
    {
      ...second.thread,
      last_user_message_at: second.message.created_at,
      agent_id: agent.id,
      state: 'waiting',
      last_message: { role: 'user', text: second.message.text, created_at: second.message.created_at },
    },
  ]);
  const handle = f.works.get(id);
  handle.db
    .prepare("UPDATE events SET payload_json=json_remove(payload_json,'$.last_message') WHERE type='thread.updated'")
    .run();
  expect(replay(handle, 0).filter((e) => e.type === 'snapshot.reset')).toHaveLength(2);
  expect(snap.sessions[0]).toMatchObject({ id: session.id, title });
  const params = { id, thread_id: first.thread.id };
  const changed = await f.success('patchThread', params, { anchor_x: 30, anchor_y: 80 });
  expect(changed).toMatchObject({ anchor_x: 30, anchor_y: 80 });
  f.works.get(id).close();
  expect(await f.success('getThread', params)).toEqual({
    thread: changed,
    messages: [
      { message: first.message, selections: [] },
      { message: second.message, selections: [] },
    ],
  });
});

test('rejects foreign sessions and missing threads, invalid input for each discussion endpoint', async ({ f }) => {
  const { id, agent, body } = await conversation(f);
  const foreign = await f.success('createWork', {}, {});
  expect((await f.call('createMessage', { id: foreign.id }, body)).statusCode).toBe(404);
  expect((await f.call('createMessage', { id }, { ...body, text: ' ' })).statusCode).toBe(400);
  expect((await f.call('createAgent', { id }, { kind: 'pi', name: ' ' })).statusCode).toBe(400);
  expect((await f.call('patchAgent', { id, agent_id: agent.id }, {})).statusCode).toBe(400);
  expect((await f.call('createSession', { id: foreign.id, agent_id: agent.id })).statusCode).toBe(404);
  const missing = { id, thread_id: ulid() };
  expect((await f.call('getThread', missing)).statusCode).toBe(404);
  expect((await f.call('patchThread', missing, { unread: false })).statusCode).toBe(404);
  expect((await f.success('getWork', { id: foreign.id })).threads).toEqual([]);
});

test('duplicate agent names are allowed; creation, rename, permissions and sessions publish typed events', async ({
  f,
}) => {
  const { id } = await f.success('createWork', {}, {});
  const events: CanvasEvent[] = [];
  f.works.get(id).listeners.add((e) => events.push(e));
  const agent = await f.success('createAgent', { id }, { kind: 'pi', name: '相同' });
  const other = await f.success('createAgent', { id }, { kind: 'claude-code', name: '相同' });
  expect(agent.permission).toBe('edit');
  const p = { id, agent_id: agent.id };
  const renamed = await f.success('patchAgent', p, { name: ' 主 agent ' });
  expect(renamed.name).toBe('主 agent');
  const changed = await f.success('patchAgent', p, { permission: 'view' });
  const session = await f.success('createSession', p);
  expect(session).toMatchObject({ agent_id: agent.id, title: '新的 session', writer_mode: 'idle' });
  expect(events.map(({ type, payload }) => [type, payload])).toEqual([
    ['agent.updated', agent],
    ['agent.updated', other],
    ['agent.updated', renamed],
    ['agent.updated', changed],
    ['session.updated', session],
  ]);
});

test('waiting, working and replied snapshots; agent bearer only, ordinary routes cookie only', async ({ f }) => {
  const { id, body } = await conversation(f);
  const first = await f.success('createMessage', { id }, body);
  const state = async () => (await f.success('getWork', { id })).threads[0].state;
  expect(await state()).toBe('waiting');
  f.works.get(id).db.prepare("UPDATE messages SET status='claimed' WHERE id=?").run(first.message.id);
  expect(await state()).toBe('working');
  const params = { id, thread_id: first.thread.id };
  const url = rest.agentReply.path.replace(':id', id).replace(':thread_id', first.thread.id);
  const payload = { text: '🌷'.repeat(79) + '完成', author: '小助手' };
  expect((await f.call('agentReply', params, payload)).statusCode).toBe(401);
  const opts = { url, method: 'POST' as const, payload };
  expect((await f.app.inject({ ...opts, headers: { host } })).statusCode).toBe(401);
  expect((await f.inject({ ...opts, headers: { authorization: 'Basic invalid' } })).statusCode).toBe(401);
  const agentCredential = readFileSync(join(f.env.platform, 'token'), 'utf8');
  expect(
    (await f.app.inject({ url: rest.health.path, headers: { host, cookie: `parallel=${agentCredential}` } }))
      .statusCode,
  ).toBe(401);
  const headers = { host, authorization: `Bearer ${agentCredential}` };
  expect((await f.app.inject({ url: rest.health.path, headers })).statusCode).toBe(401);
  expect((await f.app.inject({ ...opts, headers, payload: { text: '' } })).statusCode).toBe(400);
  expect((await f.app.inject({ ...opts, url: url.replace(first.thread.id, ulid()), headers })).statusCode).toBe(404);
  const events: CanvasEvent[] = [];
  f.works.get(id).listeners.add((e) => events.push(e));
  const reply = await f.app.inject({ ...opts, headers });
  expect(reply.statusCode).toBe(200);
  const message = rest.agentReply.response.parse(reply.json());
  expect(message).toMatchObject({ ...payload, role: 'agent', status: null });
  expect(events.map((e) => e.type)).toEqual(['session.updated', 'thread.updated', 'message.created']);
  const summary = (await f.success('getWork', { id })).threads[0];
  expect(summary).toMatchObject({
    state: 'replied',
    last_message: { role: 'agent', text: '🌷'.repeat(79) + '完', created_at: message.created_at },
  });
  expect(events[1].payload).toEqual(summary);
  const detail = await f.success('getThread', params);
  expect(detail.thread.unread).toBe(true);
  expect(detail.messages[1]).toEqual({ message, selections: [] });
  expect((await f.success('listWorks'))[0].unread_count).toBe(1);
  expect((await f.success('patchThread', params, { unread: false })).unread).toBe(false);
  expect((await f.success('listWorks'))[0].unread_count).toBe(0);
});
