import { readFileSync } from 'node:fs';
import { MCP_SERVER_NAME } from '@sakkan/shared';
import { postHook } from './hook-client.js';
import type { BridgeConfig } from './terminal-files.js';
export const mcpEnv = { url: 'SAKKAN_MCP_URL', token: 'SAKKAN_MCP_TOKEN' } as const;
type Server = { type: 'streamable-http'; url: string; headers: { Authorization: string }; exposure: 'direct' };
type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
type Entry = { id: string; type: string; message?: { role: string; content: Content[] } };
type Context = {
  sessionManager: { getSessionFile(): string | undefined; getSessionId(): string; getBranch(): Entry[] };
};
type Pi = {
  registerMcpServer(name: string, server: Server): void;
  on?(event: string, fn: (e: { aborted?: boolean }, ctx: Context) => void | Promise<void>): void;
  sendUserMessage?(content: Content[]): void;
};
function terminal(pi: Pi, config: BridgeConfig) {
  let timer: NodeJS.Timeout | undefined;
  let generation = 0;
  const identity = (ctx: Context) => ({
    work: config.work,
    agent: config.agent,
    session: ctx.sessionManager.getSessionId(),
    file: ctx.sessionManager.getSessionFile() ?? null,
  });
  pi.on?.('session_start', async (_, ctx) => {
    clearInterval(timer);
    const body = identity(ctx);
    const beat = () => postHook(config, 'piHeartbeat', body).catch(() => {});
    timer = setInterval(() => void beat(), 10000).unref();
    await beat();
  });
  pi.on?.('session_shutdown', () => {
    generation++;
    clearInterval(timer);
  });
  pi.on?.('agent_settled', async (e, ctx) => {
    if (e.aborted) return;
    const current = generation;
    const last = ctx.sessionManager
      .getBranch()
      .slice()
      .reverse()
      .find((entry) => entry.type === 'message' && entry.message?.role === 'assistant');
    if (!last) return;
    try {
      const text = last.message!.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
      const result = await postHook(config, 'piSettled', { ...identity(ctx), cursor: last.id, text });
      if (result?.input && current === generation) {
        const { input } = result;
        pi.sendUserMessage?.([
          { type: 'text', text: input.text },
          ...input.images.map((i) => ({ type: 'image' as const, data: i.base64, mimeType: i.mime })),
        ]);
      }
    } catch {
      /* The canvas server can be stopped while pi remains usable. */
    }
  });
}
export default function sakkan(pi: Pi, config?: BridgeConfig) {
  let url = process.env[mcpEnv.url],
    token = process.env[mcpEnv.token];
  if (config) {
    url = config.mcpUrl;
    try {
      token = readFileSync(config.tokenPath, 'utf8');
    } catch {
      return;
    }
    terminal(pi, config);
  }
  if (!url || !token) throw Error('Sakkan MCP configuration is missing');
  pi.registerMcpServer(MCP_SERVER_NAME, {
    type: 'streamable-http',
    url,
    headers: { Authorization: `Bearer ${token}` },
    exposure: 'direct',
  });
}
