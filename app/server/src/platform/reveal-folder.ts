import { spawn } from 'node:child_process';
import { posix } from 'node:path';
import { revealWindows } from './reveal-windows.js';
import { launchLogged } from './command-log.js';

const openers: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'explorer.exe',
  darwin: 'open',
  linux: 'xdg-open',
};

let windowsOpening = Promise.resolve();

export async function revealFolder(path: string, platform = process.platform, select = false) {
  const command = openers[platform];
  if (!command) throw new Error('這個平台不支援開啟作品資料夾');
  if (platform === 'win32') {
    // Wait until the previous request has found its window before starting another search.
    const opening = windowsOpening.then(() =>
      revealWindows(path, select).catch(() => openFolder(command, select ? ['/select,', path] : [path], false)),
    );
    windowsOpening = opening.catch(() => {});
    return opening;
  }
  const args = !select ? [path] : platform === 'darwin' ? ['-R', path] : [posix.dirname(path)];
  return openFolder(command, args, true);
}

function openFolder(command: string, args: string[], windowsHide: boolean) {
  return new Promise<void>((resolve, reject) => {
    // Explorer honors the startup show flag; hiding it also hides the folder window it opens.
    const child = launchLogged(command, args, () => spawn(command, args, { stdio: 'ignore', windowsHide }));
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}
