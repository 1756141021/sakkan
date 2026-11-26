import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import {
  query,
  type EffortLevel,
  type ModelInfo,
  type Options,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import {
  defaultModelChoice,
  modelCatalogSchema,
  MCP_SERVER_NAME,
  type ModelCatalog,
  type ModelChoice,
} from '@sakkan/shared';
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

import { terminalCommand, terminalOption, claudeOccupied } from '../platform/terminal.js';
import { claudePermission } from './claude-permission.js';
import { changeModel, modelRequest } from './model-control.js';

const efforts = new Set<string>(['low', 'medium', 'high', 'xhigh', 'max']);
function claudeEffort(effort: string | null) {
  if (effort === null) return null;
  if (!efforts.has(effort)) throw new AgentFailure('Claude Code 不支援這個思考強度');
  return effort as EffortLevel;
}
async function claudeCurrent(stream: Query) {
  // This control is available at runtime in some SDK versions; older CLIs may reject it.
  const settings = stream as Query & { getSettings?(): Promise<{ applied?: { model?: unknown; effort?: unknown } }> };
  const applied = (await settings.getSettings?.().catch(() => undefined))?.applied;
  const parsed = modelCatalogSchema.shape.current.safeParse(
    applied && { model: applied.model, effort: applied.effort },
  );
  return parsed.success ? parsed.data : undefined;
}
function claudeModels(models: ModelInfo[]): ModelCatalog['models'] {
  return models.map((model) => ({
    id: model.value,
    name: model.displayName,
    ...(model.description?.trim() ? { detail: model.description } : {}),
    efforts: model.supportedEffortLevels ?? [],
  }));
}
function assertModel(models: ModelInfo[], model: string | null, effort: EffortLevel | null) {
  const selected = models.find((entry) => entry.value === model);
  if (model && models.length && !selected) throw new AgentFailure('Claude Code 已不提供指定的模型');
  if (selected && effort && !selected.supportedEffortLevels?.includes(effort))
    throw new AgentFailure('這個模型不支援指定的思考強度');
}

const own = new Set<number>();
function userMessage(input: AgentInput, uuid: ReturnType<typeof randomUUID>, session: string): SDKUserMessage {
  return {
    type: 'user',
    uuid,
    session_id: session,
    parent_tool_use_id: null,
    message: {
      role: 'user',
      content: [
        { type: 'text', text: input.text },
        ...input.images.map(({ base64, mime }) => {
          if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp' && mime !== 'image/gif')
            throw new AgentFailure('Claude Code 不支援這個截圖格式');
          return {
            type: 'image' as const,
            source: { type: 'base64' as const, media_type: mime, data: base64 },
          } as const;
        }),
      ],
    },
  };
}
async function connectCanvas(stream: Query, ctx: AgentContext) {
  // Passing mcpServers to query() would serialize its credentials into --mcp-config argv.
  await stream.initializationResult();
  const result = await stream.setMcpServers({
    [MCP_SERVER_NAME]: { type: 'http', url: ctx.mcp.url, headers: { Authorization: `Bearer ${ctx.mcp.token}` } },
  });
  if (result.errors[MCP_SERVER_NAME]) throw new AgentFailure('Claude Code 無法連接畫布工具');
}
function claudeTransport(cwd: string, path: string, options: Options, debugLabel: string) {
  const input = new Readable({ objectMode: true, read() {} });
  let child: ReturnType<typeof startChild> | undefined;
  const stream = query({
    prompt: input,
    options: {
      ...options,
      cwd,
      pathToClaudeCodeExecutable: path,
      spawnClaudeCodeProcess: ({ command, args, cwd, env }) => {
        child = startChild(command, args, cwd, env, debugLabel);
        const pid = child.pid;
        if (pid) {
          own.add(pid);
          child.once('close', () => own.delete(pid));
        }
        return child;
      },
    },
  });
  return {
    stream,
    input,
    async close() {
      try {
        if (child) await closeChild(child);
      } finally {
        input.push(null);
        stream.close();
      }
    },
  };
}
function managedClaudeModels(stream: Query, ctx: AgentContext, initial: ModelChoice) {
  let active = initial;
  let freshDefault = !active.model && !active.effort && !ctx.nativeSessionId;
  let defaults: ModelCatalog['current'];
  const readDefault = () => modelRequest(claudeCurrent(stream)).catch(() => undefined);
  const effortOrDefault = (model: string | null, effort: string | null) =>
    claudeEffort(effort ?? (!model || model === defaults?.model ? (defaults?.effort ?? null) : null));
  return {
    async listModels(): Promise<ModelCatalog | undefined> {
      if (!freshDefault && !defaults) return;
      // supportedModels() holds the original initialization result.
      await modelRequest(stream.initializationResult());
      const refresh = await modelRequest(stream.reinitialize());
      if (freshDefault) defaults = await readDefault();
      return { models: claudeModels(refresh.models), ...(defaults ? { current: defaults } : {}) };
    },
    async applyModel(choice: ModelChoice) {
      const effort = claudeEffort(choice.effort);
      const modelChanged = active.model !== choice.model;
      const effortChanged = active.effort !== choice.effort;
      if (!modelChanged && !effortChanged) return;
      const models = await modelRequest(stream.supportedModels());
      assertModel(models, choice.model, effort);
      if (freshDefault && !defaults) defaults = await readDefault();
      const resets = (modelChanged && !choice.model) || (effortChanged && !effort);
      if (resets && !defaults) defaults = await ctx.defaultModel?.().catch(() => undefined);
      freshDefault = false;
      await changeModel(
        async () => {
          if (modelChanged) await modelRequest(stream.setModel(choice.model ?? defaults?.model));
          if (effortChanged || (modelChanged && effort))
            await modelRequest(stream.applyFlagSettings({ effortLevel: effortOrDefault(choice.model, effort) }));
        },
        async () => {
          if (modelChanged) await modelRequest(stream.setModel(active.model ?? defaults?.model));
          if (effortChanged || modelChanged)
            await modelRequest(stream.applyFlagSettings({ effortLevel: effortOrDefault(active.model, active.effort) }));
        },
      );
      active = choice;
    },
  };
}
async function openClaude(ctx: AgentContext, path: string) {
  const initial = ctx.modelChoice ?? defaultModelChoice;
  const startupEffort = claudeEffort(initial.effort);
  const { stream, input, close } = claudeTransport(
    ctx.cwd,
    path,
    {
      ...(ctx.nativeSessionId ? { resume: ctx.nativeSessionId } : {}),
      model: initial.model ?? undefined,
      effort: startupEffort ?? undefined,
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      canUseTool: claudePermission(ctx.ask),
    },
    ctx.debugLabel ?? 'claude-code',
  );
  let id = ctx.nativeSessionId;
  let turn: { uuid: string; finish(r: AgentResult): void } | undefined;
  let stopped = false;
  const events = (async () => {
    try {
      for await (const event of stream) {
        if (event.type === 'system' && event.subtype === 'init' && event.session_id !== id) {
          id = event.session_id;
          ctx.onSessionId(id);
        }
        if (turn && event.type === 'result' && matches(event, turn.uuid)) {
          turn.finish(
            event.subtype === 'success' && !event.is_error
              ? { ok: true, text: event.result }
              : {
                  ok: false,
                  text: '',
                  error: publicError(event.subtype === 'success' ? event.result : event.errors.join(' ')),
                },
          );
          turn = undefined;
        }
      }
    } catch (e) {
      turn?.finish({ ok: false, text: '', error: publicError(e) });
    } finally {
      stopped = true;
      ctx.onExit();
      turn?.finish({ ok: false, text: '', error: 'Claude Code 程序已結束' });
    }
  })();
  let connected = false;
  if (initial.model || initial.effort) {
    try {
      const models = await modelRequest(stream.supportedModels());
      assertModel(models, initial.model, startupEffort);
    } catch (error) {
      await close();
      await events;
      throw error;
    }
  }
  return {
    ...managedClaudeModels(stream, ctx, initial),
    get nativeSessionId() {
      return id;
    },
    async run(prompt: AgentInput): Promise<AgentResult> {
      if (!connected) {
        await connectCanvas(stream, ctx);
        connected = true;
      }
      if (stopped) throw new AgentFailure('Claude Code 程序已結束');
      if (turn) throw Error('Claude session busy');
      const uuid = randomUUID();
      const message = userMessage(prompt, uuid, id ?? '');
      return new Promise((resolve) => {
        turn = { uuid, finish: resolve };
        input.push(message);
      });
    },
    async interrupt() {
      await stream.interrupt();
    },
    async close() {
      ctx.onExit();
      await close();
      await events;
    },
  };
}
function matches(event: Extract<SDKMessage, { type: 'result' }>, uuid: string) {
  if (event.origin?.kind === 'task-notification') return false;
  if (event.user_message_uuids?.length) return event.user_message_uuids.includes(uuid);
  return !event.user_message_uuid || event.user_message_uuid === uuid;
}
export function claudeAdapter(
  executable = () => {
    const found = agentCommand('claude');
    return found.args[0] ?? found.command;
  },
): AgentAdapter {
  return {
    terminalCommand: (ref, os) =>
      terminalCommand(
        ref,
        (id, file, q) =>
          `claude ${ref.fresh ? '--session-id' : '--resume'} ${id} --mcp-config ${file('mcp.json')} --settings ${file('settings.json')}` +
          terminalOption('--model', ref.model, q) +
          terminalOption('--effort', ref.effort, q),
        os,
      ),
    async listModels({ cwd }) {
      const { stream, close } = claudeTransport(cwd, executable(), { persistSession: false }, 'claude-code models');
      try {
        const models = claudeModels(await modelRequest(stream.supportedModels()));
        const current = await modelRequest(claudeCurrent(stream)).catch(() => undefined);
        return { models, ...(current ? { current } : {}) };
      } finally {
        await close();
      }
    },
    terminalOccupied: async (ref) => claudeOccupied(ref.nativeSessionId, own),
    kind: 'claude-code',
    idleMs: 600_000,
    async open(ctx) {
      return openClaude(ctx, executable());
    },
  };
}
