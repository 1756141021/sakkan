import type { CanvasEvent } from '@parallel/shared';
import type { Scene } from '../canvas/geometry';
import { useComments } from '../comments/state';

function upsert<T extends { id: string }>(rows: T[], next: T) {
  return rows.some((r) => r.id === next.id) ? rows.map((r) => (r.id === next.id ? next : r)) : [...rows, next];
}
export function commentEvent(scene: Scene, e: CanvasEvent): Scene | null {
  switch (e.type) {
    case 'agent.updated':
      return { ...scene, agents: upsert(scene.agents, e.payload) };
    case 'session.updated':
      return { ...scene, sessions: upsert(scene.sessions, e.payload) };
    case 'thread.updated': {
      const t = e.payload,
        old = scene.threads.find((row) => row.id === t.id),
        agent = scene.sessions.find((s) => s.id === t.session_id)?.agent_id;
      if (!agent) return null;
      return {
        ...scene,
        threads: upsert(scene.threads, {
          ...t,
          last_user_message_at: old?.last_user_message_at ?? t.created_at,
          agent_id: agent,
          state: old?.state ?? 'waiting',
        }),
      };
    }
    case 'message.created': {
      const m = e.payload;
      if (useComments.getState().threadId === m.thread_id) useComments.setState((s) => ({ revision: s.revision + 1 }));
      return {
        ...scene,
        threads: scene.threads.map((t) =>
          t.id === m.thread_id
            ? {
                ...t,
                last_user_message_at: m.role === 'user' ? m.created_at : t.last_user_message_at,
                state: m.role === 'agent' ? 'replied' : m.status === 'claimed' ? 'working' : 'waiting',
              }
            : t,
        ),
      };
    }
    default:
      return null;
  }
}
