import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import type { Agent } from '@sakkan/shared';
import { getAgent, getSession, sessionWriter } from '../db/agents.js';
import type { WorkHandle } from '../works/catalog.js';
import { fail } from '../works/paths.js';
import type { AgentAdapter } from './adapter.js';
import { terminalFiles } from './terminal-files.js';
import { debugError, debugLog } from '../debug-log.js';
import { debugSubject } from '../debug-subject.js';

export class TerminalOwner {
  private watching = new Map<string, { h: WorkHandle; id: string }>();
  private timer?: NodeJS.Timeout;
  private scan?: Promise<void>;
  private stopped = false;
  constructor(
    private registry: Record<Agent['kind'], AgentAdapter>,
    private platform: string,
    private token: string,
    private active: (h: WorkHandle, id: string) => boolean,
    private yieldRunner: (h: WorkHandle, id: string) => Promise<void>,
    private resume: (h: WorkHandle, id: string) => void,
  ) {}
  watch(h: WorkHandle, id: string) {
    this.watching.set(`${h.id}:${id}`, { h, id });
    this.timer ??= setInterval(() => {
      this.scan ??= this.poll()
        .catch((error: unknown) => {
          debugError(error, '未能檢查終端狀態');
          console.error('無法檢查終端狀態');
        })
        .finally(() => {
          this.scan = undefined;
        });
    }, 2000).unref();
  }
  private async poll() {
    for (const { h, id } of this.watching.values()) {
      if (this.stopped) return;
      const before = getSession(h, id);
      if (h.work.archived_at || !before.native_session_id) {
        this.watching.delete(`${h.id}:${id}`);
        continue;
      }
      if (await this.occupied(h, id)) await this.yieldRunner(h, id);
      else if (!this.stopped && before.writer_mode === 'attached') this.resume(h, id);
    }
  }
  private state(h: WorkHandle, id: string) {
    return h.db.prepare('SELECT * FROM terminal_state WHERE session_id=?').get(id);
  }
  private info(h: WorkHandle, id: string) {
    const session = getSession(h, id),
      agent = getAgent(h, session.agent_id),
      state = this.state(h, id);
    return {
      agent,
      adapter: this.registry[agent.kind],
      session,
      state,
      ref: {
        cwd: dirname(h.root),
        nativeSessionId: session.native_session_id,
        model: session.model,
        effort: session.effort,
        directory: join(this.platform, 'agents', agent.id),
        fresh: !!state?.provisional,
        heartbeat: Number(state?.heartbeat ?? 0),
      },
    };
  }
  async occupied(h: WorkHandle, id: string) {
    const { session, agent, ref, adapter } = this.info(h, id);
    const found = await adapter.terminalOccupied(ref);
    if (this.stopped) return true;
    const state = this.state(h, id),
      current = getSession(h, id);
    if (found && session.native_session_id === current.native_session_id) {
      this.seen(h, id);
      return true;
    }
    if (Number(state?.deadline) > Date.now() || Number(state?.heartbeat) > ref.heartbeat) return true;
    if (current.writer_mode === 'attached') {
      sessionWriter(h, id, 'idle', state?.provisional ? null : current.native_session_id);
      h.db.prepare('DELETE FROM terminal_state WHERE session_id=?').run(id);
      debugLog('agent', `終端交回 ${debugSubject(h, agent, current)}`);
    }
    return false;
  }
  private seen(h: WorkHandle, id: string, pi = false) {
    const session = getSession(h, id);
    h.db
      .prepare(
        `INSERT INTO terminal_state(session_id,heartbeat) VALUES(?,?) ON CONFLICT(session_id) DO UPDATE SET deadline=0, provisional=0,heartbeat=MAX(heartbeat,excluded.heartbeat) WHERE deadline<>0 OR provisional<>0 OR heartbeat<excluded.heartbeat`,
      )
      .run(id, pi ? Date.now() : 0);
    sessionWriter(h, id, 'attached');
    if (session.writer_mode !== 'attached') debugLog('agent', `終端接手 ${debugSubject(h, undefined, session)}`);
    this.watch(h, id);
  }
  async attach(h: WorkHandle, id: string, pi = false) {
    this.seen(h, id, pi);
    await this.yieldRunner(h, id);
  }
  private async waitForRunner(h: WorkHandle, id: string) {
    const stopped = this.yieldRunner(h, id);
    let timer: NodeJS.Timeout | undefined;
    try {
      const ready = await Promise.race([
        stopped.then(() => true),
        new Promise<false>((r) => {
          timer = setTimeout(() => r(false), 10000);
        }),
      ]);
      if (!ready) {
        // The stopped runner cannot drain messages queued while its child was closing.
        void stopped.then(() => this.resume(h, id)).catch(() => console.error('未能繼續處理排隊的留言'));
        fail(503, 'agent 程序還在收尾，請稍後再交給終端');
      }
    } finally {
      clearTimeout(timer);
    }
  }
  private checkHandoff(h: WorkHandle, id: string) {
    if (h.work.archived_at) fail(409, '作品已封存');
    const info = this.info(h, id);
    if (this.active(h, id) || info.state?.message_ids_json) fail(409, `${info.agent.name} 正在做事，做完再交`);
    return info;
  }
  async handoff(h: WorkHandle, id: string) {
    this.checkHandoff(h, id);
    await this.waitForRunner(h, id);
    const { session, agent, adapter, ref } = this.checkHandoff(h, id);
    ref.fresh ||= !session.native_session_id;
    ref.nativeSessionId ??= randomUUID();
    ref.directory = terminalFiles(this.platform, h.id, agent, this.token);
    const command = adapter.terminalCommand(ref);
    h.db
      .prepare(
        `INSERT INTO terminal_state(session_id,deadline,provisional) VALUES(?,?,?) ON CONFLICT(session_id) DO UPDATE SET deadline=excluded.deadline,provisional=excluded.provisional`,
      )
      .run(id, Date.now() + 600000, Number(ref.fresh));
    sessionWriter(h, id, 'attached', ref.nativeSessionId);
    this.watch(h, id);
    debugLog('agent', `交給終端 ${debugSubject(h, agent, session)}`);
    return { command };
  }
  async close() {
    this.stopped = true;
    clearInterval(this.timer);
    await this.scan;
    this.watching.clear();
  }
}
