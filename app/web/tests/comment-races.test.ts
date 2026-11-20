import { beforeEach, expect, it, vi } from 'vitest';
import type { CanvasEvent } from '@parallel/shared';
import { api, events } from '../src/api/client';
import { openWork, useSpace } from '../src/api/workspace';
import { beginDraft, editDraft, resetComments, switchCommentWork, useComments } from '../src/comments/state';
import { sendDraft } from '../src/comments/sendDraft';
import { work } from '../src/api/fixtures';
import type { Scene } from '../src/canvas/geometry';
vi.mock('../src/api/client', () => ({ api: vi.fn(), events: vi.fn() }));
vi.mock('../src/comments/capture', () => ({ captureSelections: async () => [] }));
const scene: Scene = { work: work('A'), agents: [], sessions: [], items: [], threads: [], seq: 1 };
function compose(text: string) {
  beginDraft(scene, { x: 0, y: 0 }, [], false);
  editDraft({ text, target: { agentId: 'a', sessionId: 's' } });
}
const drawing = { tiles: [], strokes: new Map() };
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
  resetComments();
  useSpace.setState({ scene });
});
it('keeps text typed while sending the composer', async () => {
  compose('送出');
  const sending = sendDraft([], drawing);
  editDraft({ text: '送出保留' });
  await sending;
  expect(useComments.getState().draft?.text).toBe('保留');
});
it('does not clear a new draft when an old request returns to the same work', async () => {
  compose('舊');
  const result = Promise.withResolvers<never>();
  vi.mocked(api).mockReturnValue(result.promise);
  const sending = sendDraft([], drawing);
  await vi.waitFor(() => expect(api).toHaveBeenCalled());
  resetComments();
  compose('新');
  result.resolve(undefined as never);
  await sending;
  expect(useComments.getState().draft?.text).toBe('新');
});
it('keeps a hidden draft per work but drops a saved draft if its pending send succeeds elsewhere', async () => {
  compose('保留');
  switchCommentWork('B');
  expect(useComments.getState().draft).toBeNull();
  switchCommentWork(scene.work.id);
  expect(useComments.getState()).toMatchObject({ hidden: true, draft: { text: '保留' } });
  const result = Promise.withResolvers<never>();
  vi.mocked(api).mockReturnValue(result.promise);
  const sending = sendDraft([], drawing);
  await vi.waitFor(() => expect(api).toHaveBeenCalled());
  switchCommentWork('B');
  result.resolve(undefined as never);
  await sending;
  switchCommentWork(scene.work.id);
  expect(useComments.getState().draft).toBeNull();
});
it('applies reset snapshot then replays events received during fetch', async () => {
  useSpace.setState({ scene: null });
  vi.mocked(api).mockImplementation(async (k) => (k === 'getWork' ? scene : []) as never);
  await openWork(scene.work.id);
  const receive = vi.mocked(events).mock.calls[0][2];
  const result = Promise.withResolvers<never>();
  vi.mocked(api).mockReturnValue(result.promise);
  receive({ type: 'snapshot.reset', seq: 10, payload: {} });
  receive({ type: 'agent.updated', seq: 11, payload: { id: 'b' } } as CanvasEvent);
  result.resolve({ ...scene, agents: [{ id: 'a' }], seq: 10 } as never);
  await vi.waitFor(() => expect(useSpace.getState().scene?.agents.map((a) => a.id)).toEqual(['a', 'b']));
  receive({ type: 'agent.updated', seq: 10, payload: { id: 'stale' } } as CanvasEvent);
  expect(useSpace.getState().scene?.agents.map((a) => a.id)).toEqual(['a', 'b']);
  expect(useSpace.getState().scene?.seq).toBe(11);
});
it('removes a deleted selection with a notice and does not post a text-only draft', async () => {
  compose('山稜');
  const mark = { kind: 'element' as const, item_id: 'gone', world_rect_json: { x: 0, y: 0, w: 1, h: 1 } };
  editDraft({ marks: [mark] });
  await sendDraft([mark], drawing);
  expect(api).not.toHaveBeenCalled();
  expect(useComments.getState().draft).toMatchObject({ marks: [], text: '山稜' });
  expect(useSpace.getState().notice?.text).toContain('這張圖已刪除');
});
it('a lost response resends the original ULID without consuming later edits', async () => {
  compose('原文');
  vi.mocked(api).mockRejectedValueOnce(Error('network'));
  await expect(sendDraft([], drawing)).rejects.toThrow('network');
  editDraft({ text: '原文後記' });
  await sendDraft([], drawing);
  expect(api).toHaveBeenCalledTimes(2);
  expect(vi.mocked(api).mock.calls[0]).toEqual(vi.mocked(api).mock.calls[1]);
  expect(useComments.getState().draft?.text).toBe('後記');
});
it('ignores storage failures after the server accepts the message', async () => {
  compose('送出');
  vi.stubGlobal('localStorage', {
    setItem() {
      throw Error('quota');
    },
  });
  await expect(sendDraft([], drawing)).resolves.toBeUndefined();
  expect(useComments.getState().draft).toBeNull();
});
