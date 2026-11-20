import type { FastifyInstance } from 'fastify';
import type { Catalog } from '../works/catalog.js';
import { agentReply, replyActor, createMessage, patchThread, threadDetail } from '../db/discussion.js';
import { createAgent, createSession, patchAgent } from '../db/agents.js';
import type { AgentRunner } from '../agents/runner.js';
import { register } from './register.js';

export function discussionRoutes(app: FastifyInstance, works: Catalog, runner?: AgentRunner) {
  register(app, 'createMessage', async ({ params, body }) => {
    const h = works.get(params.id);
    const result = await createMessage(h, body);
    if (result.message.status === 'queued') runner?.wake(h, result.thread.session_id);
    return result;
  });
  register(app, 'getThread', ({ params }) => threadDetail(works.get(params.id), params.thread_id));
  register(app, 'patchThread', ({ params, body }) => patchThread(works.get(params.id), params.thread_id, body));
  register(app, 'createAgent', ({ params, body }) => createAgent(works.get(params.id), body));
  register(app, 'patchAgent', ({ params, body }) => patchAgent(works.get(params.id), params.agent_id, body));
  register(app, 'createSession', ({ params }) => createSession(works.get(params.id), params.agent_id));
  register(app, 'agentReply', ({ params, body }) => {
    const h = works.get(params.id);
    return agentReply(h, replyActor(h, params.thread_id, body.author), params.thread_id, body.text);
  });
}
