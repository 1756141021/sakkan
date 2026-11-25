import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { agentCommand } from '../platform/agent-command.js';
import { closeChild, startChild } from '../platform/agent-process.js';
import {
  AgentFailure,
  publicError,
  type AgentAdapter,
  type AgentContext,
  type AgentInput,
  type AgentResult,
} from './adapter.js';
import { mcpEnv } from './pi-extension.js';
import { piPermission } from './pi-permission.js';

import { terminalCommand, piSessionFlag } from '../platform/terminal.js';
type Wire = {
  type: string;
  id?: string;
  success?: boolean;
  error?: string;
  data?: Record<string, unknown>;
  aborted?: boolean;
  method?: string;
  message?:
    string | { role?: string; stopReason?: string; errorMessage?: string; content?: { type: string; text?: string }[] };
  title?: string;
  options?: string[];
  timeout?: number;
};
class PiProcess {
  private pending = new Map<string, { resolve(data: Record<string, unknown>): void; reject(e: Error): void }>();
  private turn?: { finish(r: AgentResult): void; result: AgentResult };
  private stopped?: Error;
  private dialogs = new AbortController();
  nativeSessionId: string | null;
  constructor(
    private child: ReturnType<typeof startChild>,
    private ctx: AgentContext,
  ) {
    this.nativeSessionId = ctx.nativeSessionId;
    child.on('error', () => this.fail(new AgentFailure('pi 程序無法啟動')));
    child.stdin.on('error', () => this.fail(new AgentFailure('無法寫入 pi 程序')));
    child.once('exit', () => this.fail(new AgentFailure('pi 程序已結束')));
    child.once('close', () => this.fail(new AgentFailure('pi 程序已結束')));
    void this.read();
  }
  private fail(error: Error) {
    if (this.stopped) return;
    this.stopped = error;
    this.ctx.onExit();
    this.dialogs.abort();
    for (const request of this.pending.values()) request.reject(error);
    this.pending.clear();
    this.turn?.finish({ ok: false, text: '', error: publicError(error) });
  }
  private async read() {
    let tail = '';
    try {
      for await (const chunk of this.child.stdout.setEncoding('utf8')) {
        const lines = (tail + chunk).split('\n');
        tail = lines.pop()!;
        for (const line of lines) if (line.trimEnd()) this.record(JSON.parse(line.replace(/\r$/, '')));
      }
    } catch {
      this.fail(new AgentFailure('pi 回傳了無效的 RPC 資料'));
    }
  }
  private record(e: Wire) {
    if (e.type === 'response' && e.id) {
      const waiter = this.pending.get(e.id);
      this.pending.delete(e.id);
      if (e.success) waiter?.resolve(e.data ?? {});
      else waiter?.reject(new AgentFailure(publicError(e.error)));
    }
    if (
      e.type === 'extension_ui_request' &&
      e.id &&
      ['confirm', 'input', 'editor', 'select'].includes(e.method ?? '')
    ) {
      void this.dialog(e);
    }
    if (!this.turn) return;
    const msg = typeof e.message === 'string' ? undefined : e.message;
    if (e.type === 'message_end' && msg?.role === 'assistant') {
      this.turn.result =
        msg.stopReason === 'error' || msg.stopReason === 'aborted'
          ? { ok: false, text: '', error: publicError(msg.errorMessage) }
          : {
              ok: true,
              text:
                msg.content
                  ?.filter((b) => b.type === 'text')
                  .map((b) => b.text)
                  .join('\n') ?? '',
            };
    }
    if (e.type === 'agent_settled')
      this.turn.finish(e.aborted ? { ok: false, text: '', error: 'pi 已中止這一輪' } : this.turn.result);
  }
  private async dialog(e: Wire) {
    const request = { ...e, message: typeof e.message === 'string' ? e.message : undefined };
    const response = await piPermission(request, this.ctx.ask, this.dialogs.signal).catch(() => ({ cancelled: true }));
    if (!this.stopped && !this.child.stdin.destroyed && !this.child.stdin.writableEnded)
      this.child.stdin.write(JSON.stringify({ type: 'extension_ui_response', id: e.id, ...response }) + '\n');
  }
  private request(type: string, body = {}): Promise<Record<string, unknown>> {
    if (this.stopped) return Promise.reject(this.stopped);
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.child.stdin.write(JSON.stringify({ type, id, ...body }) + '\n', (e) => {
        if (e) this.fail(new AgentFailure('無法寫入 pi 程序'));
      });
    });
  }
  async run(input: AgentInput): Promise<AgentResult> {
    if (this.dialogs.signal.aborted) this.dialogs = new AbortController();
    const state = await this.request('get_state');
    const id = state.sessionFile ?? state.sessionId;
    if (typeof id !== 'string' || !id) throw new AgentFailure('pi 沒有回傳 session');
    this.nativeSessionId = id;
    this.ctx.onSessionId(id);
    const settled = new Promise<AgentResult>((finish) => {
      this.turn = { finish, result: { ok: true, text: '' } };
    });
    try {
      const response = await this.request('prompt', {
        message: input.text,
        images: input.images.map((i) => ({ type: 'image', data: i.base64, mimeType: i.mime })),
      });
      if (response.disposition === 'handled') return { ok: true, text: '' };
      return await settled;
    } finally {
      this.turn = undefined;
    }
  }
  async interrupt() {
    const pending = this.request('abort');
    this.dialogs.abort();
    await pending;
  }
  close() {
    this.ctx.onExit();
    this.dialogs.abort();
    return closeChild(this.child);
  }
}
export function piAdapter(executable = () => agentCommand('pi')): AgentAdapter {
  return {
    terminalCommand: (ref) => terminalCommand('pi', ref),
    terminalOccupied: async (ref) => ref.heartbeat > Date.now() - 30000,
    kind: 'pi',
    idleMs: 0,
    async open(ctx) {
      const { command, args } = executable();
      const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js';
      const bridge = fileURLToPath(new URL(`./pi-extension.${ext}`, import.meta.url));
      return new PiProcess(
        startChild(
          command,
          [
            ...args,
            '--mode',
            'rpc',
            ...(ctx.nativeSessionId ? [piSessionFlag(ctx.nativeSessionId), ctx.nativeSessionId] : []),
            '-e',
            bridge,
            '--append-system-prompt',
            ctx.instructions,
          ],
          ctx.cwd,
          { ...process.env, [mcpEnv.url]: ctx.mcp.url, [mcpEnv.token]: ctx.mcp.token },
        ),
        ctx,
      );
    },
  };
}
