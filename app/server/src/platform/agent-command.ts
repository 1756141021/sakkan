import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { basename, delimiter, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { AgentFailure } from '../agents/adapter.js';

type Command = { command: string; args: string[] };
function executable(path: string) {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}
// Menu discovery is PATH-only. Never inspect a shim's contents or execute it.
export function commandOnPath(name: string, env = process.env) {
  const suffixes =
    process.platform === 'win32'
      ? (env.PATHEXT || '.COM;.EXE;.BAT;.CMD;.PS1')
          .split(';')
          .map((ext) => ext.trim())
          .filter((ext) => /^\.\w+$/.test(ext))
      : [''];
  return (env.PATH ?? '').split(delimiter).some((entry) => {
    const dir = entry.replace(/^"(.*)"$/, '$1');
    return !!dir && suffixes.some((suffix) => executable(join(dir, name + suffix)));
  });
}
// Resolve npm's declared bin instead of feeding arguments through cmd.exe.
const npmPackages = new Map([
  ['claude', '@anthropic-ai/claude-code'],
  ['pi', '@earendil-works/pi-coding-agent'],
  ['codex', '@openai/codex'],
]);
function npmBin(shim: string, name: string, pkg: string) {
  const dir = dirname(shim);
  const roots = [join(dir, 'node_modules', pkg)];
  if (basename(dir) === '.bin') roots.push(join(dirname(dir), pkg));
  for (const root of roots) {
    try {
      const { bin } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
      const entry = resolve(root, typeof bin === 'string' ? bin : bin[name]);
      if (executable(entry)) return entry;
    } catch {
      /* Non-npm shims are not executed. */
    }
  }
}
export function agentCommand(name: string, searchPath = process.env.PATH ?? ''): Command {
  const windows = process.platform === 'win32';
  const dirs = [
    ...searchPath
      .split(delimiter)
      .map((d) => d.replace(/^"(.*)"$/, '$1'))
      .filter(isAbsolute),
    join(homedir(), '.local', 'bin'),
    ...(windows && name === 'agy' && process.env.LOCALAPPDATA ? [join(process.env.LOCALAPPDATA, 'agy', 'bin')] : []),
  ];
  const pkg = npmPackages.get(name);
  for (const dir of dirs)
    for (const suffix of windows ? (pkg ? ['.exe', '.cmd'] : ['.exe']) : ['']) {
      const path = join(dir, name + suffix);
      if (!executable(path)) continue;
      const entry = suffix === '.cmd' && pkg ? npmBin(path, name, pkg) : path;
      if (!entry) continue;
      return /\.[cm]?js$/i.test(extname(entry))
        ? { command: process.execPath, args: [entry] }
        : { command: entry, args: [] };
    }
  throw new AgentFailure(`找不到 ${name} 指令，請確認已安裝並加入 PATH`);
}
