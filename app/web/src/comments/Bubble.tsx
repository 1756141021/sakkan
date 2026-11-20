import { useLayoutEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import type { Agent, ThreadSummary } from '@parallel/shared';
import { api } from '../api/client';
import { run, select } from '../api/workspace';
import type { Point, Scene, View } from '../canvas/geometry';
import { ThreadCard } from './Thread';
import { clickDistance } from './useOutsideComments';
import { screen, type Size } from './model';
import { Avatar } from './AgentMenu';
import { useComments } from './state';
function BubbleFaces({ thread: t, agent }: { thread: ThreadSummary; agent: Agent }) {
  return (
    <>
      <Avatar />
      {t.state === 'working' && <span className="spinner" />}
      {t.state === 'waiting' && (
        <span className="clock">
          <Clock size={8} />
        </span>
      )}
      {t.state === 'replied' && <Avatar kind={agent.kind} />}
      {t.unread && t.state === 'replied' && <i className="reply-dot" />}
    </>
  );
}
export function Bubble({
  thread: t,
  agent,
  view,
  scene,
  size,
}: {
  thread: ThreadSummary;
  agent: Agent;
  view: View;
  scene: Scene;
  size: Size;
}) {
  const drag = useRef<{ from: Point; at: Point; moved: boolean } | null>(null),
    [delta, setDelta] = useState<Point | null>(null);
  const p = screen({ x: t.anchor_x, y: t.anchor_y }, view),
    labels = { waiting: '排隊中，等 agent 來拿', working: '處理中', replied: t.unread ? '有未讀回覆' : '已回覆' };
  const button = useRef<HTMLButtonElement>(null),
    [dimensions, setDimensions] = useState({ w: 0, h: 0 });
  const opened = useComments((s) => s.threadId === t.id);
  useLayoutEffect(() => {
    if (opened && button.current) setDimensions({ w: button.current.offsetWidth, h: button.current.offsetHeight });
  }, [opened, t.state]);
  const anchor = { x: p.x + (delta?.x ?? 0), y: p.y + (delta?.y ?? 0) };
  function toggle() {
    const s = useComments.getState();
    if (s.sending) return;
    select(null);
    useComments.setState({ threadId: s.threadId === t.id ? null : t.id, hidden: true, menu: false, detail: null });
  }
  return (
    <>
      <div className="bubble-anchor" style={{ left: anchor.x, top: anchor.y }}>
        <button
          ref={button}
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
            if (Math.hypot(x, y) >= clickDistance) d.moved = true;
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
          <BubbleFaces thread={t} agent={agent} />
        </button>
      </div>
      {opened && (
        <ThreadCard
          scene={scene}
          size={size}
          t={t}
          agent={agent}
          view={view}
          bubble={{ ...anchor, ...dimensions, y: anchor.y - dimensions.h }}
        />
      )}
    </>
  );
}
