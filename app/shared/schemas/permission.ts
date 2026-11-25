import { z } from 'zod';
import { id, label, timestamp } from './common.js';

const optionId = z.string().min(1);
export const permissionRequestSchema = z.strictObject({
  id,
  session_id: id,
  kind: z.enum(['tool', 'confirm', 'select']),
  title: label,
  detail: z.string(),
  options_json: z.array(
    z.strictObject({ id: optionId, label: z.string(), role: z.enum(['allow', 'always', 'deny', 'choice']) }),
  ),
  default_option: optionId.nullable(),
  status: z.enum(['pending', 'answered', 'cancelled', 'expired']),
  choice: optionId.nullable(),
  created_at: timestamp,
  answered_at: timestamp.nullable(),
});
export type PermissionRequest = z.infer<typeof permissionRequestSchema>;
export type AskRequest = Pick<PermissionRequest, 'kind' | 'title' | 'detail'> & {
  options: PermissionRequest['options_json'];
  default_option?: string;
  timeout_ms?: number;
  signal?: AbortSignal;
};
