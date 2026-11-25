import type { Actor } from '@parallel/shared';
import type { WorkHandle } from '../works/catalog.js';
import { fail } from '../works/paths.js';
import { authorize } from './permissions.js';
import { mutation } from './events.js';
import { threadSummaries } from './discussion.js';
import { now, update } from './records.js';
function setMessages(h: WorkHandle, actor: Actor, ids: string[], status: 'claimed' | 'resolved', restoreClaim = false) {
  const agent = authorize(h, actor, 'discussion') ?? fail(400, '請提供 agent');
  return mutation(h, (notify) => {
    const threads = new Set<string>(),
      updated: string[] = [];
    for (const id of new Set(ids)) {
      const row =
        h.db
          .prepare(
            `SELECT m.status,m.role,m.thread_id,m.claimed_at,s.agent_id FROM messages m JOIN threads t ON t.id=m.thread_id JOIN sessions s ON s.id=t.session_id WHERE m.id=?`,
          )
          .get(id) ?? fail(404, '找不到留言');
      if (row.agent_id !== agent.id) fail(403, '這則留言屬於其他 agent');
      if (row.role !== 'user') fail(400, '只能更新妹妹的留言');
      if (
        row.status === 'skipped' ||
        row.status === status ||
        (status === 'claimed' && !restoreClaim && row.status !== 'queued')
      )
        continue;
      const firstClaim = !restoreClaim && status === 'claimed' && row.claimed_at === null;
      update(h.db, 'messages', id, { status, ...(firstClaim ? { claimed_at: now() } : {}) });
      updated.push(id);
      notify({ type: 'message.status', payload: { id, status } });
      threads.add(String(row.thread_id));
    }
    for (const id of threads) notify({ type: 'thread.updated', payload: threadSummaries(h, id)[0] });
    return updated;
  });
}
export const claimMessages = (h: WorkHandle, actor: Actor, ids: string[]) => setMessages(h, actor, ids, 'claimed');
// A tool may have resolved this message before the managed turn subsequently failed.
export const retainClaim = (h: WorkHandle, actor: Actor, id: string) => setMessages(h, actor, [id], 'claimed', true);
export const resolveMessages = (h: WorkHandle, actor: Actor, ids: string[]) => setMessages(h, actor, ids, 'resolved');
