import { rmSync } from 'node:fs';
import { ulid } from 'ulid';
import {
  DEFAULT_SESSION_TITLE,
  MESSAGE_PREVIEW_LENGTH,
  titleOf,
  messageSchema,
  selectionSchema,
  threadSchema,
  threadSummarySchema,
  type Actor,
  type Message,
  type RequestOf,
  type Thread,
} from '@sakkan/shared';
import type { WorkHandle } from '../works/catalog.js';
import { fail } from '../works/paths.js';
import { authorize } from './permissions.js';
import { sessionPermissions } from './permissions-ask.js';
import { getSession } from './agents.js';
import { publishMessageFiles } from './message-files.js';
import { latest, mutation, type Notify } from './events.js';
import { decode, getItem, insert, now, update } from './records.js';
import { absoluteRefs, prepareScreenshots, saveSelections } from './selections.js';
import { itemAnchor } from './thread-anchors.js';

function getThread(h: WorkHandle, id: string) {
  const row = h.db.prepare('SELECT * FROM threads WHERE id=?').get(id) ?? fail(404, '找不到留言串');
  return threadSchema.parse({ ...decode(row), work_id: h.id });
}
export function claimedThread(h: WorkHandle, agentId: string, sessionId: string) {
  const row = h.db
    .prepare(
      `SELECT t.id FROM threads t JOIN sessions s ON s.id=t.session_id JOIN messages m ON m.thread_id=t.id
      WHERE s.id=? AND s.agent_id=? AND m.role='user' AND m.status='claimed'
      ORDER BY m.claimed_at DESC, m.id DESC LIMIT 1`,
    )
    .get(sessionId, agentId);
  return row ? getThread(h, String(row.id)) : undefined;
}
export function threadDetail(h: WorkHandle, id: string, messageId?: string) {
  const thread = getThread(h, id);
  const selections = h.db
    .prepare(
      `SELECT s.*,v.num version_num FROM selections s LEFT JOIN versions v ON v.id=s.version_id JOIN messages m ON m.id=s.message_id WHERE m.thread_id=? ${messageId ? 'AND m.id=?' : ''} ORDER BY s.rowid`,
    )
    .all(id, ...(messageId ? [messageId] : []));
  const byMessage = new Map<string, ReturnType<typeof selectionSchema.parse>[]>();
  for (const row of selections) {
    const fields = decode(row);
    if (fields.item_id && fields.item_title === null)
      fields.item_title = titleOf(getItem(h.db, h.id, String(fields.item_id)));
    const selection = absoluteRefs(h, selectionSchema.parse(fields));
    const group = byMessage.get(selection.message_id) ?? [];
    group.push(selection);
    byMessage.set(selection.message_id, group);
  }
  const messages = h.db
    .prepare(`SELECT * FROM messages WHERE thread_id=? ${messageId ? 'AND id=?' : ''} ORDER BY rowid`)
    .all(id, ...(messageId ? [messageId] : []))
    .map((row) => {
      const message = messageSchema.parse(row);
      return { message, selections: byMessage.get(message.id) ?? [] };
    });
  const archived_items = h.db
    .prepare(
      `SELECT DISTINCT i.id,i.x,i.y,i.w,i.h,i.rotation
    FROM messages m JOIN selections s ON s.message_id=m.id JOIN items i ON i.id=s.item_id
    WHERE m.thread_id=? AND i.archived_at IS NOT NULL`,
    )
    .all(id);
  return { thread, messages, archived_items, permissions: sessionPermissions(h, thread.session_id) };
}
export function threadSummaries(h: WorkHandle, id?: string) {
  return h.db
    .prepare(
      `SELECT t.*,s.agent_id,
        json_object('role',m.role,'text',substr(m.text,1,${MESSAGE_PREVIEW_LENGTH}),'created_at',m.created_at) last_message_json,
        (SELECT MAX(created_at) FROM messages WHERE thread_id=t.id AND role='user') last_user_message_at,
        CASE WHEN EXISTS(SELECT 1 FROM permission_requests p WHERE p.session_id=t.session_id AND p.status='pending') THEN 'asking'
             WHEN m.role='agent' THEN 'replied' WHEN m.status='claimed' THEN 'working' WHEN m.status='skipped' THEN 'skipped' ELSE 'waiting' END state,
        m.claimed_at
    FROM threads t JOIN sessions s ON s.id=t.session_id JOIN messages m ON m.rowid=(
      SELECT rowid FROM messages WHERE thread_id=t.id ORDER BY rowid DESC LIMIT 1) ${id ? 'WHERE t.id=?' : ''} ORDER BY t.rowid`,
    )
    .all(...(id ? [id] : []))
    .map((row) => {
      const { last_message_json: last_message, claimed_at, ...fields } = decode(row);
      return threadSummarySchema.parse({
        ...fields,
        work_id: h.id,
        last_message,
        working_since: fields.state === 'working' ? claimed_at : null,
      });
    });
}
export function patchThread(h: WorkHandle, id: string, fields: RequestOf<'patchThread'>['body']) {
  return mutation(h, (notify) => {
    const previous = getThread(h, id);
    const binding =
      fields.anchor_x === undefined && fields.anchor_y === undefined
        ? null
        : itemAnchor(h, { ...previous, ...fields }, previous.anchor_item_id);
    update(h.db, 'threads', id, { ...fields, ...binding, updated_at: now() });
    const thread = getThread(h, id);
    notify({ type: 'thread.updated', payload: threadSummaries(h, id)[0] });
    return thread;
  });
}
function recordMessage(h: WorkHandle, thread: Thread, message: Message, notify: Notify, rename = false) {
  insert(h.db, 'messages', message);
  update(h.db, 'sessions', thread.session_id, {
    updated_at: message.created_at,
    ...(rename ? { title: Array.from(message.text).slice(0, 16).join('') } : {}),
  });
  notify({ type: 'session.updated', payload: getSession(h, thread.session_id) });
  notify({ type: 'thread.updated', payload: threadSummaries(h, thread.id)[0] });
  notify({ type: 'message.created', payload: message });
}
function previousMessage(h: WorkHandle, key: string) {
  const row = h.db
    .prepare('SELECT m.thread_id,m.id FROM message_keys k JOIN messages m ON m.id=k.message_id WHERE k.client_key=?')
    .get(key);
  if (!row) return;
  const { thread, messages } = threadDetail(h, String(row.thread_id));
  return { thread, ...messages.find((m) => m.message.id === row.id)! };
}
export async function createMessage(h: WorkHandle, body: RequestOf<'createMessage'>['body']) {
  const previous = previousMessage(h, body.client_key);
  if (previous) return previous;
  getSession(h, body.session_id);
  const shots = await prepareScreenshots(body.selections);
  const pending = new Map<string, string>();
  let publish: (() => void) | undefined;
  try {
    return mutation(
      h,
      (notify) => {
        const prior = previousMessage(h, body.client_key);
        if (prior) return prior;
        const session = getSession(h, body.session_id);
        const existing = h.db.prepare('SELECT id FROM threads WHERE session_id=?').get(session.id);
        const previousThread = existing ? getThread(h, String(existing.id)) : null;
        const seq = latest(h);
        const time = now();
        const id = existing ? String(existing.id) : ulid();
        const binding = itemAnchor(h, body, body.anchor_item_id);
        const position = {
          anchor_x: body.anchor_x,
          anchor_y: body.anchor_y,
          ...(binding ?? { anchor_item_id: null, anchor_u: null, anchor_v: null }),
          hidden: false,
          updated_at: time,
        };
        if (existing) update(h.db, 'threads', id, position);
        else insert(h.db, 'threads', { id, session_id: session.id, unread: false, created_at: time, ...position });
        const thread = getThread(h, id);
        const message: Message = {
          id: ulid(),
          thread_id: id,
          role: 'user',
          author: null,
          text: body.text,
          status: 'queued',
          claimed_at: null,
          created_at: time,
        };
        recordMessage(h, thread, message, notify, !existing && session.title === DEFAULT_SESSION_TITLE);
        insert(h.db, 'message_keys', { client_key: body.client_key, message_id: message.id });
        const selections = saveSelections(h, message.id, shots, pending);
        publish = () => publishMessageFiles(h, pending, seq, session, previousThread, thread.id, message.id);
        return { thread, message, selections };
      },
      () => publish?.(),
    );
  } finally {
    for (const tmp of pending.values()) rmSync(tmp, { force: true });
  }
}
export function replyActor(h: WorkHandle, id: string, author?: string): Actor {
  const agentId = getSession(h, getThread(h, id).session_id).agent_id;
  return author ? `subagent:${agentId}:${author}` : `agent:${agentId}`;
}
export function agentReply(h: WorkHandle, actor: Actor, id: string, text: string) {
  const agent = authorize(h, actor, 'discussion');
  const author = actor.startsWith('subagent:') ? actor.split(':').slice(2).join(':') : null;
  if (!agent || agent.id !== getSession(h, getThread(h, id).session_id).agent_id) fail(403, '這個留言串屬於其他 agent');
  if (!text.trim()) fail(400, '回覆不能空白');
  return mutation(h, (notify) => {
    const time = now();
    const thread = { ...getThread(h, id), unread: true, hidden: false, updated_at: time };
    update(h.db, 'threads', id, { unread: true, hidden: false, updated_at: time });
    const message = messageSchema.parse({
      id: ulid(),
      thread_id: id,
      role: 'agent',
      status: null,
      claimed_at: null,
      author,
      text,
      created_at: time,
    });
    recordMessage(h, thread, message, notify);
    return message;
  });
}
