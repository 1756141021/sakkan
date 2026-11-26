import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { query, type Query, type SDKMessage, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { MCP_SERVER_NAME } from '@sakkan/shared';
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

import { terminalCommand, claudeOccupied } from '../platform/terminal.js';
import { claudePermission } from './claude-permission.js';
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
function openClaude(ctx: AgentContext, path: string) {
  const input = new Readable({ objectMode: true, read() {} });
  let child: ReturnType<typeof startChild> | undefined;
  const stream = query({
    prompt: input,
    options: {
      cwd: ctx.cwd,
      pathToClaudeCodeExecutable: path,
      ...(ctx.nativeSessionId ? { resume: ctx.nativeSessionId } : {}),
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      canUseTool: claudePermission(ctx.ask),
      spawnClaudeCodeProcess: ({ command, args, cwd, env }) => {
        child = startChild(command, args, cwd, env, ctx.debugLabel ?? 'claude-code');
        child.once('exit', ctx.onExit);
        const pid = child.pid;
        if (pid) {
          own.add(pid);
          child.once('close', () => own.delete(pid));
        }
        return child;
      },
    },
  });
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
  return {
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
      try {
        if (child) await closeChild(child);
      } finally {
        input.push(null);
        stream.close();
        await events;
      }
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
    terminalCommand: (ref) => terminalCommand('claude-code', ref),
    terminalOccupied: async (ref) => claudeOccupied(ref.nativeSessionId, own),
    kind: 'claude-code',
    idleMs: 600_000,
    async open(ctx) {
      return openClaude(ctx, executable());
    },
  };
}
