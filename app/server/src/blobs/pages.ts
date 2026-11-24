import { createHash } from 'node:crypto';
import {
  createReadStream,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  opendirSync,
  realpathSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { directPath, fail } from '../works/paths.js';
import { stageFile } from './stage.js';
const maxBytes = 500 * 1024 ** 2,
  maxFiles = 2000;
function within(root: string, p: string) {
  const r = relative(root, p);
  return r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r);
}
function pageDigest(entries: Map<string, string>) {
  const hash = createHash('sha256');
  for (const name of [...entries.keys()].sort()) hash.update(`${name}\0${entries.get(name)}\n`);
  return hash.digest('hex');
}
export function singlePage(work: string, file: { path: string; sha: string; bytes: number }) {
  if (file.bytes > maxBytes) fail(413, '網頁太大');
  const path = mkdtempSync(join(work, 'pagetmp'));
  try {
    renameSync(file.path, join(path, 'index.html'));
    return { path, sha: pageDigest(new Map([['index.html', file.sha]])), bytes: file.bytes };
  } catch (e) {
    rmSync(path, { recursive: true, force: true });
    throw e;
  }
}
export async function stagePage(work: string, input: string) {
  const root = realpathSync(input);
  if (lstatSync(input).isSymbolicLink() || within(root, realpathSync(work))) fail(400, '網頁資料夾路徑無效');
  const index = directPath(root, 'index.html');
  if (!lstatSync(index, { throwIfNoEntry: false })?.isFile()) fail(400, '網頁資料夾需要 index.html');
  const path = mkdtempSync(join(work, 'pagetmp')),
    entries = new Map<string, string>();
  let bytes = 0;
  async function walk(sub: string) {
    const dir = opendirSync(join(root, sub));
    try {
      for (let entry = dir.readSync(); entry; entry = dir.readSync()) {
        if (/[\\:\r\n]/.test(entry.name)) fail(400, '網頁檔案路徑無效');
        const name = sub ? `${sub}/${entry.name}` : entry.name;
        const src = directPath(join(root, sub), entry.name);
        if (!within(root, realpathSync(src))) fail(400, '網頁檔案路徑無效');
        const dest = join(path, name);
        if (entry.isDirectory()) {
          mkdirSync(dest);
          await walk(name);
        } else if (entry.isFile()) {
          if (entries.size >= maxFiles) fail(413, '網頁檔案太多');
          if (lstatSync(src).size > maxBytes - bytes) fail(413, '網頁太大');
          const result = await stageFile(createReadStream(src), dest, maxBytes - bytes);
          entries.set(name, result.sha);
          bytes += result.bytes;
        } else fail(400, '網頁資料夾只接受一般檔案');
      }
    } finally {
      dir.closeSync();
    }
  }
  try {
    await walk('');
    return { path, bytes, sha: pageDigest(entries) };
  } catch (e) {
    rmSync(path, { recursive: true, force: true });
    throw e;
  }
}
