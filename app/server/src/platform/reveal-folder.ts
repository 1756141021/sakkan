import { spawn } from 'node:child_process';
import { posix } from 'node:path';

const openers: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'explorer.exe',
  darwin: 'open',
  linux: 'xdg-open',
};

export async function revealFolder(path: string, platform = process.platform, select = false) {
  const command = openers[platform];
  if (!command) throw new Error('這個平台不支援開啟作品資料夾');
  const args = !select
    ? [path]
    : platform === 'win32'
      ? ['/select,', path]
      : platform === 'darwin'
        ? ['-R', path]
        : [posix.dirname(path)];
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'ignore', windowsHide: true });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}
