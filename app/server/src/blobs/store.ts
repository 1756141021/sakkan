import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { type Readable } from 'node:stream';
import { inspectMediaFile, maxVideoBytes, type DetectedMedia } from './media.js';
import { stageFile } from './stage.js';
import { singlePage, stagePage } from './pages.js';
import { markdownMeta, markdownTooLarge, maxMarkdownBytes, stageMarkdown } from './markdown.js';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, posix } from 'node:path';
import sharp from 'sharp';
import { THUMB_SIZES, fileSchema, isMarkdownFile, versionSchema, type FileRecord } from '@sakkan/shared';
import { insert, now, decode } from '../db/records.js';
import { mutation } from '../db/events.js';
import { directPath, diskName, fail, localClock, type ImageName } from '../works/paths.js';
import type { WorkHandle } from '../works/catalog.js';

export const imagePixelLimit = 80_000_000;
const formats: Record<string, [string, string]> = {
  png: ['image/png', 'png'],
  jpeg: ['image/jpeg', 'jpg'],
  webp: ['image/webp', 'webp'],
  gif: ['image/gif', 'gif'],
  avif: ['image/avif', 'avif'],
  tiff: ['image/tiff', 'tif'],
};
const pngEndChunk = Buffer.from('0000000049454e44ae426082', 'hex');
export function fileRecord(h: WorkHandle, sha: string) {
  return fileSchema.parse(h.db.prepare('SELECT * FROM files WHERE sha=?').get(sha) ?? fail(404, '找不到原圖'));
}
export function filePath(h: WorkHandle, file: FileRecord) {
  return storedPath(h, file.rel_path);
}
export function storedPath(h: WorkHandle, relative: string) {
  const parts = relative.split(/[\\/]/);
  if (parts.length !== 2 || !['images', 'selections', 'pages'].includes(parts[0])) fail(400, '圖片路徑無效');
  return directPath(directPath(h.dir, parts[0]), parts[1]);
}
type ImageMetadata = Awaited<ReturnType<typeof inspectImage>>;
async function inspectImage(buffer: Uint8Array) {
  const image = sharp(buffer, { limitInputPixels: imagePixelLimit });
  const meta = await image.metadata().catch(() => fail(400, '無法讀取圖片'));
  const format = formats[meta.format === 'heif' && meta.compression === 'av1' ? 'avif' : meta.format];
  if (!format || !meta.width || !meta.height || meta.width * meta.height > imagePixelLimit)
    fail(400, '圖片格式或大小不支援');

  return { mime: format[0], ext: format[1], width: meta.width, height: meta.height };
}
export async function cleanScreenshot(input: Buffer) {
  const meta = await inspectImage(input);
  if (meta.mime !== 'image/png' || !input.subarray(-pngEndChunk.length).equals(pngEndChunk))
    fail(400, '選區截圖需要完整的 PNG 圖片');
  const bytes = await sharp(input, { limitInputPixels: imagePixelLimit })
    .png()
    .toBuffer()
    .catch(() => fail(400, '無法讀取選區截圖'));
  return { bytes, meta };
}
export type PendingFiles = Map<string, string>;
type Staged = Awaited<ReturnType<typeof stageFile>>;
type SourceDetails = { filename: string; mime?: string; sourcePath?: string };
export type MediaSource =
  ({ stream: Readable } & SourceDetails) | { directory: string } | ({ staged: Staged } & SourceDetails);
