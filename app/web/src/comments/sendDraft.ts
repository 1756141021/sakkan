import { ulid } from 'ulid';
import { newSession, postMessage } from '../api/discussion';
import { select, toast, useSpace } from '../api/workspace';
import type { Drawing } from '../canvas/pen/drawing';
import type { MediaSession } from '../canvas/media/session';
import { captureSelections } from './capture';
import { deletedMark, type Mark } from './model';
import { waitForModelSave } from './modelChoice';
import { editDraft, finishDraft, useComments } from './state';

export async function sendDraft(marks: Mark[], drawing: Drawing, media?: MediaSession | null) {
  const { draft, sending } = useComments.getState();
  if (!draft || !draft.target.agentId || !draft.text.trim() || sending) return;
  const id = draft.workId,
    agent_id = draft.target.agentId;
  const active = () => useSpace.getState().scene?.work.id === id && useComments.getState().draft?.id === draft.id;
  if (!active()) return;
  const live = marks.filter((m) => !deletedMark(m, useSpace.getState().scene!.items));
  if (live.length !== marks.length) {
    editDraft({ marks: live, pending: undefined });
    toast('這張圖已刪除，已移除選區。請確認後再送出。');
    return;
  }
  useComments.setState({ sending: true, menu: false, modelMenu: false });
  try {
    const modelSave = draft.target.sessionId && waitForModelSave(id, draft.target.sessionId);
    if (modelSave) await modelSave;
    if (!active()) return;
    let request = draft.pending;
    if (!request) {
      const selections = await captureSelections(id, marks, drawing, media);
      if (!active()) return;
      const session_id = draft.target.sessionId ?? (await newSession(id, agent_id, draft.modelChoice)).id;
      if (!active()) return;
      editDraft({ target: { agentId: agent_id, sessionId: session_id } });
      const first = marks[0];
      const rect = first?.world_rect_json;
      request = {
        text: draft.text,
        body: {
          client_key: ulid(),
          session_id,
          text: draft.text.trim(),
          selections,
          anchor_x: rect ? rect.x + rect.w : draft.point.x,
          anchor_y: rect?.y ?? draft.point.y,
          ...(first?.item_id ? { anchor_item_id: first.item_id } : {}),
        },
      };
      editDraft({ pending: request });
    }
    await postMessage(id, request.body);
    if (active()) select(null);
    finishDraft(draft, request.text);
  } finally {
    if (active()) useComments.setState({ sending: false });
  }
}
