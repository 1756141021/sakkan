import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { renderLayers, regionPixels, type Region } from '../blobs/layer-image.js';
import { listLayers } from '../db/layer-records.js';
import { mediaKind, visibleLayers, type FileRecord } from '@sakkan/shared';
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
  png = false,
) {
  const path = filePath(h, file);
  const layers = versionId ? visibleLayers(listLayers(h, versionId)) : [];
  const image = sharp(layers.length ? await renderLayers(h, path, layers) : await readFile(path), {
    pages: 1,
  }).autoOrient();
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
  const bytes = await (png ? image.png() : image.webp()).toBuffer();
  return { type: 'image' as const, mimeType: png ? 'image/png' : 'image/webp', data: bytes.toString('base64') };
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
  if (!['image', 'video', 'html'].includes(item.kind)) fail(400, '只有圖片可以查看原圖');
  const key = typeof version === 'number' ? 'num' : 'id';
  const row =
    h.db
      .prepare(`SELECT id,blob_sha,num,poster_sha,media_json,mime FROM versions WHERE item_id=? AND ${key}=?`)
      .get(itemId, version ?? item.current_version_id) ?? fail(404, '找不到這張圖的版本');
  const file = fileRecord(h, String(row.blob_sha));
  const meta = row.media_json ? JSON.parse(String(row.media_json)) : null,
    kind = mediaKind(item, { mime: file.mime, media_json: meta });
  const annotate = annotations ? item.id : undefined;
  const caption = {
    item_id: itemId,
    version: row.num,
    path: filePath(h, file),
    kind,
    ...(kind === 'animated' ? { frames: meta.frames, frame: 0 } : {}),
  };
  if (kind === 'video' || kind === 'html' || kind === 'markdown')
    return {
      content: row.poster_sha
        ? [text(caption), await imageContent(h, fileRecord(h, String(row.poster_sha)), maxSize, region, annotate)]
        : [text({ ...caption, note: '尚無預覽圖' })],
    };
  return {
    content: [text(caption), await imageContent(h, file, maxSize, region, annotate, String(row.id), kind === 'svg')],
  };
}
