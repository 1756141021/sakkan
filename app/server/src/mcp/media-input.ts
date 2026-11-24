import { createReadStream, lstatSync } from 'node:fs';
import { Readable } from 'node:stream';
import { basename, isAbsolute } from 'node:path';
import { z } from 'zod';
import { download, maxBytes } from '../blobs/download.js';
import { putFile, type MediaSource } from '../blobs/store.js';
import { fail, localClock, type ImageName } from '../works/paths.js';
import type { WorkHandle } from '../works/catalog.js';
export const mediaInput = z
  .union([
    z.strictObject({ path: z.string().min(1) }),
    z.strictObject({ url: z.url({ protocol: /^https?$/ }) }),
    z.strictObject({ base64: z.base64(), mime: z.string().min(1) }),
    z.strictObject({ html: z.string().min(1) }),
  ])
  .describe('Absolute file or page directory path, public URL, base64 with MIME, or HTML source.');
async function openSource(media: z.infer<typeof mediaInput>) {
  let source: MediaSource,
    name: ImageName = { kind: 'paste', clock: localClock() };
  if ('path' in media) {
    if (!isAbsolute(media.path)) fail(400, '媒體需要絕對路徑');
    const info = lstatSync(media.path, { throwIfNoEntry: false });
    if (!info || (!info.isFile() && !info.isDirectory())) fail(400, '無法讀取指定的媒體檔案');
    name = { kind: 'upload', original: basename(media.path) };
    source = info.isDirectory()
      ? { directory: media.path }
      : { stream: createReadStream(media.path), filename: name.original };
  } else if ('url' in media) {
    const file = await download(media.url);
    source = { stream: file.stream, filename: file.name };
    name = { kind: 'upload', original: file.name };
  } else if ('html' in media) source = { stream: Readable.from([Buffer.from(media.html)]), filename: 'index.html' };
  else
    source = {
      stream: Readable.from([Buffer.from(media.base64, 'base64')]),
      filename: media.mime === 'text/html' ? 'index.html' : '',
    };
  return { source, name };
}
export async function readLayerMedia(media: z.infer<typeof mediaInput>) {
  const { source } = await openSource(media);
  if (!('stream' in source)) fail(400, '這種媒體不能加圖層');
  let bytes = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of source.stream) {
    bytes += chunk.length;
    if (bytes > maxBytes) fail(413, '圖片太大');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
export async function importMedia(
  h: WorkHandle,
  media: z.infer<typeof mediaInput>,
  domains?: string[],
  w?: number,
  height?: number,
) {
  const { source, name } = await openSource(media);
  const { file, meta } = await putFile(h, source, name, { w, h: height });
  return {
    file,
    media_json: meta.mime === 'text/html' ? { csp_domains: domains ?? [] } : meta.media_json,
    width: meta.width,
    height: meta.height,
  };
}
