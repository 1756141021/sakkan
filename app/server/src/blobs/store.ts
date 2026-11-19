import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, posix, win32 } from 'node:path';
import sharp from 'sharp';
import { THUMB_SIZES, fileSchema, type FileRecord } from '@parallel/shared';
import { insert, now } from '../db/records.js';
import { directPath, fail, safeName } from '../works/paths.js';
import type { WorkHandle } from '../works/catalog.js';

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
type Naming = 'version' | 'background' | 'selection';
export async function inspectImage(buffer: Uint8Array, requirePng = false) {
  const image = sharp(buffer, { limitInputPixels: 80_000_000 });
  const meta = await image.metadata().catch(() => fail(400, '無法讀取圖片'));
  const format = formats[meta.format === 'heif' && meta.compression === 'av1' ? 'avif' : meta.format];
  if (!format || !meta.width || !meta.height || meta.width * meta.height > 80_000_000)
    fail(400, '圖片格式或大小不支援');
  if (requirePng) {
    if (meta.format !== 'png' || !Buffer.from(buffer.subarray(-pngEndChunk.length)).equals(pngEndChunk))
      fail(400, '選區截圖需要完整的 PNG 圖片');
    await image.stats().catch(() => fail(400, '無法讀取選區截圖'));
  }
  return { mime: format[0], ext: format[1], width: meta.width, height: meta.height };
}
// Prepared metadata lets a message commit its validated screenshots in the same synchronous SQLite transaction.
export function putFile(
  h: WorkHandle,
  buffer: Uint8Array,
  mime: string,
  name: string,
  naming?: Naming,
): Promise<FileRecord>;
export function putFile(
  h: WorkHandle,
  buffer: Uint8Array,
  meta: ImageMetadata,
  name: string,
  naming: Naming,
  createdPaths?: string[],
): FileRecord;
export function putFile(
  h: WorkHandle,
  buffer: Uint8Array,
  meta: string | ImageMetadata,
  name: string,
  naming: Naming = 'version',
  createdPaths?: string[],
): Promise<FileRecord> | FileRecord {
  if (typeof meta === 'string')
    return inspectImage(buffer, naming === 'selection').then((metadata) => putFile(h, buffer, metadata, name, naming));
  const sha = createHash('sha256').update(buffer).digest('hex');
  const hit = h.db.prepare('SELECT * FROM files WHERE sha=?').get(sha);
  if (hit) return fileSchema.parse(hit);
  const subdir = naming === 'selection' ? 'selections' : 'images';
  const dir = directPath(h.dir, subdir);
  if (subdir === 'selections') mkdirSync(dir, { recursive: true });
  // Upload names may come from either path convention, independent of the server OS.
  const originalName = win32.basename(name);
  const originalExt = posix.extname(originalName);
  const stem = safeName(posix.basename(originalName, originalExt));
  const ext = meta.ext === 'jpg' && originalExt.toLowerCase() === '.jpeg' ? 'jpeg' : meta.ext;
  const filenameAt = (n: number) => {
    if (naming === 'version') return `${stem}_v${n}.${ext}`;
    if (naming === 'selection') return `${stem}_${n}.${ext}`;
    return `${stem}${n > 1 ? `_${n}` : ''}.${ext}`;
  };
  let num = 1;
  let filename = filenameAt(num);
  while (existsSync(join(dir, filename))) filename = filenameAt(++num);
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
  writeFileSync(path, buffer, { flag: 'wx' });
  try {
    insert(h.db, 'files', record);
    createdPaths?.push(path);
  } catch (error) {
    unlinkSync(path);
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
    const path = directPath(this.cache, `${file.sha}_${size}.webp`);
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
function atomicWrite(path: string, bytes: Buffer) {
  const tmp = `${path}.${randomUUID()}.tmp`;
  writeFileSync(tmp, bytes, { flag: 'wx' });
  try {
    renameSync(tmp, path);
  } catch (error) {
    unlinkSync(tmp);
    throw error;
  }
}
export async function cover(h: WorkHandle, png: Uint8Array) {
  const image = sharp(png, { limitInputPixels: 80_000_000 });
  if ((await image.metadata().catch(() => fail(400, '封面需要 PNG 圖片'))).format !== 'png')
    fail(400, '封面需要 PNG 圖片');
  const bytes = await image
    .resize({ width: 480 })
    .webp()
    .toBuffer()
    .catch(() => fail(400, '無法讀取封面'));
  atomicWrite(directPath(h.dir, 'cover.webp'), bytes);
}
