import { dirname } from 'node:path';
import { modelCatalogSchema, type ModelCatalog, type Agent } from '@sakkan/shared';
import type { WorkHandle } from '../works/catalog.js';
import { fail } from '../works/paths.js';
import type { AgentAdapter } from './adapter.js';
import { publicError } from './adapter.js';

const ttl = 600_000;
type Entry = { pending: Promise<ModelCatalog>; expires: number };

export class ModelCache {
  private entries = new Map<string, Entry>();

  get(h: WorkHandle, agentId: Agent['id'], adapter: AgentAdapter, live?: () => Promise<ModelCatalog | undefined>) {
    const key = `${h.id}:${agentId}`;
    const existing = this.entries.get(key);
    if (existing && Date.now() < existing.expires) return existing.pending;
    const entry: Entry = {
      expires: Infinity,
      pending: Promise.resolve()
        .then(async () => {
          const active = await live?.();
          if (active?.current) return active;
          const independent = await adapter.listModels({ cwd: dirname(h.root) });
          // A resumed session may know its model options but not the user's default.
          return active ? { ...active, current: independent.current } : independent;
        })
        .then((data) => {
          const catalog = modelCatalogSchema.parse(data);
          entry.expires = Date.now() + ttl;
          return catalog;
        })
        .catch((error: unknown) => {
          this.entries.delete(key);
          return fail(503, publicError(error));
        }),
    };
    this.entries.set(key, entry);
    return entry.pending;
  }
}
