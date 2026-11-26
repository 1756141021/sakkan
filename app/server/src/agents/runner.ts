import { dirname } from 'node:path';
import { TerminalOwner } from './terminal-owner.js';
import { mcpUrl } from './terminal-files.js';
import {
  SAKKAN_AUTHOR,
  defaultModelChoice,
  type Actor,
  type Agent,
  type ModelCatalog,
  type ModelChoice,
  type Session,
} from '@sakkan/shared';
import { type Catalog, type WorkHandle } from '../works/catalog.js';
import { getAgent, getSession, saveNativeSession, sessionWriter } from '../db/agents.js';
import { claimMessages, resolveMessages, retainClaim } from '../db/feedback.js';
import { agentReply } from '../db/discussion.js';
import { setStatus } from '../db/runtime.js';
import { PermissionWait } from './permission-wait.js';
import { AgentFailure, publicError, type AgentAdapter, type AgentContext, type AgentProcess } from './adapter.js';
import { ModelCache } from './model-cache.js';
import { ModelRollbackFailure } from './model-control.js';
import { turnInput } from './input.js';
import { debugError, debugLog } from '../debug-log.js';
import { debugSubject } from '../debug-subject.js';

const queued = `FROM messages m JOIN threads t ON t.id=m.thread_id WHERE m.role='user' AND m.status='queued'`;
class SessionRunner {
  private process?: AgentProcess;
  private applied?: ModelChoice;
  private discovering?: Promise<ModelCatalog | undefined>;
  private timer?: NodeJS.Timeout;
  private closing?: Promise<void>;
  private stopped = false;
  private drain?: Promise<void>;
  private again = false;
  private permissions?: PermissionWait;
  constructor(
    private h: WorkHandle,
    private sessionId: string,
    private adapter: AgentAdapter,
    private token: string,
    private owner: TerminalOwner,
    private busy: (working: boolean) => void,
    private release: () => void,
    private defaultModel: NonNullable<AgentContext['defaultModel']>,
  ) {}
  wake() {
    this.again = true;
    this.drain ??= this.pump()
      .catch((error: unknown) => {
        debugError(error, `agent 背景處理失敗 ${debugSubject(this.h, undefined, this.sessionId)}`);
        // A database or cleanup error must not crash unrelated sessions or leak provider output.
        console.error('無法處理畫布留言，請檢查作品資料庫及 agent 程序');
      })
      .finally(() => {
        this.drain = undefined;
        if (this.again && !this.stopped) this.wake();
        else if (!this.process && !this.closing) this.release();
      });
  }
  private async pump() {
    do {
      this.again = false;
      while (!this.stopped && !this.h.work.archived_at) {
        const row = this.h.db
          .prepare(`SELECT m.id,m.thread_id ${queued} AND t.session_id=? ORDER BY m.rowid LIMIT 1`)
          .get(this.sessionId);
        if (!row) break;
        if ((await this.owner.occupied(this.h, this.sessionId)) || this.stopped) return;
        const session = getSession(this.h, this.sessionId);
        if (session.writer_mode === 'attached') return;
        const ref = { cwd: dirname(this.h.root), nativeSessionId: session.native_session_id };
        const actor = `agent:${session.agent_id}` as const;
        const id = String(row.id);
        if (!claimMessages(this.h, actor, [id]).length) continue;
        clearTimeout(this.timer);
        await this.turn(actor, session, String(row.thread_id), id, ref);
      }
    } while (this.again && !this.stopped);
  }
  discovery() {
    if (this.running || !this.process?.listModels) return;
    this.discovering ??= this.process.listModels().finally(() => {
      this.discovering = undefined;
    });
    return this.discovering;
  }
  private async prepareProcess(
    ctx: AgentContext,
    choice: ModelChoice,
    warn: (error: unknown) => void,
    subject: string,
  ) {
    const same = this.applied?.model === choice.model && this.applied.effort === choice.effort;
    if (this.process && same) return this.process;
    const previous = this.applied ?? defaultModelChoice;
    const open = async (settings: ModelChoice) => {
      this.permissions ??= new PermissionWait(this.h, this.sessionId, subject);
      this.process = await this.adapter.open({ ...ctx, modelChoice: settings });
      this.applied = this.process.modelWarning ? undefined : settings;
      if (this.process.modelWarning) warn(this.process.modelWarning);
      return this.process;
    };
    try {
      if (!this.process) return await open(choice);
      await this.process.applyModel(choice);
      this.applied = choice;
      return this.process;
    } catch (error) {
      if (this.stopped || (!this.process && !choice.model && !choice.effort && !previous.model && !previous.effort))
        throw error;
      warn(error);
      if (error instanceof ModelRollbackFailure) await this.drop();
      if (this.process) return this.process;
      this.permissions?.close();
      this.permissions = undefined;
      return open(previous);
    }
  }
  private async turn(
    actor: Actor,
    session: Session,
    thread: string,
    id: string,
    ref: { cwd: string; nativeSessionId: string | null },
  ) {
    const agentId = session.agent_id;
    const subject = debugSubject(this.h, undefined, session);
    const info = `${subject} thread=${thread}`;
    debugLog('agent', `一輪開始 ${info}`);
    this.running = true;
    sessionWriter(this.h, this.sessionId, 'managed');
    this.busy(true);
    this.h.pending++;
    let succeeded = false;
    let modelWarning: string | undefined;
    const note = () => {
      if (!modelWarning) return;
      const text = modelWarning;
      modelWarning = undefined;
      agentReply(this.h, `subagent:${agentId}:${SAKKAN_AUTHOR}`, thread, text);
    };
    try {
      const count = () =>
        this.h.db.prepare("SELECT COUNT(*) n FROM messages WHERE thread_id=? AND role='agent'").get(thread)!.n;
      const before = count();
      const input = await turnInput(this.h, thread, id);
      await this.closing;
      await this.discovering?.catch(() => undefined);
      if (this.stopped) throw new AgentFailure('伺服器已停止處理這一輪');
      if (this.process) this.permissions = new PermissionWait(this.h, this.sessionId, subject);
      const proc = await this.prepareProcess(
        {
          ...ref,
          defaultModel: this.defaultModel,
          ...(subject && { debugLabel: `${this.adapter.kind} ${subject}` }),
          mcp: { url: mcpUrl(this.h.id, agentId, this.sessionId), token: this.token },
          onSessionId: (native) => {
            saveNativeSession(this.h, this.sessionId, native);
            this.owner.watch(this.h, this.sessionId);
          },
          onExit: () => this.permissions?.close(),
          ask: (input) => this.permissions?.ask(input) ?? Promise.resolve(null),
        },
        { model: session.model, effort: session.effort },
        (error) => {
          modelWarning = `未能切換模型或思考強度，這一輪沿用原設定：${publicError(error)}`;
        },
        subject,
      );
      if (this.stopped) throw new AgentFailure('伺服器已停止處理這一輪');
      const result = await proc.run(input);
      if (!result.ok) throw new AgentFailure(result.error || 'agent 未完成這一輪');
      const autoReply = before === count();
      note();
      if (autoReply) {
        if (!result.text.trim()) throw new AgentFailure('agent 沒有回傳文字');
        agentReply(this.h, actor, thread, result.text);
      }
      resolveMessages(this.h, actor, [id]);
      succeeded = true;
    } catch (error) {
      debugLog('agent', `一輪出錯 ${info}：${error instanceof Error ? error.message : String(error)}`);
      retainClaim(this.h, actor, id);
      note();
      agentReply(this.h, `subagent:${agentId}:${SAKKAN_AUTHOR}`, thread, publicError(error));
    } finally {
      this.permissions?.close();
      this.permissions = undefined;
      this.h.pending--;
      this.running = false;
      if (getSession(this.h, this.sessionId).writer_mode === 'managed') sessionWriter(this.h, this.sessionId, 'idle');
      this.busy(false);
      debugLog('agent', `一輪結束 ${info} 結果=${succeeded ? '成功' : '失敗'}`);
    }
    if (succeeded) await this.afterTurn();
    else await this.drop();
  }
  private async afterTurn() {
    if (!this.adapter.idleMs || this.stopped) return this.drop();
    this.timer = setTimeout(() => {
      void this.drop()
        .catch((error: unknown) => {
          debugError(error, `未能關閉閒置的 agent 程序 ${debugSubject(this.h, undefined, this.sessionId)}`);
          console.error('未能關閉閒置的 agent 程序');
        })
        .finally(() => {
          if (!this.drain && !this.process) this.release();
        });
    }, this.adapter.idleMs).unref();
  }
  private async drop() {
    clearTimeout(this.timer);
    if (!this.process) return this.closing;
    const proc = this.process;
    this.process = undefined;
    this.closing = proc.close().finally(() => {
      this.closing = undefined;
    });
    return this.closing;
  }
  running = false;
  async stop() {
    this.stopped = true;
    this.permissions?.close();
    await this.drop();
    await this.drain;
  }
}
export class AgentRunner {
  private modelCache = new ModelCache();
  private sessions = new Map<string, SessionRunner>();
  private working = new Map<string, number>();
  private stopped = false;
  readonly terminal: TerminalOwner;
  constructor(
    private works: Catalog,
    private registry: Record<Agent['kind'], AgentAdapter>,
    private token: string,
  ) {
    this.terminal = new TerminalOwner(
      registry,
      works.env.platform,
      token,
      (h, id) => !!this.sessions.get(`${h.id}:${id}`)?.running,
      async (h, id) => {
        const key = `${h.id}:${id}`,
          runner = this.sessions.get(key);
        if (runner) {
          await runner.stop();
          if (this.sessions.get(key) === runner) this.sessions.delete(key);
        }
      },
      (h, id) => this.wake(h, id),
    );
  }
  models(h: WorkHandle, agentId: string) {
    const agent = getAgent(h, agentId);
    return this.modelCache.get(h, agentId, this.registry[agent.kind], async () => {
      for (const row of h.db.prepare('SELECT id FROM sessions WHERE agent_id=?').all(agentId)) {
        const catalog = await this.sessions
          .get(`${h.id}:${String(row.id)}`)
          ?.discovery()
          ?.catch(() => undefined);
        if (catalog) return catalog;
      }
    });
  }
  private status(h: WorkHandle, agent: string, working: boolean) {
    const key = `${h.id}:${agent}`;
    const next = (this.working.get(key) ?? 0) + (working ? 1 : -1);
    if (next) this.working.set(key, next);
    else this.working.delete(key);
    if (next === 0 || (working && next === 1)) setStatus(h, `agent:${agent}`, working ? 'working' : 'idle');
  }
  wake(h: WorkHandle, id: string) {
    if (this.stopped || h.work.archived_at) return;
    const key = `${h.id}:${id}`;
    let runner = this.sessions.get(key);
    if (!runner) {
      const agent = getAgent(h, getSession(h, id).agent_id);
      runner = new SessionRunner(
        h,
        id,
        this.registry[agent.kind],
        this.token,
        this.terminal,
        (w) => this.status(h, agent.id, w),
        () => {
          if (this.sessions.get(key) === runner) this.sessions.delete(key);
        },
        async () => (await this.models(h, agent.id)).current,
      );
      this.sessions.set(key, runner);
    }
    runner.wake();
  }
  recover() {
    for (const work of this.works.list()) {
      const h = this.works.get(work.id);
      for (const row of h.db
        .prepare("SELECT id,writer_mode FROM sessions WHERE native_session_id IS NOT NULL OR writer_mode='managed'")
        .all()) {
        const id = String(row.id);
        if (row.writer_mode === 'managed') sessionWriter(h, id, 'idle');
        this.terminal.watch(h, id);
      }
      for (const row of h.db.prepare(`SELECT DISTINCT t.session_id ${queued}`).all())
        this.wake(h, String(row.session_id));
    }
  }
  async close() {
    this.stopped = true;
    await this.terminal.close();
    await Promise.all([...this.sessions.values()].map((r) => r.stop()));
    this.sessions.clear();
  }
}
