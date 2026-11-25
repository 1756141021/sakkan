import { useLayoutEffect, useRef, useState } from 'react';
import { Clock, SquareTerminal } from 'lucide-react';
import type { Agent, ThreadSummary } from '@parallel/shared';
import { select } from '../api/workspace';
import type { Scene, View } from '../canvas/geometry';
import { ThreadCard } from './Thread';
import { useBubbleDrag } from './useBubbleDrag';
import { type Size } from './model';
import { Avatar } from './AgentMenu';
import { useComments, viewThread } from './state';
function BubbleFaces({ thread: t, agent, attached }: { thread: ThreadSummary; agent: Agent; attached: boolean }) {
  return (
    <>
      <Avatar />
      {t.state === 'working' && <span className="spinner" />}
      {(attached || t.state === 'waiting') && (
        <span className="clock">
          {attached ? <SquareTerminal size={10} aria-label="正在終端使用中" /> : <Clock size={8} />}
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
  const labels = {
    skipped: '未送出',
    waiting: '排隊中，等 agent 來拿',
    working: '處理中',
    asking: '等你允許',
    replied: t.unread ? '有未讀回覆' : '已回覆',
  };
  const button = useRef<HTMLButtonElement>(null),
    [dimensions, setDimensions] = useState({ w: 0, h: 0 });
  const opened = useComments((s) => s.threadId === t.id);
  useLayoutEffect(() => {
    if (opened && button.current) setDimensions({ w: button.current.offsetWidth, h: button.current.offsetHeight });
  }, [opened, t.state]);
  const { anchor, handlers } = useBubbleDrag(t, view, toggle);
  function toggle() {
    const s = useComments.getState();
    if (s.sending) return;
    select(null);
    viewThread(s.threadId === t.id ? null : t.id);
  }
  return (
    <>
      <div className="bubble-anchor" style={{ left: anchor.x, top: anchor.y }}>
        <button
          ref={button}
          data-thread={t.id}
          className={'comment-bubble ' + t.state}
          aria-label={`${agent.name}：${labels[t.state]}`}
          title={labels[t.state]}
          onClick={(e) => {
            if (e.detail === 0) toggle();
          }}
          {...handlers}
        >
          <BubbleFaces
            thread={t}
            agent={agent}
            attached={scene.sessions.some((s) => s.id === t.session_id && s.writer_mode === 'attached')}
          />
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
