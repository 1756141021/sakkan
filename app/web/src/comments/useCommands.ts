import { useEffect, useState } from 'react';
import type { Agent, SlashCommand } from '@sakkan/shared';
import { api } from '../api/client';

const ttl = 10 * 60_000;
const empty: SlashCommand[] = [];
const cache = new Map<string, { commands: SlashCommand[]; until: number }>();
const pending = new Map<string, Promise<SlashCommand[]>>();
function cached(key: string) {
  const entry = cache.get(key);
  return entry && entry.until > Date.now() ? entry.commands : undefined;
}
function load(work: string, agent: string, key: string) {
  const existing = pending.get(key);
  if (existing) return existing;
  const request = api('getAgentCommands', { params: { id: work, agent_id: agent } })
    .then(({ commands }) => {
      cache.set(key, { commands, until: Date.now() + ttl });
      return commands;
    })
    .catch(() => empty)
    .finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}
// undefined means loading; [] means no suggestions. A failed request can be retried on the next opening.
export function useAgentCommands(
  workId: string,
  agentId: string | undefined,
  agentKind: Agent['kind'] | undefined,
  enabled: boolean,
) {
  const key = enabled && workId && agentId && agentKind !== 'external' ? `${workId}:${agentId}` : '';
  const [answer, setAnswer] = useState<{ key: string; commands: SlashCommand[] }>();
  useEffect(() => {
    if (!key || !agentId) return;
    let live = true;
    const known = cached(key);
    if (known) setAnswer({ key, commands: known });
    else
      void load(workId, agentId, key).then((commands) => {
        if (live) setAnswer({ key, commands });
      });
    return () => {
      live = false;
    };
  }, [key, workId, agentId]);
  return key ? (answer?.key === key ? answer.commands : cached(key)) : empty;
}
