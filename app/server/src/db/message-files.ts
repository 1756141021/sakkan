import { renameSync, rmSync } from 'node:fs';
import { relative, sep } from 'node:path';
import type { Session, Thread } from '@parallel/shared';
import type { WorkHandle } from '../works/catalog.js';
import { transaction } from './schema.js';
import { update } from './records.js';
import type { PendingFiles } from '../blobs/store.js';

// Runs synchronously after COMMIT and before any event or response is sent. No other
// request can observe a partially published selection or modify the rows being restored.
export function publishMessageFiles(
  h: WorkHandle,
  pending: PendingFiles,
  previousSeq: number,
  session: Session,
  previous: Thread | null,
  threadId: string,
  messageId: string,
) {
  const published = [] as string[];
  try {
    for (const [path, tmp] of pending) {
      renameSync(tmp, path);
      published.push(path);
    }
  } catch (error) {
    transaction(h.db, () => {
      h.db.prepare('DELETE FROM events WHERE seq>?').run(previousSeq);
      h.db.prepare('DELETE FROM selections WHERE message_id=?').run(messageId);
      h.db.prepare('DELETE FROM message_keys WHERE message_id=?').run(messageId);
      h.db.prepare('DELETE FROM messages WHERE id=?').run(messageId);
      if (previous) {
        const { updated_at, anchor_x, anchor_y, anchor_item_id, anchor_u, anchor_v } = previous;
        update(h.db, 'threads', threadId, { updated_at, anchor_x, anchor_y, anchor_item_id, anchor_u, anchor_v });
      } else h.db.prepare('DELETE FROM threads WHERE id=?').run(threadId);
      update(h.db, 'sessions', session.id, { updated_at: session.updated_at, title: session.title });
      const forget = h.db.prepare('DELETE FROM files WHERE rel_path=?');
      for (const path of pending.keys()) forget.run(relative(h.dir, path).split(sep).join('/'));
    });
    for (const path of published) rmSync(path, { force: true });
    throw error;
  }
}
