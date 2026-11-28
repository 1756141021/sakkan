import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { DEFAULT_DISPLAY_SETTINGS, mergeSettings, rest, type RequestOf, type ResponseOf } from '@sakkan/shared';
import { directPath, diskName } from './paths.js';
const filename = 'settings.json';
// Only the file reader accepts the old string format. REST clients always read and write objects.
const settings = rest.patchSettings.response;
const storedSettings = settings.extend({
  new_mark: settings.shape.new_mark.default('click'),
  placement: z.preprocess(
    (side) =>
      side === 'left' || side === 'right' || side === 'below'
        ? { ...DEFAULT_DISPLAY_SETTINGS.placement, side: side === 'below' ? 'bottom' : side }
        : side,
    settings.shape.placement,
  ),
});
export function getSettings(dir: string): ResponseOf<'patchSettings'> {
  try {
    return storedSettings.parse(JSON.parse(readFileSync(directPath(dir, filename), 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return storedSettings.parse({});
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
