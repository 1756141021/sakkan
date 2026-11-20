import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { delimiter, dirname, extname, isAbsolute, join, resolve } from 'node:path';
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
// Resolve npm's declared bin instead of feeding arguments through cmd.exe.
function npmBin(shim: string, name: 'claude' | 'pi') {
  const pkg = name === 'pi' ? '@earendil-works/pi-coding-agent' : '@anthropic-ai/claude-code';
  const root = join(dirname(shim), 'node_modules', pkg);
  try {
    const { bin } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    const entry = resolve(root, typeof bin === 'string' ? bin : bin[name]);
    if (executable(entry)) return entry;
  } catch {
    /* Non-npm shims are not executed. */
  }
}
export function agentCommand(name: 'claude' | 'pi', searchPath = process.env.PATH ?? ''): Command {
  const windows = process.platform === 'win32';
  const dirs = [
    ...searchPath
      .split(delimiter)
      .map((d) => d.replace(/^"(.*)"$/, '$1'))
      .filter(isAbsolute),
    join(homedir(), '.local', 'bin'),
  ];
  for (const dir of dirs)
    for (const suffix of windows ? ['.exe', '.cmd'] : ['']) {
      const path = join(dir, name + suffix);
      if (!executable(path)) continue;
      const entry = suffix === '.cmd' ? npmBin(path, name) : path;
      if (!entry) continue;
      return /\.[cm]?js$/i.test(extname(entry))
        ? { command: process.execPath, args: [entry] }
        : { command: entry, args: [] };
    }
  throw new AgentFailure(`找不到 ${name} 指令，請確認已安裝並加入 PATH`);
}
