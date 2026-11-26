import { useEffect } from 'react';
import { api } from '../api/client';
import { run } from '../api/workspace';
import { useComments } from '../comments/state';
import type { Tile } from './geometry';
import { mediaTile } from './media/session';
export function operatingIds(
  items: Tile[],
  gesture: string | string[] | null,
  pen: string | null,
  work: string,
  comments: ReturnType<typeof useComments.getState>,
) {
  const ids = new Set([...(Array.isArray(gesture) ? gesture : [gesture]), pen].filter((s): s is string => !!s));
  const { draft, hidden, drawing, picking } = comments;
  const marks = draft?.workId === work && !hidden && !drawing && !picking ? draft.marks : [];
  for (const m of marks) {
    const t = items.find((t) => t.id === m.item_id);
    if (t && mediaTile(t)) ids.add(t.id);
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
export function usePresence(id: string, items: Tile[], gesture: string | string[] | null, pen: string | null) {
  const key = useComments((s) => operatingIds(items, gesture, pen, id, s).join(','));
  useEffect(() => reportPresence(id, key ? key.split(',') : []), [id, key]);
  useEffect(
    () => () => {
      run(() => api('putPresence', { params: { id }, body: { item_ids: [] } }, true));
    },
    [id],
  );
}
