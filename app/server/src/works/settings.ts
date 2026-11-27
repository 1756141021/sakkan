import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { mergeSettings, rest, type RequestOf, type ResponseOf } from '@sakkan/shared';
import { directPath, diskName } from './paths.js';
const filename = 'settings.json';
export function getSettings(dir: string): ResponseOf<'patchSettings'> {
  try {
    return rest.patchSettings.response.parse(JSON.parse(readFileSync(directPath(dir, filename), 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { new_mark: 'click' };
    throw error;
  }
}
export function saveSettings(dir: string, patch: RequestOf<'patchSettings'>['body']) {
  const settings = mergeSettings(getSettings(dir), patch);
  const dest = directPath(dir, filename),
    temp = directPath(dir, diskName({ kind: 'temp', filename }));
  writeFileSync(temp, JSON.stringify(settings) + '\n', { flag: 'wx' });
  try {
    renameSync(temp, dest);
  } finally {
    rmSync(temp, { force: true });
  }
  return settings;
}
