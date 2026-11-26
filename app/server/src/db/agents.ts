import { ulid } from 'ulid';
import {
  DEFAULT_SESSION_TITLE,
  agentSchema,
  defaultModelChoice,
  sessionSchema,
  type ModelChoice,
  type RequestOf,
} from '@sakkan/shared';
import type { WorkHandle } from '../works/catalog.js';
import { fail } from '../works/paths.js';
import { mutation } from './events.js';
import { insert, now, update } from './records.js';

export function getAgent(h: WorkHandle, id: string) {
  const row = h.db.prepare('SELECT * FROM agents WHERE id=?').get(id) ?? fail(404, '找不到 agent');
  return agentSchema.parse({ ...row, work_id: h.id });
}
export function getSession(h: WorkHandle, id: string) {
  return sessionSchema.parse(h.db.prepare('SELECT * FROM sessions WHERE id=?').get(id) ?? fail(404, '找不到 session'));
}
export function saveNativeSession(h: WorkHandle, id: string, native: string) {
  if (getSession(h, id).native_session_id === native) return;
  mutation(h, (notify) => {
    update(h.db, 'sessions', id, { native_session_id: native, updated_at: now() });
    notify({ type: 'session.updated', payload: getSession(h, id) });
  });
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
export function sessionWriter(
  h: WorkHandle,
  id: string,
  mode: 'attached' | 'idle' | 'managed',
  native = getSession(h, id).native_session_id,
) {
  const session = getSession(h, id);
  if (session.writer_mode === mode && session.native_session_id === native) return;
  mutation(h, (notify) => {
    update(h.db, 'sessions', id, { writer_mode: mode, native_session_id: native, updated_at: now() });
    notify({ type: 'session.updated', payload: getSession(h, id) });
  });
}
export function patchSessionModel(h: WorkHandle, id: string, choice: ModelChoice) {
  const session = getSession(h, id);
  if (session.model === choice.model && session.effort === choice.effort) return session;
  return mutation(h, (notify) => {
    update(h.db, 'sessions', id, choice);
    const changed = getSession(h, id);
    notify({ type: 'session.updated', payload: changed });
    return changed;
  });
}
export function createSession(h: WorkHandle, agentId: string, choice?: Partial<ModelChoice>) {
  return mutation(h, (notify) => {
    getAgent(h, agentId);
    const time = now();
    const session = sessionSchema.parse({
      ...defaultModelChoice,
      ...choice,
      id: ulid(),
      agent_id: agentId,
      native_session_id: null,
      title: DEFAULT_SESSION_TITLE,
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
