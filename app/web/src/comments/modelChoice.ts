import { defaultModelChoice, type ModelChoice } from '@sakkan/shared';
import { api } from '../api/client';
import type { Scene } from '../canvas/geometry';
import type { Target } from './model';
import { editDraft, useComments } from './state';

const pending = new Map<string, Promise<unknown>>();
const sessionKey = (id: string, sessionId: string) => `${id}:${sessionId}`;
export function waitForModelSave(id: string, sessionId: string) {
  return pending.get(sessionKey(id, sessionId));
}

export function modelChoice(scene: Scene, target: Target, draftChoice?: ModelChoice): ModelChoice {
  if (!target.sessionId) return draftChoice ?? defaultModelChoice;
  const session = scene.sessions.find((s) => s.id === target.sessionId && s.agent_id === target.agentId);
  return { model: session?.model ?? null, effort: session?.effort ?? null };
}
export async function saveModelChoice(id: string, target: Target, choice: ModelChoice) {
  const { draft, sending } = useComments.getState();
  if (
    sending ||
    draft?.workId !== id ||
    draft.target.agentId !== target.agentId ||
    draft.target.sessionId !== target.sessionId
  )
    return;
  if (!target.sessionId) {
    editDraft({ modelChoice: choice });
    return;
  }
  const key = sessionKey(id, target.sessionId);
  const saving = api('patchSessionModel', { params: { id, session_id: target.sessionId }, body: choice });
  pending.set(key, saving);
  try {
    await saving;
  } finally {
    if (pending.get(key) === saving) pending.delete(key);
  }
}
