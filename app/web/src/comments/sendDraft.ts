import { ulid } from 'ulid';
import { newSession, postMessage } from '../api/discussion';
import { select, toast, useSpace } from '../api/workspace';
import type { Drawing } from '../canvas/pen/drawing';
import { captureSelections } from './capture';
import { deletedMark, remainingText, type Mark } from './model';
import { editDraft, useComments } from './state';

export async function sendDraft(marks: Mark[], drawing: Drawing) {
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
  useComments.setState({ sending: true, menu: false });
  try {
    let request = draft.pending;
    if (!request) {
      const selections = await captureSelections(id, marks, drawing);
      if (!active()) return;
      const session_id = draft.target.sessionId ?? (await newSession(id, agent_id)).id;
      if (!active()) return;
      editDraft({ target: { agentId: agent_id, sessionId: session_id } });
      const first = marks[0]?.world_rect_json;
      request = {
        text: draft.text,
        body: {
          client_key: ulid(),
          session_id,
          text: draft.text.trim(),
          selections,
          anchor_x: first ? first.x + first.w : draft.point.x,
          anchor_y: first?.y ?? draft.point.y,
        },
      };
      editDraft({ pending: request });
    }
    await postMessage(id, request.body);
    if (active()) {
      const current = useComments.getState().draft!;
      const text = remainingText(current.text, request.text);
      select(null);
      useComments.setState({
        draft: text ? { ...current, id: ulid(), text, marks: [], pending: undefined } : null,
        sending: false,
      });
    }
  } finally {
    if (active()) useComments.setState({ sending: false });
  }
}
