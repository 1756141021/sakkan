import { readFile } from 'node:fs/promises';
import { filePath, fileRecord } from '../blobs/store.js';
import { selectionMedia } from '../db/selection-media.js';
import { threadDetail } from '../db/discussion.js';
import type { WorkHandle } from '../works/catalog.js';
import type { AgentInput } from './adapter.js';

export async function turnInput(
  h: WorkHandle,
  threadId: string,
  messageId: string,
  attachImages = true,
): Promise<AgentInput> {
  const { message, selections } = threadDetail(h, threadId, messageId).messages[0];
  const images: AgentInput['images'] = [];
  const context = [];
  for (const selection of selections) {
    const shot = fileRecord(h, selection.screenshot_blob);
    const path = filePath(h, shot);
    if (attachImages) images.push({ mime: shot.mime, base64: await readFile(path, 'base64') });
    context.push({
      screenshot: context.length + 1,
      screenshot_path: path,
      item: selection.item_title,
      item_id: selection.item_id,
      version: selection.version_num,
      version_id: selection.version_id,
      normalized_rect: selection.norm_rect_json,
      originals: selection.image_refs_json,
      media: selectionMedia(h, selection),
    });
  }
  return {
    text: `${JSON.stringify({ work: h.work.title, thread_id: threadId, message_id: messageId, selections: context })}\n\n${message.text}`,
    images,
  };
}
