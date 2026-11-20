import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';

export function startChild(command: string, args: string[], cwd?: string, env?: NodeJS.ProcessEnv) {
  const child = spawn(command, args, {
    cwd,
    env,
    windowsHide: true,
    detached: process.platform !== 'win32',
    stdio: 'pipe',
  });
  child.stderr.resume();
  return child;
}
export async function killTree(pid: number, os = process.platform, kill = process.kill, launch = spawn) {
  if (os === 'win32') {
    const killer = launch('taskkill.exe', ['/T', '/F', '/PID', String(pid)], { windowsHide: true, stdio: 'ignore' });
    const [code] = await once(killer, 'close');
    // 128 means the process already exited.
    if (code !== 0 && code !== 128) throw Error('無法關閉 agent 程序');
  } else {
    try {
      kill(-pid, 'SIGKILL');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e;
    }
  }
}
export async function closeChild(child: ChildProcessWithoutNullStreams) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  let timer: NodeJS.Timeout | undefined;
  try {
    child.stdin.end();
    if (
      await Promise.race([
        exited.then(() => true),
        new Promise<false>((r) => {
          timer = setTimeout(() => r(false), 5000);
        }),
      ])
    )
      return;
    await killTree(child.pid);
    await exited;
  } finally {
    clearTimeout(timer);
  }
}
