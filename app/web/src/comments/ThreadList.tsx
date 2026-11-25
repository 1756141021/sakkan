import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import type { ThreadSummary } from '@parallel/shared';
import type { Point, Scene } from '../canvas/geometry';
import { edited } from '../ui/WorkRow';
import { Avatar } from './AgentMenu';
import type { Size } from './model';
import './thread-list.css';

function Status({ thread: t }: { thread: ThreadSummary }) {
  if (t.state === 'asking')
    return (
      <b className="asking-mark" aria-label="等你允許">
        !
      </b>
    );
  if (t.state === 'waiting') return <Clock size={12} aria-label="排隊中" />;
  if (t.state === 'working') return <i className="spinner" aria-label="處理中" />;
  return t.state === 'replied' && t.unread ? <i className="dot" aria-label="未讀回覆" /> : null;
}
function nextRow(root: HTMLElement, step: number) {
  const buttons = Array.from(root.querySelectorAll('button'));
  if (!buttons.length) return;
  const focus = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const from = focus < 0 && step < 0 ? 0 : focus;
  buttons[(from + step + buttons.length) % buttons.length].focus();
}
export function ThreadList({
  scene,
  at,
  size,
  choose,
  close,
}: {
  scene: Scene;
  at: Point;
  size: Size;
  choose: (id: string) => void;
  close: () => void;
}) {
  const root = useRef<HTMLDivElement>(null),
    [height, setHeight] = useState(0);
  const rows = [...scene.threads].sort(
    (a, b) => b.last_message.created_at.localeCompare(a.last_message.created_at) || b.id.localeCompare(a.id),
  );
  useLayoutEffect(() => {
    const el = root.current!;
    const measure = () => setHeight(el.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.focus({ preventScroll: true });
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [close]);
  const width = Math.min(280, size.width - 24);
  return (
    <div
      className="glass thread-list"
      ref={root}
      tabIndex={-1}
      role="menu"
      aria-label="對話"
      style={{ width, left: Math.min(at.x, size.width - width), top: Math.min(at.y, size.height - height) }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          nextRow(root.current!, e.key === 'ArrowDown' ? 1 : -1);
        } else if (e.key === 'Enter' && e.target === root.current && rows.length) {
          e.preventDefault();
          choose(rows[0].id);
        }
      }}
    >
      {rows.length ? (
        <>
          <div className="list-heading">對話</div>
          {rows.map((t) => {
            const agent = scene.agents.find((a) => a.id === t.agent_id),
              session = scene.sessions.find((s) => s.id === t.session_id);
            return (
              <button key={t.id} role="menuitem" onClick={() => choose(t.id)}>
                <Avatar kind={agent?.kind} />
                <span className="list-copy">
                  <span>
                    {agent?.name} · {session?.title}
                  </span>
                  <small>{t.last_message.text}</small>
                </span>
                <span className="list-meta">
                  <time dateTime={t.last_message.created_at}>{edited(t.last_message.created_at)}</time>
                  <Status thread={t} />
                </span>
              </button>
            );
          })}
        </>
      ) : (
        <div className="list-empty">這張畫布還沒有對話</div>
      )}
    </div>
  );
}
