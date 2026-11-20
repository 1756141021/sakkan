import { readFile } from 'node:fs/promises';
import { filePath, fileRecord } from '../blobs/store.js';
import { threadDetail } from '../db/discussion.js';
import type { WorkHandle } from '../works/catalog.js';
import type { AgentInput } from './adapter.js';

export async function turnInput(h: WorkHandle, threadId: string, messageId: string): Promise<AgentInput> {
  const { message, selections } = threadDetail(h, threadId, messageId).messages[0];
  const images: AgentInput['images'] = [];
  const context = [];
  for (const selection of selections) {
    const shot = fileRecord(h, selection.screenshot_blob);
    images.push({ mime: shot.mime, base64: await readFile(filePath(h, shot), 'base64') });
    context.push({
      screenshot: images.length,
      item: selection.item_title,
      item_id: selection.item_id,
      version: selection.version_num,
      version_id: selection.version_id,
      normalized_rect: selection.norm_rect_json,
      originals: selection.image_refs_json,
    });
  }
  return {
    text: `${JSON.stringify({ work: h.work.title, thread_id: threadId, message_id: messageId, selections: context })}\n\n${message.text}`,
    images,
  };
}
