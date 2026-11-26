import { ulid } from 'ulid';
import { recentSession } from '../api/discussion';
import { create } from 'zustand';
import type { RequestOf, ResponseOf, ModelChoice } from '@sakkan/shared';
import { type Point, type Scene } from '../canvas/geometry';
import { defaultTarget, remainingText, type Mark, type Rect, type Target } from './model';

type Draft = {
  pending?: { text: string; body: RequestOf<'createMessage'>['body'] };
  id: string;
  workId: string;
  point: Point;
  release: Point;
  frame?: Rect;
  outlines: Rect[];
  panel?: Point;
  marks: Mark[];
  target: Target;
  modelChoice?: ModelChoice;
  text: string;
};
type State = {
  draft: Draft | null;
  hidden: boolean;
  drawing: Rect | null;
  picking: boolean;
  menu: boolean;
  modelMenu: boolean;
  threadId: string | null;
  detail: ResponseOf<'getThread'> | null;
  revision: number;
  sending: boolean;
};
const initial: State = {
  draft: null,
  hidden: false,
  drawing: null,
  menu: false,
  modelMenu: false,
  picking: false,
  threadId: null,
  detail: null,
  revision: 0,
  sending: false,
};
export const useComments = create<State>(() => initial);
const workDrafts = new Map<string, Draft>();
export function resetComments() {
  workDrafts.clear();
  useComments.setState(initial);
}
// A successful send can return after the user has switched works.
export function finishDraft(sent: Draft, text: string) {
  const active = useComments.getState().draft;
  const current = active?.id === sent.id ? active : workDrafts.get(sent.workId);
  if (current?.id !== sent.id) return;
  const rest = remainingText(current.text, text);
  const next = rest
    ? {
        ...current,
        id: ulid(),
        text: rest,
        marks: [],
        outlines: [],
        frame: undefined,
        panel: undefined,
        pending: undefined,
      }
    : null;
  if (current === active) useComments.setState({ draft: next, sending: false });
  else if (next) workDrafts.set(sent.workId, next);
  else workDrafts.delete(sent.workId);
}
export function switchCommentWork(id: string) {
  const { draft, picking } = useComments.getState();
  if (draft && !picking) workDrafts.set(draft.workId, draft);
  const restored = workDrafts.get(id) ?? null;
  workDrafts.delete(id);
  useComments.setState({ ...initial, draft: restored, hidden: !!restored });
}
export function beginDraft(
  scene: Scene,
  point: Point,
  incoming: Mark[],
  add: boolean,
  frame?: Rect,
  release: Point = point,
  keepPanel = false,
) {
  const { draft, sending, hidden } = useComments.getState();
  if (sending) return;
  const marks = add && draft ? [...draft.marks] : [];
  for (const mark of incoming)
    if (mark.kind !== 'element' || !marks.some((m) => m.kind === 'element' && m.item_id === mark.item_id))
      marks.push(mark);
  const outlines = add && draft ? [...draft.outlines] : [];
  if (
    frame &&
    (incoming.length > 1 ||
      incoming.some(
        ({ world_rect_json: r }) => r.x !== frame.x || r.y !== frame.y || r.w !== frame.w || r.h !== frame.h,
      ))
  )
    outlines.push(frame);
  const target =
    draft?.target ?? defaultTarget(scene.agents, scene.sessions, scene.threads, recentSession(scene.work.id));
  useComments.setState({
    draft: {
      id: ulid(),
      workId: scene.work.id,
      point,
      release,
      frame,
      outlines,
      panel: !hidden || keepPanel ? draft?.panel : undefined,
      marks,
      target,
      modelChoice: draft?.modelChoice,
      text: draft?.text ?? '',
    },
    picking:
      !draft &&
      !(scene.agents.length === 1 && scene.sessions.filter((s) => s.agent_id === scene.agents[0].id).length <= 1),
    menu: false,
    modelMenu: false,
    hidden: false,
    drawing: null,
  });
}
export function editDraft(
  fields: Partial<Pick<Draft, 'text' | 'target' | 'marks' | 'pending' | 'panel' | 'modelChoice'>>,
) {
  const { draft } = useComments.getState();
  if (!draft) return;
  const changed =
    fields.target &&
    (fields.target.agentId !== draft.target.agentId || fields.target.sessionId !== draft.target.sessionId);
  useComments.setState({
    draft: { ...draft, ...(changed ? { modelChoice: undefined } : {}), ...fields },
    ...(changed ? { modelMenu: false } : {}),
  });
}
export function viewThread(threadId: string | null) {
  useComments.setState({ threadId, hidden: true, menu: false, modelMenu: false, detail: null });
}
export function closeThread(threadId: string) {
  if (useComments.getState().threadId === threadId) useComments.setState({ threadId: null, detail: null });
}
export function escapeComments() {
  const s = useComments.getState();
  if (s.picking) {
    useComments.setState({ picking: false, draft: null });
    return 'draft';
  }
  if (s.modelMenu) useComments.setState({ modelMenu: false });
  else if (s.menu) useComments.setState({ menu: false });
  else if ((!s.hidden && s.draft) || s.drawing) {
    if (!s.sending) useComments.setState({ draft: s.hidden ? s.draft : null, drawing: null });
    return 'draft';
  } else if (s.threadId) useComments.setState({ threadId: null, detail: null });
  else return false;
  return true;
}
