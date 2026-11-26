import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { directPath, fail, inside, programRoot } from './paths.js';
import { migrateStorage, settingsName, worksName } from './storage-migration.js';

function canonical(path: string): string {
  if (existsSync(path)) return realpathSync.native(path);
  return join(canonical(dirname(path)), basename(path));
}

export function resolveEnvDir(args = process.argv.slice(2), env = process.env) {
  const i = args.lastIndexOf('--env');
  if (i >= 0 && (!args[i + 1] || args[i + 1].startsWith('--'))) fail(400, '--env 需要資料夾');
  return environmentPath(i >= 0 ? args[i + 1] : env.SAKKAN_ENV || env.INIT_CWD || process.cwd());
}

export function resolveEnv(args = process.argv.slice(2), env = process.env) {
  return prepareEnvironment(resolveEnvDir(args, env));
}

function environmentPath(input: string) {
  const env = canonical(resolve(input));
  if (inside(realpathSync.native(programRoot), env)) fail(400, '請在你的工作資料夾啟動，或設定 SAKKAN_ENV');
  return env;
}

export function environment(input: string) {
  return prepareEnvironment(environmentPath(input));
}

function prepareEnvironment(env: string) {
  mkdirSync(env, { recursive: true });
  migrateStorage(env);
  const root = directPath(env, worksName);
  mkdirSync(root, { recursive: true });
  const platform = directPath(root, settingsName);
  mkdirSync(platform, { recursive: true });
  const cache = directPath(platform, 'cache');
  mkdirSync(cache, { recursive: true });
  const thumbs = directPath(cache, 'thumbs');
  mkdirSync(thumbs, { recursive: true });
  return { root, platform, thumbs };
}
