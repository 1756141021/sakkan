import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { rest, type ResponseOf } from '@parallel/shared';
import { directPath, diskName } from './paths.js';
const filename = 'settings.json';
export function getSettings(dir: string): ResponseOf<'getSettings'> {
  try {
    return rest.getSettings.response.parse(JSON.parse(readFileSync(directPath(dir, filename), 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { new_mark: 'click' };
    throw error;
  }
}
export function saveSettings(dir: string, settings: ResponseOf<'patchSettings'>) {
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
