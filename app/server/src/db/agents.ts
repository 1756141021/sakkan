import { ulid } from 'ulid';
import { agentSchema, sessionSchema, type RequestOf } from '@parallel/shared';
import type { WorkHandle } from '../works/catalog.js';
import { fail } from '../works/paths.js';
import { mutation } from './events.js';
import { insert, now, update } from './records.js';

export const defaultSessionTitle = '新的 session';
function getAgent(h: WorkHandle, id: string) {
  const row = h.db.prepare('SELECT * FROM agents WHERE id=?').get(id) ?? fail(404, '找不到 agent');
  return agentSchema.parse({ ...row, work_id: h.id });
}
export function getSession(h: WorkHandle, id: string) {
  return sessionSchema.parse(h.db.prepare('SELECT * FROM sessions WHERE id=?').get(id) ?? fail(404, '找不到 session'));
}
export function createAgent(h: WorkHandle, fields: RequestOf<'createAgent'>['body']) {
  return mutation(h, (notify) => {
    const agent = agentSchema.parse({
      ...fields,
      id: ulid(),
      work_id: h.id,
      permission: 'edit',
      model: null,
      avatar_blob: null,
      created_at: now(),
    });
    insert(h.db, 'agents', agent);
    notify({ type: 'agent.updated', payload: agent });
    return agent;
  });
}
export function patchAgent(h: WorkHandle, id: string, changes: RequestOf<'patchAgent'>['body']) {
  return mutation(h, (notify) => {
    const agent = { ...getAgent(h, id), ...changes };
    update(h.db, 'agents', id, changes);
    notify({ type: 'agent.updated', payload: agent });
    return agent;
  });
}
export function createSession(h: WorkHandle, agentId: string) {
  return mutation(h, (notify) => {
    getAgent(h, agentId);
    const time = now();
    const session = sessionSchema.parse({
      id: ulid(),
      agent_id: agentId,
      native_session_id: null,
      title: defaultSessionTitle,
      writer_mode: 'idle',
      lease_id: null,
      created_at: time,
      updated_at: time,
    });
    insert(h.db, 'sessions', session);
    notify({ type: 'session.updated', payload: session });
    return session;
  });
}
