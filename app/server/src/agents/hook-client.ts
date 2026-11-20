import { readFile } from 'node:fs/promises';
import { rest, type RequestOf } from '@parallel/shared';
import type { BridgeConfig } from './terminal-files.js';
export async function postHook<K extends 'claudeStop' | 'piHeartbeat' | 'piSettled'>(
  config: Pick<BridgeConfig, 'origin' | 'tokenPath'>,
  name: K,
  body: RequestOf<K>['body'],
) {
  const token = await readFile(config.tokenPath, 'utf8');
  const route = rest[name];
  const res = await fetch(new URL(route.path, config.origin), {
    method: route.method,
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) return;
  return route.response.parse(await res.json()) as ReturnType<(typeof rest)[K]['response']['parse']>;
}
