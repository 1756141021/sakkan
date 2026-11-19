import { useEffect, useRef, useState } from 'react';
import type { ThreadSummary } from '@parallel/shared';
import { api } from '../api/client';
import { run } from '../api/workspace';
import type { Tile } from '../canvas/geometry';
import { useComments } from './state';
export function useThread(t: ThreadSummary, items: Tile[]) {
  const { work_id: id, id: thread_id } = t;
  const revision = useComments((s) => s.revision),
    detail = useComments((s) => s.detail);
  const [versions, setVersions] = useState(new Map<string, number>()),
    loaded = useRef(new Set<string>());
  useEffect(() => {
    let live = true;
    run(async () => {
      const next = await api('getThread', { params: { id, thread_id } });
      if (live) useComments.setState({ detail: next });
    });
    return () => {
      live = false;
    };
  }, [id, thread_id, revision]);
  useEffect(() => {
    if (t.unread) run(() => api('patchThread', { params: { id, thread_id }, body: { unread: false } }));
  }, [id, thread_id, t.unread]);
  useEffect(() => {
    for (const { selections } of detail?.messages ?? [])
      for (const m of selections) {
        const item_id = m.item_id;
        if (
          !item_id ||
          !m.version_id ||
          items.find((t) => t.id === item_id)?.current_version_id === m.version_id ||
          loaded.current.has(item_id)
        )
          continue;
        loaded.current.add(item_id);
        run(async () => {
          const rows = await api('listVersions', { params: { id, item_id } });
          setVersions((prev) => new Map([...prev, ...rows.map((v) => [v.id, v.num] as const)]));
        });
      }
  }, [id, detail, items]);
  return { detail, versions };
}
