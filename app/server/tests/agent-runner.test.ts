import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, vi } from 'vitest';
import { ulid } from 'ulid';
import { SAKKAN_AUTHOR, rest, type CanvasEvent, type RequestOf } from '@sakkan/shared';
import { createServer } from '../src/http/app.js';
import { AgentRunner } from '../src/agents/runner.js';
import { claudeAdapter } from '../src/agents/claude.js';
import { AgentFailure, type AgentAdapter, type AgentResult, type AgentInput } from '../src/agents/adapter.js';
import { patchThread, threadDetail, threadSummaries } from '../src/db/discussion.js';
import { claimMessages, resolveMessages } from '../src/db/feedback.js';
import { getSession } from '../src/db/agents.js';
import { conversation, uploadImage, screenshot } from './discussion-fixture.js';
import { dropThreadAnchors } from './migration-fixture.js';
import { test, host, type TestEnv } from './fixture.js';
function fake(kind: AgentAdapter['kind'] = 'pi') {
  const finish: ((r: AgentResult) => void)[] = [];
  const run = vi.fn((_i: AgentInput) => new Promise<AgentResult>((r) => finish.push(r)));
  const close = vi.fn(async () => {
    finish.at(-1)?.({ ok: false, text: '', error: '程序已關閉' });
  });
  const adapter: AgentAdapter = {
    terminalCommand: () => 'fake-resume',
    terminalOccupied: async () => false,
    kind,
    idleMs: kind === 'pi' ? 0 : 600_000,
    listModels: async () => ({ models: [] }),
    open: vi.fn(async () => ({
      nativeSessionId: null,
      run,
      applyModel: async () => {},
      interrupt: async () => {},
      close,
    })),
  };
  return { adapter, run, close, finish, done: (i: number, text = '完成') => finish[i]({ ok: true, text }) };
}
const registry = (a: AgentAdapter) => ({ 'claude-code': a, pi: a });
async function reopen(f: TestEnv, a: AgentAdapter) {
  await f.app.close();
  const s = await createServer(f.env, { adapters: registry(a) });
  s.recoverQueued();
  return {
    ...s,
    async send(id: string, body: RequestOf<'createMessage'>['body']) {
      const r = await s.app.inject({
        url: `/api/works/${id}/messages`,
        method: 'POST',
        headers: { host, cookie: `sakkan=${f.cookie}` },
        payload: body,
      });
      expect(r.statusCode, r.body).toBe(200);
      return rest.createMessage.response.parse(r.json());
    },
  };
}
test('submitted comments run in order, pass their canvas position even without selections, and publish results', async ({
  f,
}) => {
  const { id, agent, session, body } = await conversation(f);
  const a = fake();
  const s = await reopen(f, a.adapter);
  const h = s.works.get(id);
  const states: string[] = [];
  h.listeners.add((e: CanvasEvent) => {
    if (e.type === 'agent.status') states.push(e.payload.state);
  });
  try {
    const first = await s.send(id, body);
    await s.send(id, { ...body, text: '第二', client_key: ulid(), anchor_x: -28, anchor_y: 81 });
    expect(a.run).toHaveBeenCalledTimes(1);
    expect(
      vi.mocked(a.adapter.open).mock.calls[0][0].mcp.url.endsWith(`/agents/${agent.id}?session=${session.id}`),
    ).toBe(true);
    const messages = () => threadDetail(h, first.thread.id).messages.map((m) => m.message);
    expect(messages().map((m) => m.status)).toEqual(['claimed', 'queued']);
    a.done(0);
    await vi.waitFor(() => expect(a.run).toHaveBeenCalledTimes(2));
    expect(a.run.mock.calls.map(([i]) => i.text.split('\n\n').at(-1))).toEqual([body.text, '第二']);
    expect(a.run.mock.calls.map(([i]) => JSON.parse(i.text.split('\n\n')[0]).position)).toEqual([
      { x: 40, y: -12 },
      { x: -28, y: 81 },
    ]);
    a.done(1, '第二個結果');
    await vi.waitFor(() => expect(a.close).toHaveBeenCalledTimes(2));
    expect(messages().map((m) => m.status)).toEqual(['resolved', 'resolved', null, null]);
    expect(threadSummaries(h)[0]).toMatchObject({
      state: 'replied',
      unread: true,
      last_message: { text: '第二個結果' },
    });
    expect(states).toEqual(['working', 'idle', 'working', 'idle']);
  } finally {
    await s.app.close();
  }
});
test('changes settings only on the next turn; a failed change runs unchanged and adds one Sakkan line', async ({
  f,
}) => {
  const { id, body, session } = await conversation(f, 'claude-code');
  const a = fake('claude-code');
  const applyModel = vi.fn(async (_choice: object) => {});
  const open = a.adapter.open;
  a.adapter.open = async (ctx) => ({ ...(await open(ctx)), applyModel });
  const s = await reopen(f, a.adapter);
  const h = s.works.get(id);
  const choice = { model: 'fixture-model', effort: 'high' };
  const patch = async (payload: object) => {
    const r = await s.app.inject({
      method: 'PATCH',
      url: `/api/works/${id}/sessions/${session.id}/model`,
      headers: { host, cookie: `sakkan=${f.cookie}` },
      payload,
    });
    expect(r.statusCode, r.body).toBe(200);
  };
  try {
    const { thread } = await s.send(id, body);
    await vi.waitFor(() => expect(a.run).toHaveBeenCalledTimes(1));
    await patch(choice);
    await s.send(id, { ...body, client_key: ulid() });
    expect(applyModel).not.toHaveBeenCalled();
    a.done(0);
    await vi.waitFor(() => expect(a.run).toHaveBeenCalledTimes(2));
    expect(applyModel).toHaveBeenCalledExactlyOnceWith(choice);
    await s.send(id, { ...body, client_key: ulid() });
    a.done(1);
    await vi.waitFor(() => expect(a.run).toHaveBeenCalledTimes(3));
    expect(applyModel).toHaveBeenCalledTimes(1);
    applyModel.mockRejectedValueOnce(new AgentFailure('fixture refused'));
    await patch({ ...choice, effort: 'low' });
    await s.send(id, { ...body, client_key: ulid() });
    a.done(2);
    await vi.waitFor(() => expect(a.run).toHaveBeenCalledTimes(4));
    a.done(3, '原模型照常回覆');
    await vi.waitFor(() => {
      const messages = threadDetail(h, thread.id).messages.map((row) => row.message);
      const warnings = messages.filter((m) => m.author === SAKKAN_AUTHOR);
      expect(warnings.map((m) => m.text)).toEqual([expect.stringContaining('fixture refused')]);
      expect(messages.some((m) => m.text === '原模型照常回覆')).toBe(true);
      expect(messages.filter((m) => m.role === 'user').map((m) => m.status)).toEqual(Array(4).fill('resolved'));
    });
  } finally {
    await s.app.close();
  }
});
test('a reply from the MCP reply service during this turn suppresses only its automatic reply', async ({ f }) => {
  const { id, body } = await conversation(f);
  const a = fake();
  const s = await reopen(f, a.adapter);
  const h = s.works.get(id);
  try {
    const { thread } = await s.send(id, body);
    await vi.waitFor(() => expect(a.run).toHaveBeenCalledOnce());
    const [context] = vi.mocked(a.adapter.open).mock.calls[0];
    const response = await s.app.inject({
      method: 'POST',
      url: new URL(context.mcp.url).pathname,
      headers: { host, authorization: `Bearer ${context.mcp.token}`, accept: 'application/json, text/event-stream' },
      payload: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'reply', arguments: { thread_id: thread.id, text: '工具回覆', author: 'ink' } },
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().result.isError).not.toBe(true);
    expect(threadSummaries(h)[0].state).toBe('replied');
    expect(getSession(h, thread.session_id).writer_mode).toBe('managed');
    const early = await s.app.inject({
      method: 'POST',
      url: `/api/works/${id}/sessions/${thread.session_id}/handoff`,
      headers: { host, cookie: `sakkan=${f.cookie}` },
    });
    expect(early.statusCode).toBe(409);
    expect(a.close).not.toHaveBeenCalled();
    a.done(0, '重複結果');
    await vi.waitFor(() => expect(a.close).toHaveBeenCalledOnce());
    const rows = threadDetail(h, thread.id).messages;
    expect(rows.map((r) => r.message.text)).toEqual([body.text, '工具回覆']);
    expect(rows[0].message.status).toBe('resolved');
  } finally {
    await s.app.close();
  }
});
test('failed turn posts a Sakkan explanation, leaves the comment claimed and returns idle', async ({ f }) => {
  const { id, body, agent } = await conversation(f);
  const a = fake();
  const s = await reopen(f, a.adapter);
  const h = s.works.get(id);
  try {
    const { thread, message } = await s.send(id, body);
    await vi.waitFor(() => expect(a.run).toHaveBeenCalled());
    resolveMessages(h, `agent:${agent.id}`, [message.id]);
    a.finish[0]({ text: '', ok: false, error: '找不到 pi 指令' });
    await vi.waitFor(() => expect(a.close).toHaveBeenCalledOnce());
    const rows = threadDetail(h, thread.id).messages;
    expect(rows[0].message.status).toBe('claimed');
    expect(rows[1].message).toMatchObject({ author: SAKKAN_AUTHOR, text: '找不到 pi 指令' });
    expect(s.works.list()[0].busy).toBe(false);
  } finally {
    await s.app.close();
  }
});
test('a failed turn brings a hidden thread back with its explanation', async ({ f }) => {
  const { id, body } = await conversation(f);
  const a = fake();
  const s = await reopen(f, a.adapter);
  const h = s.works.get(id);
  try {
    const { thread } = await s.send(id, body);
    await vi.waitFor(() => expect(a.run).toHaveBeenCalled());
    patchThread(h, thread.id, { hidden: true });
    expect(threadDetail(h, thread.id).thread.hidden).toBe(true);
    const events: CanvasEvent[] = [];
    h.listeners.add((e) => events.push(e));
    a.finish[0]({ text: '', ok: false, error: '找不到 pi 指令' });
    await vi.waitFor(() => expect(a.close).toHaveBeenCalledOnce());
    expect(threadDetail(h, thread.id).thread.hidden).toBe(false);
    expect(events.some((e) => e.type === 'thread.updated' && e.payload.hidden === false)).toBe(true);
  } finally {
    await s.app.close();
  }
});
test('managed turns pass screenshots and selection paths; an item-bound position follows current item geometry', async ({
  f,
}) => {
  const { id, body } = await conversation(f);
  const { version, item } = await uploadImage(f, id, 'flower.png');
  const shot = await screenshot();
  const sel = {
    kind: 'element' as const,
    item_id: item.id,
    images: [{ item_id: item.id, version_id: version.id }],
    world_rect_json: { x: 0, y: 0, w: 100, h: 80 },
    screenshot: shot,
  };
  const a = fake();
  const s = await reopen(f, a.adapter);
  try {
    const first = await s.send(id, {
      ...body,
      selections: [
        sel,
        { kind: 'area', images: [], world_rect_json: { x: 999, y: 999, w: 2, h: 2 }, screenshot: shot },
      ],
    });
    await vi.waitFor(() => expect(a.run).toHaveBeenCalledOnce());
    const second = await s.send(id, {
      ...body,
      client_key: ulid(),
      text: 'second comment',
      selections: [sel],
      anchor_item_id: item.id,
      anchor_x: item.x + item.w / 4,
      anchor_y: item.y + item.h / 2,
    });
    expect(second.thread).toMatchObject({ anchor_item_id: item.id, anchor_u: 0.25, anchor_v: 0.5 });
    const moved = await s.app.inject({
      method: 'PATCH',
      url: `/api/works/${id}/items/${item.id}`,
      headers: { host, cookie: `sakkan=${f.cookie}` },
      payload: { rev: item.rev, x: 125, y: -30, w: 200, h: 120, rotation: 90 },
    });
    expect(moved.statusCode, moved.body).toBe(200);
    // The relative anchor and live item geometry stay authoritative if the world cache is stale.
    s.works.get(id).db.prepare('UPDATE threads SET anchor_x=0, anchor_y=0 WHERE id=?').run(second.thread.id);
    for (const [index, msg] of [first, second].entries()) {
      await vi.waitFor(() => expect(a.run).toHaveBeenCalledTimes(index + 1));
      const [input] = a.run.mock.calls[index];
      const [context, text] = input.text.split('\n\n');
      expect(text).toBe(msg.message.text);
      const info = JSON.parse(context);
      expect(info).toMatchObject({
        work: s.works.get(id).work.title,
        thread_id: msg.thread.id,
        message_id: msg.message.id,
        position: index === 0 ? { x: 40, y: -12 } : { x: expect.closeTo(65), y: expect.closeTo(20) },
        place_here: 'Leave x and y out of place_item and add_note to put new things at this comment.',
      });
      expect(Object.keys(info).slice(0, 5)).toEqual(['work', 'thread_id', 'message_id', 'position', 'place_here']);
      expect(info.selections[0]).toMatchObject({
        item: 'flower.png',
        item_id: item.id,
        version: 1,
        version_id: version.id,
        normalized_rect: { x: 0, y: 0, w: 1, h: 1 },
        originals: msg.selections[0].image_refs_json,
        screenshot_path: expect.any(String),
      });
      expect(info.selections.map((r: { screenshot: number }) => r.screenshot)).toEqual(
        msg.selections.map((_, i) => i + 1),
      );
      expect(
        input.images.map((i) => createHash('sha256').update(Buffer.from(i.base64, 'base64')).digest('hex')),
      ).toEqual(msg.selections.map((sel) => sel.screenshot_blob));
      a.done(index);
    }
  } finally {
    await s.app.close();
  }
});
test('idle Claude closes after ten minutes and shutdown closes active processes', async ({ f }) => {
  const { id, body } = await conversation(f, 'claude-code');
  const a = fake('claude-code');
  const s = await reopen(f, a.adapter);
  try {
    await s.send(id, body);
    await vi.waitFor(() => expect(a.run).toHaveBeenCalled());
    vi.useFakeTimers();
    a.done(0);
    await vi.advanceTimersByTimeAsync(599999);
    expect(a.close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(a.close).toHaveBeenCalledOnce();
    vi.useRealTimers();
    await s.send(id, { ...body, client_key: ulid() });
    await vi.waitFor(() => expect(a.run).toHaveBeenCalledTimes(2));
  } finally {
    vi.useRealTimers();
    await s.app.close();
  }
  expect(a.close).toHaveBeenCalledTimes(2);
});
test('restart recovers queued only from active works and persists Claude system/init before result', async ({ f }) => {
  const { id, body, agent } = await conversation(f, 'claude-code');
  const old = await f.success('createMessage', { id }, body);
  claimMessages(f.works.get(id), `agent:${agent.id}`, [old.message.id]);
  const queued = await f.success('createMessage', { id }, { ...body, client_key: ulid(), text: 'wait-for-interrupt' });
  const other = await conversation(f);
  await f.success('createMessage', { id: other.id }, other.body);
  await f.success('archiveWork', { id: other.id });
  const adapter = claudeAdapter(() => fileURLToPath(new URL('./fake-claude.mjs', import.meta.url)));
  const open = vi.spyOn(adapter, 'open');
  const s = await reopen(f, adapter);
  const h = s.works.get(id);
  try {
    await vi.waitFor(() =>
      expect(getSession(h, body.session_id).native_session_id).toBe('8ec62bb8-15a5-40d8-afbc-4c31158c4401'),
    );
    expect(open).toHaveBeenCalledOnce();
    expect(threadDetail(h, queued.thread.id).messages.map((m) => m.message.status)).toEqual(['claimed', 'claimed']);
    expect(s.works.get(other.id).db.prepare('SELECT status FROM messages').get()?.status).toBe('queued');
  } finally {
    await s.app.close();
  }
});
test('upgrade skips pre-M4 queued comments once, preserves claimed and never sends skipped', async ({ f }) => {
  const { id, body, agent } = await conversation(f);
  const h = f.works.get(id);
  const first = await f.success('createMessage', { id }, body);
  claimMessages(h, `agent:${agent.id}`, [first.message.id]);
  await f.success('createMessage', { id }, { ...body, client_key: ulid() });
  h.db.exec(
    `${dropThreadAnchors} DROP TABLE permission_requests; DROP TABLE terminal_state; ALTER TABLE messages DROP COLUMN claimed_at; DELETE FROM schema_version WHERE version>=8`,
  );
  const a = fake();
  const s = await reopen(f, a.adapter);
  try {
    const work = s.works.get(id);
    expect(threadDetail(work, first.thread.id).messages.map((m) => m.message.status)).toEqual(['claimed', 'skipped']);
    expect(threadSummaries(work)[0].state).toBe('skipped');
    expect(a.run).not.toHaveBeenCalled();
    await s.send(id, { ...body, client_key: ulid() });
    await vi.waitFor(() => expect(a.run).toHaveBeenCalledOnce());
    a.done(0);
  } finally {
    await s.app.close();
  }
});
test('occupied terminal leaves queued comment untouched', async ({ f }) => {
  const { id, body } = await conversation(f);
  const first = await f.success('createMessage', { id }, body);
  const a = fake();
  a.adapter.terminalOccupied = vi.fn(async () => true);
  const r = new AgentRunner(f.works, registry(a.adapter), randomUUID());
  try {
    r.recover();
    await vi.waitFor(() => expect(a.adapter.terminalOccupied).toHaveBeenCalled());
    expect(a.run).not.toHaveBeenCalled();
    expect(threadDetail(f.works.get(id), first.thread.id).messages[0].message.status).toBe('queued');
  } finally {
    await r.close();
  }
});
