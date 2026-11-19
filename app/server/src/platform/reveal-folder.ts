import { spawn } from 'node:child_process';

const openers: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'explorer.exe',
  darwin: 'open',
  linux: 'xdg-open',
};

export async function revealFolder(dir: string, platform = process.platform) {
  const command = openers[platform];
  if (!command) throw new Error('這個平台不支援開啟作品資料夾');
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, [dir], { stdio: 'ignore', windowsHide: true });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}
