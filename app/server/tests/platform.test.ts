import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import { revealFolder } from '../src/platform/reveal-folder.js';

const { spawn } = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock('node:child_process', () => ({ spawn }));

it.each([
  ['darwin', 'open'],
  ['linux', 'xdg-open'],
  ['win32', 'explorer.exe'],
] as const)('opens folders on %s without invoking a shell', async (platform, command) => {
  const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
  spawn.mockReturnValueOnce(child);
  const dir = 'work folder & pictures';
  const opening = revealFolder(dir, platform);
  expect(spawn).toHaveBeenLastCalledWith(command, [dir], { stdio: 'ignore', windowsHide: true });
  child.emit('spawn');
  await opening;
  expect(child.unref).toHaveBeenCalledOnce();
});

const posixFile = '/works/含空格 & 符號/a b.png';
const windowsFile = 'E:\\作品\\含空格 & 符號\\a b.png';
it.each([
  ['win32', windowsFile, 'explorer.exe', ['/select,', windowsFile]],
  ['darwin', posixFile, 'open', ['-R', posixFile]],
  ['linux', posixFile, 'xdg-open', ['/works/含空格 & 符號']],
] as const)('reveals a version path on %s with safe arguments', async (platform, path, command, args) => {
  const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
  spawn.mockReturnValueOnce(child);
  const opening = revealFolder(path, platform, true);
  child.emit('spawn');
  await opening;
  expect(spawn).toHaveBeenLastCalledWith(command, args, { stdio: 'ignore', windowsHide: true });
  expect(child.unref).toHaveBeenCalledOnce();
});
