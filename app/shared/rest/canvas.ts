import { z } from 'zod';
import { seqSchema, eventSchema } from '../events.js';
import { itemSchema } from '../schemas/item.js';
import { validateStrokeData } from '../schemas/stroke.js';
import { endpoint, idRequest, itemPath, itemRequest } from './base.js';

const itemFields = z
  .strictObject(itemSchema.shape)
  .pick({
    x: true,
    y: true,
    w: true,
    h: true,
    rotation: true,
    z: true,
    parent_id: true,
    hidden: true,
    locked: true,
    data_json: true,
  })
  .partial();
const createItem = itemFields.extend({ kind: itemSchema.shape.kind }).superRefine(validateStrokeData);
const patchItem = itemFields
  .extend({ rev: itemSchema.shape.rev, current_version_id: itemSchema.shape.current_version_id.optional() })
  .refine(({ rev, ...changes }) => Object.values(changes).some((value) => value !== undefined));
const seqParam = z.union([seqSchema, z.string().regex(/^\d+$/).transform(Number).pipe(seqSchema)]);
const eventsRequest = idRequest.extend({
  query: z.strictObject({ after: seqParam.optional() }).optional(),
  headers: z.strictObject({ 'last-event-id': seqParam.optional() }).optional(),
});
const historyResult = z.strictObject({ applied: z.boolean(), seq: seqSchema });
export const canvasEndpoints = {
  createItem: endpoint('POST', '/api/works/:id/items', idRequest.extend({ body: createItem }), itemSchema),
  patchItem: {
    ...endpoint('PATCH', itemPath, itemRequest.extend({ body: patchItem }), itemSchema),
    errors: { 409: z.strictObject({ latest: itemSchema }) },
  },
  archiveItem: endpoint('DELETE', itemPath, itemRequest, itemSchema),
  restoreItem: endpoint('POST', `${itemPath}/restore`, itemRequest, itemSchema),
  undo: endpoint('POST', '/api/works/:id/undo', idRequest, historyResult),
  redo: endpoint('POST', '/api/works/:id/redo', idRequest, historyResult),
  // A streamed response validates one SSE data frame at a time.
  events: endpoint('GET', '/api/works/:id/events', eventsRequest, eventSchema),
};
