import type { FastifyInstance } from 'fastify';
import type { Agent } from '@parallel/shared';
import type { AgentRunner } from '../agents/runner.js';
import { terminalFeedback, transcriptEnd } from '../agents/terminal-feedback.js';
import type { Catalog } from '../works/catalog.js';
import { getAgent, saveNativeSession } from '../db/agents.js';
import { fail } from '../works/paths.js';
import { register } from './register.js';

export function terminalRoutes(app: FastifyInstance, works: Catalog, runner: AgentRunner) {
  const locked = new Set<string>();
  async function identify(
    body: { work: string; agent: string; session: string; file?: string | null },
    kind: Agent['kind'],
  ) {
    const h = works.get(body.work);
    if (h.work.archived_at || getAgent(h, body.agent).kind !== kind) fail(404, '找不到終端對話');
    const row =
      h.db
        .prepare('SELECT id FROM sessions WHERE agent_id=? AND native_session_id IN (?,?)')
        .get(body.agent, body.session, body.file ?? null) ?? fail(404, '找不到終端對話');
    const id = String(row.id);
    await runner.terminal.attach(h, id, kind === 'pi');
    if (kind === 'pi' && body.file) saveNativeSession(h, id, body.file);
    return { h, id, key: `${h.id}:${id}` };
  }
  async function settled<T>(key: string, run: () => Promise<T>) {
    if (locked.has(key)) return {};
    locked.add(key);
    try {
      return await run();
    } finally {
      locked.delete(key);
    }
  }
  register(app, 'handoff', ({ params }) => runner.terminal.handoff(works.get(params.id), params.session_id));
  register(app, 'claudeStop', async ({ body }) => {
    const { h, id, key } = await identify(body, 'claude-code');
    return settled(key, async () => {
      const end = await transcriptEnd(body.transcript_path, body.session);
      const input = end && (await terminalFeedback(h, id, end, false));
      return input ? { decision: 'block', reason: input.text } : {};
    });
  });
  register(app, 'piHeartbeat', async ({ body }) => {
    await identify(body, 'pi');
    return {};
  });
  register(app, 'piSettled', async ({ body }) => {
    const { h, id, key } = await identify(body, 'pi');
    return settled(key, async () => ({ input: await terminalFeedback(h, id, body, true) }));
  });
}
