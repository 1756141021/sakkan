import { BUILTIN_AGENT_KINDS, type BuiltinAgentKind } from '@sakkan/shared';
import { commandOnPath } from '../platform/agent-command.js';

export function installedAgentDiscovery() {
  let expires = 0;
  let kinds: BuiltinAgentKind[] = [];
  return () => {
    const time = Date.now();
    if (time >= expires) {
      kinds = BUILTIN_AGENT_KINDS.filter((kind) => commandOnPath(kind === 'claude-code' ? 'claude' : kind));
      expires = time + 30_000;
    }
    return kinds;
  };
}
