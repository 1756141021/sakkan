import { create } from 'zustand';
import type { Actor, Agent, ResponseOf } from '@sakkan/shared';
import { api } from './client';
import { setDebugReports } from '../debugReport';

type Mode = ResponseOf<'getSettings'>['new_mark'];
export function actorAgent(actor: Actor | null, agents: Agent[]) {
  if (!actor || actor === 'user') return;
  const id = actor.split(':')[1];
  return agents.find((a) => a.id === id);
}
export function historyTitle(name: string, summary: string) {
  return name + (/[a-z0-9]$/i.test(name) ? ' ' : '') + summary;
}
export const useAgentView = create(() => ({
  mode: null as Mode | null,
  historyRevision: 0,
  conflict: null as { work: string; step: string } | null,
  hiddenWork: null as string | null,
}));
export async function loadSettings() {
  const { new_mark, debug } = await api('getSettings', {});
  setDebugReports(debug === true);
  if (useAgentView.getState().mode === null) useAgentView.setState({ mode: new_mark });
}
export async function saveMode(new_mark: Mode) {
  const saved = await api('patchSettings', { body: { new_mark } });
  useAgentView.setState({ mode: saved.new_mark });
}
const storageKey = (id: string) => `sakkan.agentNotes.hidden:${id}`;
export function openAgentView(id: string) {
  let hidden = false;
  try {
    hidden = localStorage.getItem(storageKey(id)) === '1';
  } catch {
    /* Storage is optional. */
  }
  useAgentView.setState({ hiddenWork: hidden ? id : null, conflict: null });
}
export function toggleNotes(id: string) {
  let hidden = useAgentView.getState().hiddenWork !== id;
  try {
    localStorage.setItem(storageKey(id), hidden ? '1' : '0');
  } catch {
    hidden = false;
  }
  useAgentView.setState({ hiddenWork: hidden ? id : null });
}
