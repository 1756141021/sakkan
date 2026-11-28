import { homedir } from 'node:os';
import { join, posix, win32 } from 'node:path';
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import type { TerminalRef } from '../agents/adapter.js';

const config = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
function quote(value: string, windows: boolean) {
  if (/[\0\r\n]/.test(value)) throw Error('指令的路徑不能包含換行');
  // PowerShell treats curly quotes as delimiters too. Construct those paths from literal bytes.
  if (windows && /[\u2018\u2019\u201a\u201b]/.test(value))
    return `([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(value).toString('base64')}')))`;
  return `'${windows ? value.replaceAll("'", "''") : value.replaceAll("'", "'\\''")}'`;
}
export function quoteTerminalArg(value: string, os = process.platform) {
  return quote(value, os === 'win32');
}
export function piSessionFlag(id: string) {
  return /^[\da-f-]{36}$/i.test(id) ? '--session-id' : '--session';
}
export function terminalCommand(
  ref: TerminalRef,
  args: (id: string, file: (name: string) => string, q: (value: string) => string) => string,
  os = process.platform,
) {
  const win = os === 'win32';
  const q = (s: string) => quote(s, win);
  const file = (name: string) => q((win ? win32 : posix).join(ref.directory, name));
  if (!ref.nativeSessionId) throw Error('缺少對話 ID');
  const command = args(q(ref.nativeSessionId), file, q);
  return win ? `Set-Location -LiteralPath ${q(ref.cwd)}; if ($?) { ${command} }` : `cd ${q(ref.cwd)} && ${command}`;
}
export function terminalOption(flag: string, value: string | null | undefined, q: (value: string) => string) {
  return value ? ` ${flag} ${q(value)}` : '';
}
export function hookCommand(argv: string[], os = process.platform) {
  const win = os === 'win32';
  return {
    type: 'command',
    shell: win ? 'powershell' : 'bash',
    command: (win ? '& ' : '') + argv.map((v) => quote(v, win)).join(' '),
  };
}
export function claudeOccupied(session: string | null, own: ReadonlySet<number>) {
  if (!session) return false;
  const dir = join(config(), 'sessions');
  let files;
  try {
    files = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
  for (const file of files) {
    if (!file.isFile() || !file.name.endsWith('.json')) continue;
    try {
      const { pid, sessionId } = JSON.parse(readFileSync(join(dir, file.name), 'utf8'));
      if (sessionId !== session || !Number.isInteger(pid) || pid <= 0 || own.has(pid)) continue;
      try {
        process.kill(pid, 0);
        return true;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EPERM') return true;
      }
    } catch {
      /* A registry entry can disappear or be partially written. */
    }
  }
  return false;
}
// Only read this session's top-level transcript under the configured Claude projects directory.
export function transcriptFile(path: string, session: string) {
  if (!/^[a-f\d-]{36}$/i.test(session)) throw Error('無效的 Claude session');
  const root = realpathSync(join(config(), 'projects'));
  const full = realpathSync(path);
  const { relative, sep } = process.platform === 'win32' ? win32 : posix;
  const parts = relative(root, full).split(sep);
  if (parts.length !== 2 || parts[0] === '..' || parts[1] !== session + '.jsonl') throw Error('無效的 transcript 路徑');
  return full;
}
