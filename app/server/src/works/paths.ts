import { existsSync, lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const programRoot = resolve(import.meta.dirname, '../../../..');
export function fail(statusCode: number, message: string): never {
  throw Object.assign(new Error(message), { statusCode });
}
export function directPath(parent: string, name: string) {
  if (basename(name) !== name || ['.', '..', ''].includes(name)) fail(400, '檔案路徑無效');
  const path = join(parent, name);
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) fail(400, '不支援連結的資料夾或檔案');
  return path;
}
function canonical(path: string): string {
  if (existsSync(path)) return realpathSync.native(path);
  return join(canonical(dirname(path)), basename(path));
}
function inside(parent: string, path: string) {
  const rel = relative(parent, path);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`);
}
export function resolveEnv(args = process.argv.slice(2), env = process.env) {
  const i = args.lastIndexOf('--env');
  if (i >= 0 && (!args[i + 1] || args[i + 1].startsWith('--'))) fail(400, '--env 需要資料夾');
  return environment(i >= 0 ? args[i + 1] : env.PARALLEL_ENV || env.INIT_CWD || process.cwd());
}
export function environment(input: string) {
  const env = canonical(resolve(input));
  if (inside(realpathSync.native(programRoot), env)) fail(400, '請在你的工作資料夾啟動，或設定 PARALLEL_ENV');
  mkdirSync(env, { recursive: true });
  const root = directPath(env, 'Parallel作品');
  mkdirSync(root, { recursive: true });
  const platform = directPath(root, '.parallel');
  mkdirSync(platform, { recursive: true });
  const cache = directPath(platform, 'cache');
  mkdirSync(cache, { recursive: true });
  const thumbs = directPath(cache, 'thumbs');
  mkdirSync(thumbs, { recursive: true });
  return { root, platform, thumbs };
}
export function safeName(name: string) {
  // Leave room for date, extension and collision suffixes within a 255-byte component.
  let stem = '';
  let bytes = 0;
  for (const char of name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')) {
    bytes += Buffer.byteLength(char);
    if (stem.length + char.length > 160 || bytes > 220) break;
    stem += char;
  }
  stem = stem.replace(/[. ]+$/g, '') || '_';
  // Windows treats device names as reserved even when followed by an extension.
  return /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(stem) ? `_${stem}` : stem;
}
const two = (n: number) => String(n).padStart(2, '0');
export function dateParts(date: Date) {
  const day = `${two(date.getMonth() + 1)}-${two(date.getDate())}`,
    hour = two(date.getHours()),
    minute = two(date.getMinutes());
  return {
    prefix: `${date.getFullYear()}-${day}_${hour}${minute}_`,
    title: '未命名',
    clock: `${hour}${minute}${two(date.getSeconds())}`,
  };
}
