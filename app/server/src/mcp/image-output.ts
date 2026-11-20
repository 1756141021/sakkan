import sharp from 'sharp';
import { type FileRecord, type Selection } from '@parallel/shared';
import { filePath, fileRecord } from '../blobs/store.js';
import { liveItem } from '../db/item-writes.js';
import type { WorkHandle } from '../works/catalog.js';
import { fail } from '../works/paths.js';
import { overlay } from './annotation-overlay.js';
import { text } from './tools.js';

type Region = NonNullable<Selection['norm_rect_json']>;
export async function imageContent(
  h: WorkHandle,
  file: FileRecord,
  maxSize: number,
  region?: Region,
  annotate?: string,
) {
  const path = filePath(h, file);
  const image = sharp(path).autoOrient();
  const {
    autoOrient: { width, height },
  } = await image.metadata();
  const left = Math.min(width - 1, Math.floor((region?.x ?? 0) * width));
  const top = Math.min(height - 1, Math.floor((region?.y ?? 0) * height));
  const box = {
    left,
    top,
    width: region ? Math.max(1, Math.min(width, Math.ceil((region.x + region.w) * width)) - left) : width,
    height: region ? Math.max(1, Math.min(height, Math.ceil((region.y + region.h) * height)) - top) : height,
  };
  if (region) image.extract(box);
  const scale = Math.min(1, maxSize / Math.max(box.width, box.height));
  const outputWidth = Math.max(1, Math.round(box.width * scale));
  const outputHeight = Math.max(1, Math.round(box.height * scale));
  image.resize(outputWidth, outputHeight, { fit: 'fill' });
  const svg = annotate && overlay(h, annotate, { width, height }, box, outputWidth, outputHeight);
  if (svg) image.composite([{ input: svg }]);
  const bytes = await image.webp().toBuffer();
  return { type: 'image' as const, mimeType: 'image/webp', data: bytes.toString('base64') };
}
export async function viewImage(
  h: WorkHandle,
  itemId: string,
  version: number | string | undefined,
  maxSize: number,
  region?: Region,
  annotations?: boolean,
) {
  const item = liveItem(h, itemId);
  if (item.kind !== 'image') fail(400, '只有圖片可以查看原圖');
  const key = typeof version === 'number' ? 'num' : 'id';
  const row =
    h.db
      .prepare(`SELECT blob_sha,num FROM versions WHERE item_id=? AND ${key}=?`)
      .get(itemId, version ?? item.current_version_id) ?? fail(404, '找不到這張圖的版本');
  const file = fileRecord(h, String(row.blob_sha));
  return {
    content: [
      text({ item_id: itemId, version: row.num, path: filePath(h, file) }),
      await imageContent(h, file, maxSize, region, annotations ? item.id : undefined),
    ],
  };
}