type Design = { w?: number; h?: number; csp_domains?: string[] };
export async function stageUpload(h: WorkHandle, stream: Readable, markdown = false) {
  const path = tempPath(join(h.dir, 'upload'));
  try {
    return markdown
      ? await stageFile(stream, path, maxMarkdownBytes, markdownTooLarge)
      : await stageFile(stream, path, maxVideoBytes);
  } catch (e) {
    rmSync(path, { force: true });
    throw e;
  }
}
async function storeMedia(h: WorkHandle, input: MediaSource, name: ImageName, design?: Design) {
  const markdown = !('directory' in input) && isMarkdownFile(input.filename, input.mime);
  const staged =
    'directory' in input
      ? await stagePage(h.dir, input.directory)
      : 'staged' in input
        ? input.staged
        : await stageUpload(h, input.stream, markdown);
  let stored = staged;
  try {
    let meta: DetectedMedia;
    if (markdown) {
      const { bundle, domains } = await stageMarkdown(h.dir, staged, input.sourcePath, design?.csp_domains);
      stored = bundle;
      meta = markdownMeta(
        Math.max(1, Math.round(design?.w ?? 800)),
        design?.h === undefined ? undefined : Math.max(1, Math.round(design.h)),
        domains,
      );
    } else {
      meta =
        'directory' in input
          ? { mime: 'text/html', width: 1280, height: 800, media_json: { csp_domains: [] } }
          : await inspectMediaFile(staged.path, input.filename);
      if (meta.mime === 'text/html') {
        if (!('directory' in input)) stored = singlePage(h.dir, staged);
        meta.width = design?.w ?? 1280;
        meta.height = design?.h ?? 800;
        meta.media_json = { csp_domains: design?.csp_domains ?? [] };
      }
    }
    if (meta.mime === 'text/html') name = { kind: 'page', clock: localClock() };
    const ext =
      Object.values(formats).find(([mime]) => mime === meta.mime)?.[1] ??
      { 'video/mp4': 'mp4', 'video/webm': 'webm', 'image/svg+xml': 'svg', 'text/html': '' }[meta.mime] ??
      fail(400, '格式無效');
    const file = commitFile(h, stored, { ...meta, ext }, name, (dest) => renameSync(stored.path, dest));
    return { file, meta };
  } finally {
    rmSync(stored.path, { recursive: true, force: true });
    if (staged !== stored) rmSync(staged.path, { force: true });
  }
}
// Prepared metadata lets a message commit its validated screenshots in the same synchronous SQLite transaction.
export function putFile(
  h: WorkHandle,
  source: MediaSource,
  name: ImageName,
  design?: Design,
): ReturnType<typeof storeMedia>;
export function putFile(h: WorkHandle, buffer: Uint8Array, name: ImageName): Promise<FileRecord>;
export function putFile(
  h: WorkHandle,
  buffer: Uint8Array,
  name: ImageName,
  meta: ImageMetadata,
  pending: PendingFiles,
): FileRecord;
export function putFile(
  h: WorkHandle,
  buffer: Uint8Array | MediaSource,
  name: ImageName,
  meta?: ImageMetadata | Design,
  pending?: PendingFiles,
) {
  if (!(buffer instanceof Uint8Array)) return storeMedia(h, buffer, name, meta && !('mime' in meta) ? meta : undefined);
  const save = (m: ImageMetadata) =>
    commitFile(
      h,
      { sha: createHash('sha256').update(buffer).digest('hex'), bytes: buffer.byteLength },
      m,
      name,
      (dest) => writeFileSync(dest, buffer, { flag: 'wx' }),
      pending,
    );
  return meta && 'mime' in meta ? save(meta) : inspectImage(buffer).then(save);
}
function commitFile(
  h: WorkHandle,
  { sha, bytes }: { sha: string; bytes: number },
  meta: ImageMetadata,
  name: ImageName,
  save: (dest: string) => void,
  pending?: PendingFiles,
) {
  const hit = h.db.prepare('SELECT * FROM files WHERE sha=?').get(sha);
  if (hit) return fileSchema.parse(hit);
  const subdir = name.kind === 'selection' ? 'selections' : name.kind === 'page' ? 'pages' : 'images';
  const dir = directPath(h.dir, subdir);
  if (subdir !== 'images') mkdirSync(dir, { recursive: true });
  const input = { ...name, ext: meta.ext };
  let num = 1;
  let filename = diskName(input, num);
  while (existsSync(join(dir, filename)) || pending?.has(join(dir, filename))) filename = diskName(input, ++num);
  const record = fileSchema.parse({
    sha,
    rel_path: posix.join(subdir, filename),
    mime: meta.mime,
    bytes,
    width: meta.width,
    height: meta.height,
    created_at: now(),
  });
  const path = directPath(dir, filename);
  const dest = pending ? tempPath(path) : path;
  pending?.set(path, dest);
  save(dest);
  try {
    insert(h.db, 'files', record);
  } catch (error) {
    if (!pending) rmSync(path, { recursive: true, force: true });
    throw error;
  }
  return record;
}
export async function setPoster(h: WorkHandle, versionId: string, png: Uint8Array, itemId?: string) {
  const row = h.db.prepare('SELECT * FROM versions WHERE id=?').get(versionId);
  if (!row || (itemId && row.item_id !== itemId)) fail(404, '找不到版本');
  if (!['video/mp4', 'video/webm', 'text/html'].includes(String(row.mime))) fail(400, '只有影片和網頁能設定預覽圖');
  if (row.poster_sha) fail(409, '預覽圖已設定');
  const metadata = await inspectImage(png);
  if (metadata.mime !== 'image/png') fail(400, '預覽圖需要 PNG');
  const file = await putFile(h, png, { kind: 'poster', clock: localClock() });
  return mutation(h, (notify) => {
    const changed = h.db
      .prepare('UPDATE versions SET poster_sha=? WHERE id=? AND poster_sha IS NULL')
      .run(file.sha, versionId);
    if (!changed.changes) fail(409, '預覽圖已設定');
    const updated = versionSchema.parse(decode(h.db.prepare('SELECT * FROM versions WHERE id=?').get(versionId)!));
    notify({ type: 'version.updated', payload: updated });
    return updated;
  });
}
export class Thumbnails {
  private jobs = new Map<string, Promise<Buffer>>();
  private waiting: (() => void)[] = [];
  private active = 0;
  constructor(private readonly cache: string) {}
  async get(h: WorkHandle, file: FileRecord, size: (typeof THUMB_SIZES)[number]) {
    const path = directPath(this.cache, diskName({ kind: 'thumb', sha: file.sha, size }));
    if (existsSync(path)) return readFileSync(path);
    const hit = this.jobs.get(path);
    if (hit) return hit;
    const job = this.render(h, file, path, size).finally(() => this.jobs.delete(path));
    this.jobs.set(path, job);
    return job;
  }
  enqueue(h: WorkHandle, file: FileRecord) {
    for (const size of THUMB_SIZES)
      void this.get(h, file, size).catch(() => {
        /* GET retries failed jobs. */
      });
  }
  async drain() {
    await Promise.allSettled(this.jobs.values());
  }
  private async render(h: WorkHandle, file: FileRecord, path: string, size: number) {
    if (this.active >= 4) await new Promise<void>((r) => this.waiting.push(r));
    else this.active++;
    try {
      const data = await sharp(readFileSync(filePath(h, file)), { pages: 1 })
        .rotate()
        .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
        .webp()
        .toBuffer();
      atomicWrite(path, data);
      return data;
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.active--;
    }
  }
}
function tempPath(path: string) {
  return directPath(dirname(path), diskName({ kind: 'temp', filename: basename(path) }));
}
function atomicWrite(path: string, bytes: Buffer) {
  const tmp = tempPath(path);
  writeFileSync(tmp, bytes, { flag: 'wx' });
  try {
    renameSync(tmp, path);
  } catch (error) {
    unlinkSync(tmp);
    throw error;
  }
}
export async function cover(h: WorkHandle, png: Uint8Array) {
  const image = sharp(png, { limitInputPixels: imagePixelLimit });
  if ((await image.metadata().catch(() => fail(400, '封面需要 PNG 圖片'))).format !== 'png')
    fail(400, '封面需要 PNG 圖片');
  const bytes = await image
    .resize({ width: 480 })
    .webp()
    .toBuffer()
    .catch(() => fail(400, '無法讀取封面'));
  atomicWrite(directPath(h.dir, 'cover.webp'), bytes);
}
