import { monotonicFactory } from 'ulid';
import { permissionRequestSchema, type AskRequest, type PermissionRequest } from '@sakkan/shared';
import type { WorkHandle } from '../works/catalog.js';
import { fail } from '../works/paths.js';
import { mutation, type Notify } from './events.js';
import { threadSummaries } from './discussion.js';
import { decode, insert, now, update } from './records.js';

const nextId = monotonicFactory();
function publish(
  h: WorkHandle,
  send: Notify,
  type: 'permission.created' | 'permission.updated',
  payload: PermissionRequest,
) {
  send({ type, payload });
  const thread = h.db.prepare('SELECT id FROM threads WHERE session_id=?').get(payload.session_id);
  if (!thread) return;
  const threadId = String(thread.id);
  if (type === 'permission.created') update(h.db, 'threads', threadId, { hidden: false });
  send({ type: 'thread.updated', payload: threadSummaries(h, threadId)[0] });
}
function list(h: WorkHandle, clause: string, ...args: string[]) {
  return h.db
    .prepare(`SELECT * FROM permission_requests ${clause} ORDER BY created_at,id`)
    .all(...args)
    .map((row) => permissionRequestSchema.parse(decode(row)));
}
export const pendingPermissions = (h: WorkHandle) => list(h, "WHERE status='pending'");
export const sessionPermissions = (h: WorkHandle, session: string) => list(h, 'WHERE session_id=?', session);

export function createPermission(
  h: WorkHandle,
  sessionId: string,
  request: AskRequest,
  afterCommit: (id: string) => void,
) {
  const row = permissionRequestSchema.parse({
    id: nextId(),
    session_id: sessionId,
    kind: request.kind,
    title: request.title,
    detail: request.detail,
    options_json: request.options,
    default_option: request.default_option ?? null,
    status: 'pending',
    choice: null,
    created_at: now(),
    answered_at: null,
  });
  mutation(
    h,
    (send) => {
      insert(h.db, 'permission_requests', row);
      publish(h, send, 'permission.created', row);
    },
    () => afterCommit(row.id),
  );
}

function finish(
  h: WorkHandle,
  id: string,
  result: { status: 'answered'; choice: string } | { status: 'cancelled' | 'expired'; choice: null },
) {
  return mutation(h, (send) => {
    const entry = h.db.prepare('SELECT * FROM permission_requests WHERE id=?').get(id) ?? fail(404, '找不到權限詢問');
    const row = permissionRequestSchema.parse(decode(entry));
    if (row.status !== 'pending') {
      if (result.status === 'answered') fail(409, '這個詢問已經結束');
      return row;
    }
    if (result.status === 'answered' && !row.options_json.some((option) => option.id === result.choice))
      fail(400, '選項無效');
    const changes = { ...result, answered_at: now() };
    update(h.db, 'permission_requests', id, changes);
    const updated = { ...row, ...changes };
    publish(h, send, 'permission.updated', updated);
    return updated;
  });
}
export const answerPermission = (h: WorkHandle, id: string, choice: string) =>
  finish(h, id, { status: 'answered', choice });
export const cancelPermission = (h: WorkHandle, id: string, status: 'cancelled' | 'expired') =>
  finish(h, id, { status, choice: null });
export function cancelOrphanPermissions(h: WorkHandle) {
  for (const request of pendingPermissions(h)) cancelPermission(h, request.id, 'cancelled');
}
