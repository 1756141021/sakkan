import { expect, it, vi } from 'vitest';
import type { ThreadSummary } from '@parallel/shared';
import { postMessage } from '../src/api/discussion';
vi.mock('../src/api/discussion', () => ({ postMessage: vi.fn() }));
import * as state from '../src/comments/state';
import { useReplies, setReplyText, sendReply } from '../src/comments/replyDraft';
it('keeps unsent replies per session through close, Escape and work changes', () => {
  setReplyText('a', '第一串');
  setReplyText('b', '第二串');
  state.viewThread('one');
  state.viewThread(null);
  state.viewThread('two');
  state.escapeComments();
  state.switchCommentWork('another');
  expect(useReplies.getState().a.text).toBe('第一串');
  expect(useReplies.getState().b.text).toBe('第二串');
});
it('sends a reply with its current world anchor and item binding', async () => {
  const t = {
    work_id: 'work',
    session_id: 'positioned',
    anchor_x: 80,
    anchor_y: -20,
    anchor_item_id: 'item',
  } as ThreadSummary;
  setReplyText(t.session_id, '回覆');
  await sendReply(t);
  expect(postMessage).toHaveBeenLastCalledWith(
    t.work_id,
    expect.objectContaining({
      anchor_x: t.anchor_x,
      anchor_y: t.anchor_y,
      anchor_item_id: t.anchor_item_id,
      session_id: t.session_id,
      selections: [],
    }),
  );
  vi.mocked(postMessage).mockClear();
});
it('clears only the acknowledged reply, including after the card closes, and keeps later typing on retry', async () => {
  const t = { session_id: 's' } as ThreadSummary;
  setReplyText('other', '其他串');
  setReplyText('s', '回覆');
  vi.mocked(postMessage).mockRejectedValueOnce(Error('offline'));
  await expect(sendReply(t)).rejects.toThrow('offline');
  expect(useReplies.getState().s.text).toBe('回覆');
  const wait = Promise.withResolvers<void>();
  vi.mocked(postMessage).mockReturnValueOnce(wait.promise);
  const send = sendReply(t);
  state.viewThread(null);
  setReplyText('s', '回覆後記');
  wait.resolve();
  await send;
  expect(vi.mocked(postMessage).mock.calls[1]).toEqual(vi.mocked(postMessage).mock.calls[0]);
  expect(useReplies.getState().s.text).toBe('後記');
  await sendReply(t);
  expect(useReplies.getState().s).toBeUndefined();
  expect(useReplies.getState().other.text).toBe('其他串');
});
