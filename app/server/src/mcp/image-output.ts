import sharp from 'sharp';
import { renderLayers, regionPixels, type Region } from '../blobs/layer-image.js';
import { listLayers } from '../db/layer-records.js';
import { visibleLayers, type FileRecord } from '@parallel/shared';
import { filePath, fileRecord } from '../blobs/store.js';
import { liveItem } from '../db/item-writes.js';
import type { WorkHandle } from '../works/catalog.js';
import { fail } from '../works/paths.js';
import { overlay } from './annotation-overlay.js';
import { text } from './tools.js';

export async function imageContent(
  h: WorkHandle,
  file: FileRecord,
  maxSize: number,
  region?: Region,
  annotate?: string,
  versionId?: string,
) {
  const path = filePath(h, file);
  const layers = versionId ? visibleLayers(listLayers(h, versionId)) : [];
  const image = sharp(layers.length ? await renderLayers(h, path, layers) : path).autoOrient();
  const {
    autoOrient: { width, height },
  } = await image.metadata();
  const box = regionPixels(width, height, region);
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
      .prepare(`SELECT id,blob_sha,num FROM versions WHERE item_id=? AND ${key}=?`)
      .get(itemId, version ?? item.current_version_id) ?? fail(404, '找不到這張圖的版本');
  const file = fileRecord(h, String(row.blob_sha));
  return {
    content: [
      text({ item_id: itemId, version: row.num, path: filePath(h, file) }),
      await imageContent(h, file, maxSize, region, annotations ? item.id : undefined, String(row.id)),
    ],
  };
}
