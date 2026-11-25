import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import { claudeAdapter } from '../src/agents/claude.js';
import { piAdapter } from '../src/agents/pi.js';
import extension, { mcpEnv } from '../src/agents/pi-extension.js';
import { killTree } from '../src/platform/agent-process.js';
import { adapters } from '../src/agents/registry.js';
import { AGENT_KINDS } from '@parallel/shared';
const fixture = (name: string) => fileURLToPath(new URL(`./fake-${name}.mjs`, import.meta.url));
const ctx = () => ({
  cwd: import.meta.dirname,
  nativeSessionId: null,
  mcp: { url: 'http://localhost/fixture', token: randomUUID() },
  instructions: 'test instructions',
  onSessionId: vi.fn(),
  onExit: vi.fn(),
  ask: vi.fn(async (_request: { title: string }): Promise<string | null> => null),
});
const claude = claudeAdapter(() => fixture('claude'));
const pi = piAdapter(() => ({ command: process.execPath, args: [fixture('pi')] }));
const input = { text: 'one\u2028two\u2029three', images: [{ mime: 'image/png', base64: 'YWJj' }] };
it('registers every agent kind with a terminal resume command', async () => {
  for (const kind of AGENT_KINDS) {
    const a = adapters[kind];
    expect(a.kind).toBe(kind);
    const ref = { ...ctx(), directory: import.meta.dirname, fresh: false, heartbeat: 0 };
    expect(a.terminalCommand({ ...ref, nativeSessionId: 'example' })).toContain(
      kind === 'pi' ? '--session' : '--resume',
    );
    expect(await a.terminalOccupied(ref)).toBe(false);
  }
});
it('Claude SDK sends MCP credentials on stdin only and correlates permission results across turns', async () => {
  const context = ctx();
  const p = await claude.open(context);
  try {
    for (let i = 0; i < 2; i++) {
      const result = await p.run(input);
      expect(result.ok).toBe(true);
      expect(JSON.parse(result.text)).toMatchObject({
        instructions: context.instructions,
        configured: true,
        permission: { behavior: 'deny', message: expect.stringContaining('妹妹沒有回答') },
        images: [{ type: 'image', source: { media_type: 'image/png', data: 'YWJj' } }],
      });
    }
    expect(context.onSessionId).toHaveBeenCalledWith(p.nativeSessionId);
  } finally {
    await p.close();
  }
});
it('Claude interrupts the active stream-json turn and shuts down on EOF', async () => {
  const c = ctx();
  const p = await claude.open(c);
  try {
    const result = p.run({ ...input, text: 'wait-for-interrupt' });
    await vi.waitFor(() => expect(c.onSessionId).toHaveBeenCalled());
    await p.interrupt();
    expect((await result).ok).toBe(false);
  } finally {
    await p.close();
  }
});
it('pi waits through agent_end and retry until agent_settled, preserving U+2028 and images', async () => {
  const c = { ...ctx(), nativeSessionId: 'previous.jsonl' };
  const p = await pi.open(c);
  try {
    const r = await p.run(input);
    expect(r.ok).toBe(true);
    const result = JSON.parse(r.text);
    expect(result).toMatchObject({
      text: input.text,
      images: [{ type: 'image', data: 'YWJj', mimeType: 'image/png' }],
    });
    expect(result.args).toEqual([
      '--mode',
      'rpc',
      '--session',
      'previous.jsonl',
      '-e',
      expect.stringContaining('pi-extension.'),
      '--append-system-prompt',
      c.instructions,
    ]);
    expect(p.nativeSessionId).toBe('example.jsonl');
  } finally {
    await p.close();
  }
});
it('pi confirm and select ask, input/editor cancel, and notify needs no reply', async () => {
  const c = ctx();
  c.ask.mockImplementation(async ({ title }) =>
    title === 'pi 想問你：Clear?' ? 'no' : title === 'pi 想問你：Pick' ? '1' : null,
  );
  const p = await pi.open(c);
  try {
    const result = await p.run({ ...input, text: 'dialogs' });
    expect(c.ask).toHaveBeenCalledTimes(3);
    expect(c.ask).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'confirm', detail: 'All messages', timeout_ms: 5000 }),
    );
    expect(c.ask).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'select',
        options: [
          { id: '0', label: 'One', role: 'choice' },
          { id: '1', label: 'Two', role: 'choice' },
        ],
      }),
    );
    expect(JSON.parse(result.text)).toEqual(
      Object.fromEntries(
        Object.entries({
          confirm: { confirmed: false },
          select: { value: 'Two' },
          input: { cancelled: true },
          editor: { cancelled: true },
          cancel: { cancelled: true },
        }).map(([id, response]) => [id, { type: 'extension_ui_response', id, ...response }]),
      ),
    );
  } finally {
    await p.close();
  }
});
it('pi correlates abort and prompt replies by id when they arrive in reverse order', async () => {
  const c = ctx();
  const p = await pi.open(c);
  try {
    const result = p.run({ ...input, text: 'wait-for-interrupt' });
    await vi.waitFor(() => expect(c.onSessionId).toHaveBeenCalled());
    await p.interrupt();
    expect(await result).toMatchObject({ ok: false, error: 'pi 已中止這一輪' });
  } finally {
    await p.close();
  }
});
it('pi extension registers a direct HTTP MCP server from child-only environment', () => {
  const c = ctx();
  vi.stubEnv(mcpEnv.url, c.mcp.url);
  vi.stubEnv(mcpEnv.token, c.mcp.token);
  const registerMcpServer = vi.fn();
  try {
    extension({ registerMcpServer });
    expect(registerMcpServer.mock.calls[0][0]).toBe('parallel');
    const config = registerMcpServer.mock.calls[0][1];
    expect(config.url).toBe(c.mcp.url);
    expect(config.type).toBe('streamable-http');
    expect(config.exposure).toBe('direct');
    expect(config.headers.Authorization === `Bearer ${c.mcp.token}`).toBe(true);
  } finally {
    vi.unstubAllEnvs();
  }
});
it.each(['win32', 'linux', 'darwin'] as const)('kills the entire process tree on %s', async (os) => {
  const child = new EventEmitter();
  const launch = vi.fn(() => child);
  const kill = vi.fn(() => true as const);
  const done = killTree(123, os, kill, launch as never);
  if (os === 'win32') {
    expect(launch).toHaveBeenCalledWith('taskkill.exe', ['/T', '/F', '/PID', '123'], {
      windowsHide: true,
      stdio: 'ignore',
    });
    child.emit('close', 0);
  } else expect(kill).toHaveBeenCalledWith(-123, 'SIGKILL');
  await done;
});
