import type { Agent } from '@parallel/shared';
import type { AgentAdapter } from './adapter.js';
import { claudeAdapter } from './claude.js';
import { piAdapter } from './pi.js';

export const adapters: Record<Agent['kind'], AgentAdapter> = { 'claude-code': claudeAdapter(), pi: piAdapter() };
