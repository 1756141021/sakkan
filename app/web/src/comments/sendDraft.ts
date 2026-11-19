import { newSession, postMessage } from '../api/discussion';
import { select, useSpace } from '../api/workspace';
import type { Drawing } from '../canvas/pen/drawing';
import { captureSelections } from './capture';
import type { Mark } from './model';
import { editDraft, useComments } from './state';
export async function sendDraft(marks: Mark[], drawing: Drawing) {
  const { draft, sending } = useComments.getState();
  if (!draft || !draft.target.agentId || !draft.text.trim() || sending) return;
  const id = draft.workId,
    agent_id = draft.target.agentId;
  const active = () => useSpace.getState().scene?.work.id === id;
  useComments.setState({ sending: true, menu: false });
  try {
    const selections = await captureSelections(id, marks, drawing);
    if (!active()) return;
    const session_id = draft.target.sessionId ?? (await newSession(id, agent_id)).id;
    if (!active()) return;
    editDraft({ target: { agentId: agent_id, sessionId: session_id } });
    const first = marks[0]?.world_rect_json;
    await postMessage(id, {
      session_id,
      text: draft.text.trim(),
      selections,
      anchor_x: first ? first.x + first.w : draft.point.x,
      anchor_y: first?.y ?? draft.point.y,
    });
    if (active()) {
      select(null);
      useComments.setState({ draft: null });
    }
  } finally {
    if (active()) useComments.setState({ sending: false });
  }
}
