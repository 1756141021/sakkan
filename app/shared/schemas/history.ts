import { z } from 'zod';
import { actor, id, timestamp } from './common.js';

export const historyEntrySchema = z.strictObject({
  id,
  work_id: id,
  actor,
  forward_json: z.json(),
  inverse_json: z.json(),
  created_at: timestamp,
});
export type HistoryEntry = z.infer<typeof historyEntrySchema>;
