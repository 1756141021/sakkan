import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, posix } from 'node:path';
import sharp from 'sharp';
import { THUMB_SIZES, fileSchema, type FileRecord } from '@parallel/shared';
import { insert, now } from '../db/records.js';
import { directPath, diskName, fail, type ImageName } from '../works/paths.js';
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
  if (parts.length !== 2 || !['images', 'selections'].includes(parts[0])) fail(400, '圖片路徑無效');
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
// Prepared metadata lets a message commit its validated screenshots in the same synchronous SQLite transaction.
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
  buffer: Uint8Array,
  name: ImageName,
  meta?: ImageMetadata,
  pending?: PendingFiles,
): Promise<FileRecord> | FileRecord {
  if (!meta) return inspectImage(buffer).then((metadata) => storeImage(h, buffer, metadata, name));
  return storeImage(h, buffer, meta, name, pending);
}
function storeImage(h: WorkHandle, buffer: Uint8Array, meta: ImageMetadata, name: ImageName, pending?: PendingFiles) {
  const sha = createHash('sha256').update(buffer).digest('hex');
  const hit = h.db.prepare('SELECT * FROM files WHERE sha=?').get(sha);
  if (hit) return fileSchema.parse(hit);
  const subdir = name.kind === 'selection' ? 'selections' : 'images';
  const dir = directPath(h.dir, subdir);
  if (subdir === 'selections') mkdirSync(dir, { recursive: true });
  const input = { ...name, ext: meta.ext };
  let num = 1;
  let filename = diskName(input, num);
  while (existsSync(join(dir, filename)) || pending?.has(join(dir, filename))) filename = diskName(input, ++num);
  const record = fileSchema.parse({
    sha,
    rel_path: posix.join(subdir, filename),
    mime: meta.mime,
    bytes: buffer.byteLength,
    width: meta.width,
    height: meta.height,
    created_at: now(),
  });
  const path = directPath(dir, filename);
  const dest = pending ? tempPath(path) : path;
  pending?.set(path, dest);
  writeFileSync(dest, buffer, { flag: 'wx' });
  try {
    insert(h.db, 'files', record);
  } catch (error) {
    if (!pending) unlinkSync(path);
    throw error;
  }
  return record;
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
      const data = await sharp(readFileSync(filePath(h, file)))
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
