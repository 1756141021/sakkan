import type { RequestOf } from '@parallel/shared';
import { api } from './client';

const recentKey = (id: string) => `parallel.lastSession:${id}`;
export const recentSession = (id: string) => localStorage.getItem(recentKey(id));
export const newSession = (id: string, agent_id: string) => api('createSession', { params: { id, agent_id } });
export async function postMessage(id: string, body: RequestOf<'createMessage'>['body']) {
  await api('createMessage', { params: { id }, body });
  localStorage.setItem(recentKey(id), body.session_id);
}
