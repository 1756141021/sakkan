import { HOST, API_PORT } from '@sakkan/shared';
import { installedAgentDiscovery } from '../agents/installed.js';
import { agentMcpPath } from '../mcp/route.js';
import { externalPrompt } from '../mcp/instructions.js';
import type { FastifyInstance } from 'fastify';
import type { Catalog } from '../works/catalog.js';
import { agentReply, replyActor, createMessage, retryMessage, patchThread, threadDetail } from '../db/discussion.js';
import { pendingExternal, createAgent, createSession, patchAgent, patchSessionModel } from '../db/agents.js';
import { fail } from '../works/paths.js';
import type { AgentRunner } from '../agents/runner.js';
import { register } from './register.js';

export function discussionRoutes(app: FastifyInstance, works: Catalog, token: string, runner?: AgentRunner) {
  register(app, 'installedAgents', installedAgentDiscovery());
  register(app, 'externalPrompt', ({ params }, reply) => {
    const h = works.get(params.id),
      agent = pendingExternal(h);
    const address = app.server.address();
    const port = address && typeof address === 'object' ? address.port : API_PORT;
    reply.header('Cache-Control', 'no-store');
    return { agent, prompt: externalPrompt(`http://${HOST}:${port}${agentMcpPath(h.id, agent.id)}`, token) };
  });
  register(app, 'createMessage', async ({ params, body }) => {
    const h = works.get(params.id);
    const result = await createMessage(h, body);
    if (result.message.status === 'queued') runner?.wake(h, result.thread.session_id);
    return result;
  });
  register(app, 'retryMessage', ({ params }) => {
    const h = works.get(params.id);
    const message = retryMessage(h, params.message_id);
    if (message.status === 'queued')
      runner?.wake(
        h,
        String(h.db.prepare('SELECT session_id FROM threads WHERE id=?').get(message.thread_id)!.session_id),
      );
    return message;
  });
  register(app, 'getThread', ({ params }) => threadDetail(works.get(params.id), params.thread_id));
  register(app, 'patchThread', ({ params, body }) => patchThread(works.get(params.id), params.thread_id, body));
  register(app, 'createAgent', ({ params, body }) => createAgent(works.get(params.id), body));
  register(app, 'patchAgent', ({ params, body }) => patchAgent(works.get(params.id), params.agent_id, body));
  register(app, 'getAgentModels', ({ params }) => {
    const h = works.get(params.id);
    if (!runner) fail(503, '伺服器沒啟用 agent');
    return runner.models(h, params.agent_id);
  });
  register(app, 'patchSessionModel', ({ params, body }) =>
    patchSessionModel(works.get(params.id), params.session_id, body),
  );
  register(app, 'createSession', ({ params, body }) => createSession(works.get(params.id), params.agent_id, body));
  register(app, 'agentReply', ({ params, body }) => {
    const h = works.get(params.id);
    return agentReply(h, replyActor(h, params.thread_id, body.author), params.thread_id, body.text);
  });
}
