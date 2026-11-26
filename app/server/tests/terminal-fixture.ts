import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, vi } from 'vitest';
import { ulid } from 'ulid';
import type { Agent, RequestOf } from '@sakkan/shared';
import { host, type TestEnv } from './fixture.js';
import { conversation } from './discussion-fixture.js';
import { createServer } from '../src/http/app.js';
import { adapters } from '../src/agents/registry.js';
import type { AgentContext, AgentResult } from '../src/agents/adapter.js';
import { getSession } from '../src/db/agents.js';

export async function terminalFixture(f: TestEnv, kind: Agent['kind']) {
  const { id, agent, session, body } = await conversation(f, kind);
  await f.app.close();
  const config = join(f.dir, 'claude');
  vi.stubEnv('CLAUDE_CONFIG_DIR', config);
  let finish: (r: AgentResult) => void = () => {};
  const close = vi.fn(async () => finish({ ok: false, text: '' }));
  const open = vi.fn(async (ctx: AgentContext) => {
    ctx.onSessionId(ctx.nativeSessionId ?? randomUUID());
    return {
      nativeSessionId: ctx.nativeSessionId,
      applyModel: async () => {},
      run: () =>
        new Promise<AgentResult>((r) => {
          finish = r;
        }),
      interrupt: async () => {},
      close,
    };
  });
  const s = await createServer(f.env, { adapters: { ...adapters, [kind]: { ...adapters[kind], open } } });
  s.recoverQueued();
  const h = s.works.get(id);
  const tokenPath = join(f.env.platform, 'token');
  const inject = (url: string, payload?: object, agentAuth = false) =>
    s.app.inject({
      method: 'POST',
      url,
      headers: {
        host,
        ...(agentAuth
          ? { authorization: `Bearer ${readFileSync(tokenPath, 'utf8')}` }
          : { cookie: `sakkan=${f.cookie}` }),
      },
      payload,
    });
  return {
    id,
    agent,
    config,
    h,
    tokenPath,
    session,
    open,
    close,
    app: s.app,
    inject,
    done: () => finish({ ok: true, text: '畫布結果' }),
    state: () => getSession(h, session.id),
    messages: () => h.db.prepare('SELECT text,status FROM messages ORDER BY rowid').all(),
    handoff: () => inject(`/api/works/${id}/sessions/${session.id}/handoff`),
    async send(text: string, selections: RequestOf<'createMessage'>['body']['selections'] = []) {
      const r = await inject(`/api/works/${id}/messages`, { ...body, client_key: ulid(), text, selections });
      expect(r.statusCode).toBe(200);
      return r.json();
    },
    async stop() {
      await s.app.close();
      vi.unstubAllEnvs();
    },
  };
}
