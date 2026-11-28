import { useEffect, useState } from 'react';
import type { SlashCommand } from '@sakkan/shared';
import { api } from '../api/client';

const ttl = 10 * 60_000;
const cache = new Map<string, { commands: SlashCommand[]; until: number }>();
const pending = new Map<string, Promise<SlashCommand[]>>();
const keyOf = (work: string, agent: string) => `${work}:${agent}`;
function cached(key: string) {
  const entry = cache.get(key);
  return entry && entry.until > Date.now() ? entry.commands : undefined;
}
function load(work: string, agent: string, refresh = false) {
  const key = keyOf(work, agent);
  const existing = pending.get(key);
  if (existing) return existing;
  const known = cached(key);
  if (!refresh && known) return Promise.resolve(known);
  const request = api('getAgentCommands', {
    params: { id: work, agent_id: agent },
    ...(refresh && { query: { refresh: '1' } }),
  })
    .then(({ commands }) => {
      cache.set(key, { commands, until: Date.now() + ttl });
      return commands;
    })
    .finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

export function usePreloadCommands(work: string, agent: string | undefined) {
  useEffect(() => {
    if (work && agent) void load(work, agent).catch(() => {}); // Opening the menu can retry.
  }, [work, agent]);
}

// Mounted per open menu. undefined is loading; null lets a raw command through on failure.
export function useAgentCommands(work: string, agent: string) {
  const [commands, setCommands] = useState<SlashCommand[] | null | undefined>(() => cached(keyOf(work, agent)));
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    let live = true;
    void load(work, agent).then(
      (found) => {
        if (live) setCommands(found);
      },
      () => {
        if (live) setCommands((shown) => shown ?? null);
      },
    );
    return () => {
      live = false;
    };
  }, [work, agent]);
  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      setCommands(await load(work, agent, true));
    } catch {
      // Keep the displayed catalog usable; the next click retries.
    } finally {
      setRefreshing(false);
    }
  }
  return { commands, refreshing, refresh };
}
