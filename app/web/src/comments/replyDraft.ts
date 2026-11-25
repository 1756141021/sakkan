import { create } from 'zustand';
import { ulid } from 'ulid';
import type { ThreadSummary } from '@parallel/shared';
import { postMessage } from '../api/discussion';
import { remainingText } from './model';

type Reply = { text: string; busy: boolean; pending?: { key: string; text: string } };
const empty: Reply = { text: '', busy: false };
export const useReplies = create<Record<string, Reply>>(() => ({}));
function update(id: string, fields: Partial<Reply>) {
  useReplies.setState((state) => ({ [id]: { ...empty, ...state[id], ...fields } }));
}
export function setReplyText(id: string, text: string) {
  update(id, { text });
}
export async function sendReply(t: ThreadSummary) {
  const id = t.session_id,
    current = useReplies.getState()[id];
  if (!current?.text.trim() || current.busy) return;
  const pending = current.pending ?? { key: ulid(), text: current.text };
  update(id, { busy: true, pending });
  try {
    await postMessage(t.work_id, {
      client_key: pending.key,
      text: pending.text.trim(),
      selections: [],
      session_id: id,
      anchor_x: t.anchor_x,
      anchor_y: t.anchor_y,
      ...(t.anchor_item_id ? { anchor_item_id: t.anchor_item_id } : {}),
    });
    const rest = remainingText(useReplies.getState()[id].text, pending.text);
    if (rest) update(id, { text: rest, pending: undefined });
    else {
      const next = { ...useReplies.getState() };
      delete next[id];
      useReplies.setState(next, true);
    }
  } finally {
    if (useReplies.getState()[id]) update(id, { busy: false });
  }
}
