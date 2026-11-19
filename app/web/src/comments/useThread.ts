import { useEffect, useRef } from 'react';
import type { ThreadSummary } from '@parallel/shared';
import { api } from '../api/client';
import { run } from '../api/workspace';
import { useComments } from './state';
export function useThread(t: ThreadSummary) {
  const { work_id: id, id: thread_id } = t;
  const revision = useComments((s) => s.revision),
    detail = useComments((s) => s.detail);
  const loaded = useRef(-1);
  useEffect(() => {
    let live = true;
    loaded.current = -1;
    run(async () => {
      const next = await api('getThread', { params: { id, thread_id } });
      if (live) {
        loaded.current = revision;
        useComments.setState({ detail: next });
      }
    });
    return () => {
      live = false;
    };
  }, [id, thread_id, revision, t.unread]);
  useEffect(() => {
    if (t.unread && detail?.thread.id === thread_id && detail.thread.unread && loaded.current === revision)
      run(() => api('patchThread', { params: { id, thread_id }, body: { unread: false } }));
  }, [detail, revision, id, thread_id, t.unread]);
  return detail;
}
