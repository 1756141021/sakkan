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
export type DisplaySettings = Required<Pick<ResponseOf<'getSettings'>, 'ui_scale' | 'bubble_scale' | 'placement'>>;
const displayDefaults: DisplaySettings = { ui_scale: 100, bubble_scale: 100, placement: 'left' };
export const useDisplay = create<DisplaySettings>(() => displayDefaults);
let displayRevision = 0;
function applyDisplay({ ui_scale = 100, bubble_scale = 100, placement = 'left' }: ResponseOf<'getSettings'>) {
  useDisplay.setState({ ui_scale, bubble_scale, placement });
}
export async function saveDisplay(patch: Partial<DisplaySettings>) {
  const saved = await api('patchSettings', { body: patch });
  ++displayRevision;
  applyDisplay(saved);
}
export async function loadSettings() {
  const revision = displayRevision;
  const settings = await api('getSettings', {});
  if (revision === displayRevision) applyDisplay(settings);
  setDebugReports(settings.debug === true);
  if (useAgentView.getState().mode === null) useAgentView.setState({ mode: settings.new_mark });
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
