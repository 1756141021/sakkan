import { agentStatusSchema, type Actor, type Item, type ResponseOf } from '@parallel/shared';
import type { WorkHandle } from '../works/catalog.js';
import { mutation } from './events.js';
import { getItem, update } from './records.js';
import { fail } from '../works/paths.js';
import { authorize } from './permissions.js';

const grace = 5000;
class Presence {
  expires = new Map<string, number>();
  offlineSince?: number;
  prune(time: number) {
    for (const [id, expiry] of this.expires)
      if (expiry <= time || (this.offlineSince !== undefined && time >= this.offlineSince + grace))
        this.expires.delete(id);
  }
}
const presence = new WeakMap<WorkHandle, Presence>();
function current(h: WorkHandle) {
  let state = presence.get(h);
  if (!state) presence.set(h, (state = new Presence()));
  state.prune(Date.now());
  return state;
}
export function presenceConnection(h: WorkHandle) {
  const state = current(h);
  state.offlineSince = h.listeners.size ? undefined : Date.now();
}
export function putPresence(h: WorkHandle, ids: string[]) {
  const state = current(h),
    time = Date.now();
  if (!h.listeners.size) state.offlineSince ??= time;
  for (const id of ids) getItem(h.db, h.id, id);
  for (const id of ids) state.expires.set(id, time + grace);
  return { ok: true };
}
export function operating(h: WorkHandle, id: string) {
  const state = presence.get(h),
    time = Date.now();
  if (!state || (state.offlineSince !== undefined && time >= state.offlineSince + grace)) return false;
  return (state.expires.get(id) ?? 0) > time;
}
export function markSeen(h: WorkHandle, ids: string[]) {
  return mutation(h, (notify) => {
    for (const id of new Set(ids)) {
      const item = getItem(h.db, h.id, id);
      if (item.new_by === null) continue;
      const cleared: Pick<Item, 'new_at' | 'new_by'> = { new_at: null, new_by: null };
      update(h.db, 'items', id, cleared);
      notify({ type: 'item.updated', payload: { ...item, ...cleared } });
    }
    return { ok: true };
  });
}
type Status = Extract<ResponseOf<'events'>, { type: 'agent.status' }>['payload'];
const statuses = new WeakMap<WorkHandle, Map<string, Status>>();
export function setStatus(h: WorkHandle, actor: Actor, state: Status['state'], text?: string) {
  const agent = authorize(h, actor, 'discussion');
  if (!agent) fail(400, '請提供 agent');
  const validated = agentStatusSchema.safeParse({ agent_id: agent.id, state, text });
  if (!validated.success) fail(400, 'agent 狀態無效');
  const status = validated.data;
  const map = statuses.get(h) ?? new Map<string, Status>();
  mutation(
    h,
    (notify) => notify({ type: 'agent.status', payload: status }),
    () => {
      if (state === 'idle') map.delete(agent.id);
      else map.set(agent.id, status);
      statuses.set(h, map);
    },
  );
  return status;
}
export const agentBusy = (h: WorkHandle) => !!statuses.get(h)?.size;
