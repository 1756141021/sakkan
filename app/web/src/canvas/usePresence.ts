import { useEffect } from 'react';
import { api } from '../api/client';
import { run } from '../api/workspace';
import { useComments } from '../comments/state';
import type { Mark } from '../comments/model';
import type { Tile } from './geometry';
export function operatingIds(
  items: Tile[],
  selected: string | null,
  gesture: string | null,
  pen: string | null,
  marks: Mark[],
) {
  const ids = new Set([selected, gesture, pen].filter((s): s is string => !!s));
  for (const m of marks) {
    const t = items.find((t) => t.id === m.item_id);
    if (t?.kind === 'image') ids.add(t.id);
    if (t?.kind === 'stroke' && t.parent_id) ids.add(t.parent_id);
  }
  return [...ids].sort();
}
export function reportPresence(id: string, item_ids: string[]) {
  const send = () => run(() => api('putPresence', { params: { id }, body: { item_ids } }));
  send();
  if (item_ids.length) {
    const timer = setInterval(send, 2000);
    return () => clearInterval(timer);
  }
}
export function usePresence(
  id: string,
  items: Tile[],
  selected: string | null,
  gesture: string | null,
  pen: string | null,
) {
  const marks = useComments((s) => (s.draft?.workId === id && !s.hidden ? s.draft.marks : undefined));
  const key = operatingIds(items, selected, gesture, pen, marks ?? []).join(',');
  useEffect(() => reportPresence(id, key ? key.split(',') : []), [id, key]);
  useEffect(
    () => () => {
      run(() => api('putPresence', { params: { id }, body: { item_ids: [] } }, true));
    },
    [id],
  );
}
