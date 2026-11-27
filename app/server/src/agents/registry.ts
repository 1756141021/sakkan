import type { Agent } from '@sakkan/shared';
import type { AgentAdapter } from './adapter.js';
import { claudeAdapter } from './claude.js';
import { piAdapter } from './pi.js';
import { acpAdapter } from './acp.js';
import { codexAdapter } from './codex.js';

export const adapters: Record<Agent['kind'], AgentAdapter> = {
  'claude-code': claudeAdapter(),
  codex: codexAdapter(),
  pi: piAdapter(),
  agy: acpAdapter({ kind: 'agy', command: 'agy', args: ['acp'] }),
};
