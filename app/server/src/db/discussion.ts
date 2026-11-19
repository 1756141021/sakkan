import { unlinkSync } from 'node:fs';
import { ulid } from 'ulid';
import {
  messageSchema,
  selectionSchema,
  threadSchema,
  threadSummarySchema,
  type Message,
  type RequestOf,
  type Thread,
} from '@parallel/shared';
import type { WorkHandle } from '../works/catalog.js';
import { fail } from '../works/paths.js';
import { defaultSessionTitle, getSession } from './agents.js';
import { mutation, type Notify } from './events.js';
import { decode, insert, now, update } from './records.js';
import { absoluteRefs, prepareScreenshots, saveSelections } from './selections.js';

function getThread(h: WorkHandle, id: string) {
  const row = h.db.prepare('SELECT * FROM threads WHERE id=?').get(id) ?? fail(404, '找不到留言串');
  return threadSchema.parse({ ...decode(row), work_id: h.id });
}
export function threadDetail(h: WorkHandle, id: string) {
  const thread = getThread(h, id);
  const selections = h.db
    .prepare(`SELECT s.* FROM selections s JOIN messages m ON m.id=s.message_id WHERE m.thread_id=? ORDER BY s.rowid`)
    .all(id);
  const byMessage = new Map<string, ReturnType<typeof selectionSchema.parse>[]>();
  for (const row of selections) {
    const selection = absoluteRefs(h, selectionSchema.parse(decode(row)));
    const group = byMessage.get(selection.message_id) ?? [];
    group.push(selection);
    byMessage.set(selection.message_id, group);
  }
  const messages = h.db
    .prepare('SELECT * FROM messages WHERE thread_id=? ORDER BY rowid')
    .all(id)
    .map((row) => {
      const message = messageSchema.parse(row);
      return { message, selections: byMessage.get(message.id) ?? [] };
    });
  return { thread, messages };
}
export function threadSummaries(h: WorkHandle) {
  return h.db
    .prepare(
      `SELECT t.*,s.agent_id, CASE WHEN m.role='agent' THEN 'replied' WHEN m.status='claimed' THEN 'working' ELSE 'waiting' END state
    FROM threads t JOIN sessions s ON s.id=t.session_id JOIN messages m ON m.rowid=(
      SELECT rowid FROM messages WHERE thread_id=t.id ORDER BY rowid DESC LIMIT 1) ORDER BY t.rowid`,
    )
    .all()
    .map((row) => threadSummarySchema.parse({ ...decode(row), work_id: h.id }));
}
export function patchThread(h: WorkHandle, id: string, fields: RequestOf<'patchThread'>['body']) {
  return mutation(h, (notify) => {
    getThread(h, id);
    update(h.db, 'threads', id, { ...fields, updated_at: now() });
    const thread = getThread(h, id);
    notify({ type: 'thread.updated', payload: thread });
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
  notify({ type: 'thread.updated', payload: thread });
  notify({ type: 'message.created', payload: message });
}
export async function createMessage(h: WorkHandle, body: RequestOf<'createMessage'>['body']) {
  getSession(h, body.session_id);
  const shots = await prepareScreenshots(body.selections);
  return mutation(h, (notify) => {
    const session = getSession(h, body.session_id);
    const existing = h.db.prepare('SELECT id FROM threads WHERE session_id=?').get(session.id);
    const time = now();
    const id = existing ? String(existing.id) : ulid();
    if (existing) update(h.db, 'threads', id, { updated_at: time });
    else
      insert(h.db, 'threads', {
        id,
        session_id: session.id,
        anchor_x: body.anchor_x,
        anchor_y: body.anchor_y,
        unread: false,
        created_at: time,
        updated_at: time,
      });
    const thread = getThread(h, id);
    const message: Message = {
      id: ulid(),
      thread_id: id,
      role: 'user',
      author: null,
      text: body.text,
      status: 'queued',
      created_at: time,
    };
    recordMessage(h, thread, message, notify, !existing && session.title === defaultSessionTitle);
    const createdPaths: string[] = [];
    try {
      return { thread, message, selections: saveSelections(h, message.id, shots, createdPaths) };
    } catch (error) {
      for (const path of createdPaths) unlinkSync(path);
      throw error;
    }
  });
}
export function agentReply(h: WorkHandle, id: string, fields: RequestOf<'agentReply'>['body']) {
  return mutation(h, (notify) => {
    const time = now();
    const thread = { ...getThread(h, id), unread: true, updated_at: time };
    update(h.db, 'threads', id, { unread: true, updated_at: time });
    const message = messageSchema.parse({
      id: ulid(),
      thread_id: id,
      role: 'agent',
      status: null,
      author: fields.author ?? null,
      text: fields.text,
      created_at: time,
    });
    recordMessage(h, thread, message, notify);
    return message;
  });
}
