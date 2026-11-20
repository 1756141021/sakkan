import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { getSession } from '../db/agents.js';
import { agentReply } from '../db/discussion.js';
import { claimMessages, resolveMessages } from '../db/feedback.js';
import type { WorkHandle } from '../works/catalog.js';
import { transcriptFile } from '../platform/terminal.js';
import { instructions } from './instructions.js';
import { turnInput } from './input.js';

type TurnEnd = { cursor: string; text: string };
export async function transcriptEnd(path: string, session: string): Promise<TurnEnd | undefined> {
  let result: TurnEnd | undefined;
  const stream = createReadStream(transcriptFile(path, session), { encoding: 'utf8' });
  try {
    for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
      if (!line.trim()) continue;
      const row = JSON.parse(line);
      if (row.type !== 'assistant' || row.isSidechain || row.sessionId !== session || typeof row.uuid !== 'string')
        continue;
      const content = row.message?.content;
      const text =
        typeof content === 'string'
          ? content
          : Array.isArray(content)
            ? content
                .filter((b) => b?.type === 'text' && typeof b.text === 'string')
                .map((b) => b.text)
                .join('\n')
            : '';
      if (text.trim()) result = { cursor: row.uuid, text };
    }
  } finally {
    stream.destroy();
  }
  return result;
}
export async function terminalFeedback(h: WorkHandle, id: string, end: TurnEnd, images: boolean) {
  const { agent_id } = getSession(h, id),
    actor = `agent:${agent_id}` as const;
  const state = h.db.prepare('SELECT * FROM terminal_state WHERE session_id=?').get(id)!;
  if (state.cursor === end.cursor) return;
  const thread = h.db.prepare('SELECT id FROM threads WHERE session_id=?').get(id);
  if (!thread) return;
  const threadId = String(thread.id);
  const count = () =>
    Number(h.db.prepare("SELECT COUNT(*) n FROM messages WHERE thread_id=? AND role='agent'").get(threadId)!.n);
  if (state.message_ids_json) {
    if (count() === state.reply_count) {
      if (!end.text.trim()) return;
      agentReply(h, actor, threadId, end.text);
    }
    resolveMessages(h, actor, JSON.parse(String(state.message_ids_json)) as string[]);
    h.db.prepare('UPDATE terminal_state SET message_ids_json=NULL,reply_count=NULL WHERE session_id=?').run(id);
  }
  const rows = h.db
    .prepare("SELECT id FROM messages WHERE thread_id=? AND role='user' AND status='queued' ORDER BY rowid")
    .all(threadId);
  if (!rows.length) {
    h.db.prepare('UPDATE terminal_state SET cursor=? WHERE session_id=?').run(end.cursor, id);
    return;
  }
  const inputs = await Promise.all(
    rows.map(async (row) => ({ id: String(row.id), input: await turnInput(h, threadId, String(row.id), images) })),
  );
  if (getSession(h, id).writer_mode !== 'attached') return;
  const claimed = claimMessages(
    h,
    actor,
    inputs.map((i) => i.id),
  );
  const batch = inputs.filter((i) => claimed.includes(i.id));
  if (!batch.length) return;
  h.db
    .prepare('UPDATE terminal_state SET message_ids_json=?,reply_count=?,cursor=? WHERE session_id=?')
    .run(JSON.stringify(claimed), count(), end.cursor, id);
  return {
    images: batch.flatMap((i) => i.input.images),
    text: [instructions, ...batch.map((i) => i.input.text)].join('\n\n'),
  };
}
