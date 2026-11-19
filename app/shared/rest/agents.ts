import { agentSchema, sessionSchema } from '../schemas/work.js';
import { emptyRequest, endpoint, idRequest } from './base.js';

const agentsPath = '/api/works/:id/agents';
const agentPath = `${agentsPath}/:agent_id` as const;
const agentRequest = idRequest.extend({ params: idRequest.shape.params.extend({ agent_id: agentSchema.shape.id }) });
const createBody = agentSchema.pick({ kind: true, name: true });
const patchBody = agentSchema
  .pick({ name: true, permission: true })
  .partial()
  .refine((body) => body.name !== undefined || body.permission !== undefined, 'Provide a name or permission');

export const agentEndpoints = {
  createAgent: endpoint('POST', agentsPath, idRequest.extend({ body: createBody }), agentSchema),
  patchAgent: endpoint('PATCH', agentPath, agentRequest.extend({ body: patchBody }), agentSchema),
  createSession: endpoint(
    'POST',
    `${agentPath}/sessions`,
    agentRequest.extend({ body: emptyRequest.optional() }),
    sessionSchema,
  ),
};
