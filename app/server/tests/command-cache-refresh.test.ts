import { expect, vi } from 'vitest';
import { commandCatalogSchema, type CommandCatalog } from '@sakkan/shared';
import type { AgentAdapter } from '../src/agents/adapter.js';
import { CommandCache } from '../src/agents/command-cache.js';
import { createServer } from '../src/http/app.js';
import { deferred } from './agent-fixture.js';
import { conversation } from './discussion-fixture.js';
import { host, test } from './fixture.js';

const catalog = (name: string) => commandCatalogSchema.parse({ commands: [{ name, kind: 'skill' }] });
const before = catalog('paint');
const after = catalog('ink');
const fake: AgentAdapter = {
  kind: 'pi',
  idleMs: 600_000,
  listModels: async () => ({ models: [] }),
  terminalCommand: () => 'fake',
  terminalOccupied: async () => false,
  open: async () => {
    throw Error('Discovery should not open a session');
  },
};

test('both refresh queries rediscover before expiry, update the cached GET and return 503 on discovery failure', async ({
  f,
}) => {
  const { id, agent } = await conversation(f);
  await f.app.close();
  const listCommands = vi
    .fn<NonNullable<AgentAdapter['listCommands']>>()
    .mockResolvedValueOnce(before)
    .mockResolvedValue(after);
  const pi = { ...fake, listCommands };
  const { app } = await createServer(f.env, { adapters: { pi, codex: fake, agy: fake, 'claude-code': fake } });
  const get = async (query = '') => {
    const res = await app.inject({
      url: `/api/works/${id}/agents/${agent.id}/commands${query}`,
      headers: { host, cookie: `sakkan=${f.cookie}` },
    });
    return { status: res.statusCode, body: res.json() };
  };
  try {
    expect(await get()).toEqual({ status: 200, body: before });
    expect(await get()).toEqual({ status: 200, body: before });
    expect(listCommands).toHaveBeenCalledTimes(1);
    expect(await get('?refresh=1')).toEqual({ status: 200, body: after });
    expect(await get()).toEqual({ status: 200, body: after });
    expect(listCommands).toHaveBeenCalledTimes(2);
    listCommands.mockRejectedValueOnce(Error('Unavailable'));
    expect((await get('?refresh=true')).status).toBe(503);
    expect(await get()).toEqual({ status: 200, body: after });
    expect(listCommands).toHaveBeenCalledTimes(4);
  } finally {
    await app.close();
  }
});

test('an in-flight live discovery serves simultaneous forced and ordinary reads and renews its ten-minute TTL', async ({
  f,
}) => {
  const { id, agent } = await conversation(f);
  const h = f.works.get(id);
  const cache = new CommandCache();
  const updating = deferred<CommandCatalog>();
  const live = vi
    .fn<() => Promise<CommandCatalog | undefined>>()
    .mockResolvedValueOnce(before)
    .mockReturnValueOnce(updating.promise)
    .mockResolvedValue(undefined);
  const adapter = { ...fake, listCommands: vi.fn().mockResolvedValue(before) };
  const get = (refresh = false) => cache.get(h, agent.id, adapter, live, refresh);
  const start = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
  try {
    expect(await get()).toEqual(before);
    clock.mockReturnValue(start + 500_000);
    const pending = get(true);
    expect(get()).toBe(pending);
    expect(get(true)).toBe(pending);
    updating.resolve(after);
    expect(await pending).toEqual(after);
    clock.mockReturnValue(start + 1_099_999);
    expect(await get()).toEqual(after);
    expect(live).toHaveBeenCalledTimes(2);
    expect(adapter.listCommands).not.toHaveBeenCalled();
    clock.mockReturnValue(start + 1_100_000);
    expect(await get()).toEqual(before);
    expect(adapter.listCommands).toHaveBeenCalledExactlyOnceWith({ cwd: h.agentDir });
  } finally {
    clock.mockRestore();
  }
});
