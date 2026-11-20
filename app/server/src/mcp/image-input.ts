import { open, stat } from 'node:fs/promises';
import { basename, isAbsolute } from 'node:path';
import { z } from 'zod';
import { download, maxBytes } from '../blobs/download.js';
import { putFile } from '../blobs/store.js';
import { fail, localClock, type ImageName } from '../works/paths.js';
import type { WorkHandle } from '../works/catalog.js';

export const imageInput = z
  .union([
    z.strictObject({ path: z.string().min(1).describe('Absolute path to a local image file.') }),
    z.strictObject({ url: z.url({ protocol: /^https?$/ }).describe('Public HTTP(S) image URL.') }),
    z.strictObject({ base64: z.base64(), mime: z.string().regex(/^image\/[a-z0-9.+-]+$/i) }),
  ])
  .describe('Supply exactly one of path, url, or base64 with mime.');

async function localImage(path: string) {
  if (!isAbsolute(path)) fail(400, '圖片需要絕對路徑');
  const info = await stat(path).catch(() => fail(400, '無法讀取指定的圖片檔案'));
  if (!info.isFile()) fail(400, '指定路徑不是一般圖片檔案');
  if (info.size > maxBytes) fail(413, '圖片太大');
  const file = await open(path, 'r').catch(() => fail(400, '無法讀取指定的圖片檔案'));
  try {
    const chunks: Buffer[] = [];
    let length = 0;
    for await (const chunk of file.createReadStream({ autoClose: false })) {
      length += chunk.length;
      if (length > maxBytes) fail(413, '圖片太大');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  } finally {
    await file.close();
  }
}
export async function readImage(image: z.infer<typeof imageInput>) {
  let bytes: Buffer;
  let name: ImageName;
  if ('url' in image) {
    const fetched = await download(image.url);
    bytes = fetched.bytes;
    name = { kind: 'upload', original: fetched.name };
  } else if ('path' in image) {
    bytes = await localImage(image.path);
    name = { kind: 'upload', original: basename(image.path) };
  } else {
    if (Buffer.byteLength(image.base64, 'base64') > maxBytes) fail(413, '圖片太大');
    bytes = Buffer.from(image.base64, 'base64');
    name = { kind: 'paste', clock: localClock() };
  }
  return { bytes, name };
}
export async function importImage(h: WorkHandle, image: z.infer<typeof imageInput>) {
  const { bytes, name } = await readImage(image);
  return putFile(h, bytes, name);
}
