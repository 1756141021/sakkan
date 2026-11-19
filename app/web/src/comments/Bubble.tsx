import { useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import type { Agent, ThreadSummary } from '@parallel/shared';
import { api } from '../api/client';
import { run, select } from '../api/workspace';
import type { Point, View } from '../canvas/geometry';
import { screen } from './model';
import { Avatar } from './AgentMenu';
import { useComments } from './state';
export function Bubble({ thread: t, agent, view }: { thread: ThreadSummary; agent: Agent; view: View }) {
  const drag = useRef<{ from: Point; at: Point; moved: boolean } | null>(null),
    [delta, setDelta] = useState<Point | null>(null);
  const p = screen({ x: t.anchor_x, y: t.anchor_y }, view),
    labels = { waiting: '排隊中，等 agent 來拿', working: '處理中', replied: t.unread ? '有未讀回覆' : '已回覆' };
  function toggle() {
    const s = useComments.getState();
    if (s.sending) return;
    select(null);
    useComments.setState({ threadId: s.threadId === t.id ? null : t.id, draft: null, menu: false, detail: null });
  }
  return (
    <div className="bubble-anchor" style={{ left: p.x + (delta?.x ?? 0), top: p.y + (delta?.y ?? 0) }}>
      <button
        key={t.state === 'replied' ? 'reply' : 'user'}
        className={'comment-bubble ' + t.state}
        aria-label={`${agent.name}：${labels[t.state]}`}
        title={labels[t.state]}
        onClick={(e) => {
          if (e.detail === 0) toggle();
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { from: { x: e.clientX, y: e.clientY }, at: { x: t.anchor_x, y: t.anchor_y }, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const x = e.clientX - d.from.x,
            y = e.clientY - d.from.y;
          if (Math.hypot(x, y) > 4) d.moved = true;
          if (d.moved) setDelta({ x, y });
        }}
        onPointerCancel={() => {
          drag.current = null;
          setDelta(null);
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          if (!d) return;
          drag.current = null;
          setDelta(null);
          if (d.moved) {
            const anchor_x = d.at.x + (e.clientX - d.from.x) / view.scale;
            const anchor_y = d.at.y + (e.clientY - d.from.y) / view.scale;
            run(() =>
              api('patchThread', {
                params: { id: t.work_id, thread_id: t.id },
                body: { anchor_x, anchor_y },
              }),
            );
          } else toggle();
        }}
      >
        <Avatar />
        {t.state === 'working' && <span className="spinner" />}
        {t.state === 'waiting' && (
          <span className="clock">
            <Clock size={8} />
          </span>
        )}
        {t.state === 'replied' && <Avatar kind={agent.kind} />}
        {t.unread && t.state === 'replied' && <i className="reply-dot" />}
      </button>
    </div>
  );
}
