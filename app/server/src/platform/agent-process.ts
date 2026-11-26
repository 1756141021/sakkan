import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { currentDebugLog } from '../debug-log.js';
import { launchLogged } from './command-log.js';

export function startChild(command: string, args: string[], cwd?: string, env?: NodeJS.ProcessEnv, agent = 'agent') {
  const log = currentDebugLog();
  const mcpToken = (env ?? process.env).SAKKAN_MCP_TOKEN;
  if (mcpToken) log?.protect(mcpToken);
  const child = launchLogged(
    command,
    args,
    () =>
      spawn(command, args, {
        cwd,
        env,
        windowsHide: true,
        detached: process.platform !== 'win32',
        stdio: 'pipe',
      }),
    agent,
  );
  if (log) {
    const label = `${agent} pid=${child.pid ?? '無'}`;
    createInterface({ input: child.stderr, crlfDelay: Infinity }).on('line', (line) =>
      log.emit('agent', `${label} stderr ${line}`),
    );
  } else child.stderr.resume();
  return child;
}
export async function killTree(pid: number, os = process.platform, kill = process.kill, launch = spawn) {
  if (os === 'win32') {
    const args = ['/T', '/F', '/PID', String(pid)];
    const killer = launchLogged('taskkill.exe', args, () =>
      launch('taskkill.exe', args, { windowsHide: true, stdio: 'ignore' }),
    );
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
