import { ulid } from 'ulid';
import { recentSession } from '../api/discussion';
import { create } from 'zustand';
import type { RequestOf, ResponseOf } from '@parallel/shared';
import { type Point, type Scene } from '../canvas/geometry';
import { defaultTarget, type Mark, type Rect, type Target } from './model';

type Draft = {
  pending?: { text: string; body: RequestOf<'createMessage'>['body'] };
  id: string;
  workId: string;
  point: Point;
  marks: Mark[];
  target: Target;
  text: string;
};
type State = {
  draft: Draft | null;
  drawing: Rect | null;
  menu: boolean;
  threadId: string | null;
  detail: ResponseOf<'getThread'> | null;
  revision: number;
  sending: boolean;
};
const initial: State = {
  draft: null,
  drawing: null,
  menu: false,
  threadId: null,
  detail: null,
  revision: 0,
  sending: false,
};
export const useComments = create<State>(() => initial);
export const resetComments = () => useComments.setState(initial);
export function beginDraft(scene: Scene, point: Point, mark: Mark | null, add: boolean) {
  const { draft, sending } = useComments.getState();
  if (sending) return;
  const marks = add && draft ? [...draft.marks] : [];
  if (mark) marks.push(mark);
  const target =
    draft?.target ?? defaultTarget(scene.agents, scene.sessions, scene.threads, recentSession(scene.work.id));
  useComments.setState({
    draft: { id: ulid(), workId: scene.work.id, point, marks, target, text: draft?.text ?? '' },
    menu: false,
    drawing: null,
  });
}
export function editDraft(fields: Partial<Pick<Draft, 'text' | 'target' | 'marks' | 'pending'>>) {
  const { draft } = useComments.getState();
  if (draft) useComments.setState({ draft: { ...draft, ...fields } });
}
export function escapeComments() {
  const s = useComments.getState();
  if (s.menu) useComments.setState({ menu: false });
  else if (s.draft || s.drawing) {
    if (!s.sending) useComments.setState({ draft: null, drawing: null });
    return 'draft';
  } else if (s.threadId) useComments.setState({ threadId: null, detail: null });
  else return false;
  return true;
}
