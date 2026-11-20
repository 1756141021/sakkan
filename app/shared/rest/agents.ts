import { z } from 'zod';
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

const hookBody = z.strictObject({
  work: idRequest.shape.params.shape.id,
  agent: agentSchema.shape.id,
  session: z.string().min(1),
});
const piBody = hookBody.extend({ file: z.string().min(1).nullable() });
export const agentEndpoints = {
  claudeStop: endpoint(
    'POST',
    '/api/agent/hooks/claude-stop',
    emptyRequest.extend({
      body: hookBody.extend({ transcript_path: z.string().min(1), stop_hook_active: z.boolean() }),
    }),
    z.union([z.strictObject({ decision: z.literal('block'), reason: z.string() }), emptyRequest]),
    'bearer',
  ),
  piHeartbeat: endpoint(
    'POST',
    '/api/agent/hooks/pi-heartbeat',
    emptyRequest.extend({ body: piBody }),
    emptyRequest,
    'bearer',
  ),
  piSettled: endpoint(
    'POST',
    '/api/agent/hooks/pi-settled',
    emptyRequest.extend({ body: piBody.extend({ cursor: z.string().min(1), text: z.string() }) }),
    z.strictObject({
      input: z
        .strictObject({ text: z.string(), images: z.array(z.strictObject({ mime: z.string(), base64: z.string() })) })
        .optional(),
    }),
    'bearer',
  ),
  handoff: endpoint(
    'POST',
    '/api/works/:id/sessions/:session_id/handoff',
    idRequest.extend({ params: idRequest.shape.params.extend({ session_id: sessionSchema.shape.id }) }),
    z.strictObject({ command: z.string().min(1) }),
  ),
  createAgent: endpoint('POST', agentsPath, idRequest.extend({ body: createBody }), agentSchema),
  patchAgent: endpoint('PATCH', agentPath, agentRequest.extend({ body: patchBody }), agentSchema),
  createSession: endpoint(
    'POST',
    `${agentPath}/sessions`,
    agentRequest.extend({ body: emptyRequest.optional() }),
    sessionSchema,
  ),
};
