import { defaultModelChoice, MCP_SERVER_NAME, type ModelChoice } from '@sakkan/shared';
import { agentCommand } from '../platform/agent-command.js';
import { startChild } from '../platform/agent-process.js';
import {
  AgentFailure,
  publicError,
  type AgentAdapter,
  type AgentContext,
  type AgentInput,
  type AgentResult,
} from './adapter.js';
import { codexModels } from './codex-models.js';
import { codexPermission } from './codex-permission.js';
import { CodexRpc, codexError, type Params, type RpcId, type TurnError } from './codex-rpc.js';

type Item = { id: string; type: string; text?: string; command?: string; changes?: { path: string }[] };
type WireTurn = { id: string; status: string; items?: Item[]; error?: TurnError | null };
type ThreadResponse = { thread: { id: string; turns?: WireTurn[] }; model: string; reasoningEffort: string | null };
type ActiveTurn = {
  started: Promise<string>;
  finish(result: AgentResult): void;
  signal: AbortController;
  messages: Map<string, string>;
  details: Map<string, string>;
  error?: AgentFailure;
};
type Command = ReturnType<typeof agentCommand>;
const tokenEnv = 'SAKKAN_MCP_TOKEN';

class CodexProcess {
  private rpc: CodexRpc;
  private choice: ModelChoice;
  private previous = defaultModelChoice;
  private resumed = false;
  private active?: ActiveTurn;
  private questions = new Map<RpcId, AbortController>();
  private closing?: Promise<void>;
  nativeSessionId: string | null = null;
  constructor(
    command: Command,
    private cwd: string,
    private ctx?: AgentContext,
  ) {
    this.choice = ctx?.modelChoice ?? defaultModelChoice;
    const label = ctx?.debugLabel ?? (ctx ? 'Codex' : 'Codex models');
    const child = startChild(
      command.command,
      [...command.args, 'app-server'],
      cwd,
      ctx && { ...process.env, [tokenEnv]: ctx.mcp.token },
      label,
    );
    this.rpc = new CodexRpc(child, label, {
      notify: (method, params) => this.notify(method, params),
      request: (id, method, params) => this.question(id, method, params),
      end: (error) => {
        this.active?.signal.abort();
        this.active?.finish({ ok: false, text: '', error: error.message });
        this.ctx?.onExit();
      },
    });
  }
  async initialize() {
    await this.rpc.initialize();
  }
  async openThread(ctx: AgentContext) {
    const { nativeSessionId: source, nativePosition, forkPending, mcp } = ctx;
    const method = !source ? 'thread/start' : forkPending ? 'thread/fork' : 'thread/resume';
    const r = await this.rpc.request<ThreadResponse>(method, {
      cwd: this.cwd,
      config: { [`mcp_servers.${MCP_SERVER_NAME}`]: { url: mcp.url, bearer_token_env_var: tokenEnv } },
      ...(source && { threadId: source }),
      ...(source && forkPending && nativePosition && { lastTurnId: nativePosition }),
    });
    const id = r.thread.id;
    if (
      !id ||
      typeof id !== 'string' ||
      (forkPending && id === source) ||
      (method === 'thread/resume' && id !== source)
    )
      throw new AgentFailure('Codex 沒有回傳正確的對話 ID');
    this.nativeSessionId = id;
    this.resumed = !!source;
    this.previous = { model: r.model, effort: r.reasoningEffort };
    if (id !== source) {
      ctx.onSessionId(id); // saveNativeSession clears fork_pending only after a new ID exists.
      const position = r.thread.turns?.at(-1)?.id ?? nativePosition;
      if (source && position) ctx.onNativePosition?.(id, position);
    }
  }
  async listModels() {
    return (await codexModels(this.rpc, this.cwd)).catalog;
  }
  async applyModel(choice: ModelChoice) {
    this.choice = choice;
  }
  private async turnSettings() {
    let { model, effort } = this.choice;
    // turn/start overrides persist on a native thread. When an override is cleared,
    // omitting it would silently reuse the prior choice, including after resume.
    if ((this.resumed || this.previousChoice || (model && model !== this.previous.model)) && (!model || !effort)) {
      const defaults = await codexModels(this.rpc, this.cwd);
      model ??= defaults.catalog.current?.model ?? null;
      effort ??= model ? defaults.defaultEffort(model) : null;
      if (!this.choice.effort && effort === this.previous.effort && model === this.previous.model) effort = null;
      if (!this.choice.model && model === this.previous.model) model = null;
    }
    return { ...(model && { model }), ...(effort && { effort }) };
  }
  private previousChoice = false;
  private notify(method: string, params: Params) {
    if (params.threadId !== this.nativeSessionId) return;
    if (method === 'serverRequest/resolved') {
      this.questions.get(params.requestId as RpcId)?.abort();
      return;
    }
    const turn = this.active;
    if (
      !turn ||
      !['turn/completed', 'error', 'item/started', 'item/completed', 'item/agentMessage/delta'].includes(method)
    )
      return;
    // The child can emit notifications in the same stdout chunk as the start reply
    // (or even before it). Match the acknowledged id, never a previous turn's replay.
    void turn.started
      .then((id) => {
        const wire = params.turn as WireTurn | undefined;
        if (this.active !== turn || id !== (wire?.id ?? params.turnId)) return;
        if (method === 'turn/completed' && wire) this.complete(turn, wire);
        if (method === 'error' && !params.willRetry) turn.error = codexError(params.error as TurnError);
        if (
          method === 'item/agentMessage/delta' &&
          typeof params.itemId === 'string' &&
          typeof params.delta === 'string'
        )
          turn.messages.set(params.itemId, (turn.messages.get(params.itemId) ?? '') + params.delta);
        const item = params.item as Item | undefined;
        if (method === 'item/started' && item) {
          const detail = item.type === 'fileChange' ? item.changes?.map((c) => c.path).join('\n') : item.command;
          if (detail) turn.details.set(item.id, detail);
        }
        if (method === 'item/completed' && item?.type === 'agentMessage') turn.messages.set(item.id, item.text ?? '');
      })
      .catch(() => turn.finish({ ok: false, text: '', error: 'Codex 回傳了無效的一輪資料' }));
  }
  private complete(turn: ActiveTurn, wire: WireTurn) {
    for (const item of wire.items ?? []) if (item.type === 'agentMessage') turn.messages.set(item.id, item.text ?? '');
    const text = [...turn.messages.values()].join('\n');
    const interrupted = turn.signal.signal.aborted || wire.status === 'interrupted';
    this.ctx?.onNativePosition?.(this.nativeSessionId!, wire.id);
    if (!interrupted && wire.status === 'completed') turn.finish({ ok: true, text });
    else {
      const error = interrupted
        ? 'Codex 已中斷這一輪'
        : (wire.error ? codexError(wire.error) : (turn.error ?? codexError({}))).message;
      this.rpc.trace(`turn/completed ${wire.status}：${error}`);
      turn.finish({ ok: false, text, error });
    }
    turn.signal.abort();
  }
  private async question(id: RpcId, method: string, params: Params) {
    const scope = new AbortController();
    const turn = this.active;
    this.questions.set(id, scope);
    try {
      const turnId = await turn?.started.catch(() => undefined);
      const signal = turn ? AbortSignal.any([scope.signal, turn.signal.signal]) : AbortSignal.abort();
      return await codexPermission(method, params, turn?.details.get(String(params.itemId)), async (request) => {
        if (
          !turnId ||
          params.threadId !== this.nativeSessionId ||
          (params.turnId !== turnId && !(method === 'mcpServer/elicitation/request' && params.turnId === null)) ||
          signal.aborted
        )
          return null;
        this.rpc.trace(`權限詢問 ${method} ${request.kind}`);
        const answer = await this.ctx?.ask({ ...request, signal });
        return !signal.aborted && answer ? answer : null;
      });
    } finally {
      this.questions.delete(id);
    }
  }
  async run(input: AgentInput): Promise<AgentResult> {
    if (!this.nativeSessionId || this.active) throw new AgentFailure('Codex 無法開始這一輪');
    const threadId = this.nativeSessionId;
    let finish!: (r: AgentResult) => void;
    const done = new Promise<AgentResult>((resolve) => {
      finish = resolve;
    });
    const signal = new AbortController();
    const started = (async () => {
      const settings = await this.turnSettings();
      if (signal.signal.aborted) throw new AgentFailure('Codex 已中斷這一輪');
      const r = await this.rpc.request<{ turn: WireTurn }>('turn/start', {
        threadId,
        input: [
          { type: 'text', text: input.text, text_elements: [] },
          ...input.images.map((i) => ({ type: 'image', url: `data:${i.mime};base64,${i.base64}` })),
        ],
        ...settings,
      });
      if (!r.turn?.id) throw new AgentFailure('Codex 沒有回傳這一輪的 ID');
      this.previous = { model: settings.model ?? this.previous.model, effort: settings.effort ?? this.previous.effort };
      this.previousChoice = !!(this.choice.model || this.choice.effort);
      this.resumed = false;
      return r.turn.id;
    })();
    this.active = { started, finish, signal, details: new Map(), messages: new Map() };
    try {
      await started;
      return await done;
    } catch (error) {
      return { ok: false, text: '', error: publicError(error) };
    } finally {
      signal.abort();
      this.active = undefined;
    }
  }
  async interrupt() {
    const turn = this.active;
    if (!turn || turn.signal.signal.aborted) return;
    turn.signal.abort();
    const turnId = await turn.started.catch(() => undefined);
    if (turnId && this.active === turn)
      await this.rpc.request('turn/interrupt', { threadId: this.nativeSessionId, turnId });
  }
  close() {
    return (this.closing ??= this.interrupt().finally(() => this.rpc.close()));
  }
}

export function codexAdapter(executable = () => agentCommand('codex')): AgentAdapter {
  return {
    kind: 'codex',
    idleMs: 60_000,
    async open(ctx) {
      const proc = new CodexProcess(executable(), ctx.cwd, ctx);
      try {
        await proc.initialize();
        await proc.openThread(ctx);
        return proc;
      } catch (error) {
        await proc.close();
        throw error;
      }
    },
    async listModels({ cwd }) {
      const proc = new CodexProcess(executable(), cwd);
      try {
        await proc.initialize();
        return await proc.listModels();
      } finally {
        await proc.close();
      }
    },
    terminalCommand() {
      throw new AgentFailure('Codex 還不能交給終端');
    },
    async terminalOccupied() {
      return false;
    },
  };
}
