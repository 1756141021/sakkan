import { sendReply, setReplyText, useReplies } from './replyDraft';
import { useLayoutEffect, useRef } from 'react';
import type { Agent, ThreadSummary } from '@parallel/shared';
import { useThread } from './useThread';
import { run } from '../api/workspace';
import type { Scene, View } from '../canvas/geometry';
import { Avatar } from './AgentMenu';
import { MarkBox } from './Composer';
import { MessageText } from './MessageText';
import { Handoff } from './Handoff';
import { ThreadFrame } from './ThreadFrame';
import { CommentInput } from './Input';
import { selectionLabel, type Rect, type Size } from './model';
export function ThreadCard({
  t,
  agent,
  scene,
  view,
  size,
  bubble,
}: {
  t: ThreadSummary;
  agent: Agent;
  scene: Scene;
  view: View;
  size: Size;
  bubble: Rect;
}) {
  const detail = useThread(t),
    reply = useReplies((s) => s[t.session_id]);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [detail]);
  const session = scene.sessions.find((s) => s.id === t.session_id);
  let n = 0;
  return (
    <>
      {detail?.messages
        .flatMap((m) => m.selections)
        .map((m, i) => (
          <MarkBox key={m.id} r={m.world_rect_json} n={i + 1} view={view} mode="history-mark" />
        ))}
      <ThreadFrame
        session={t.session_id}
        bubble={bubble}
        size={size}
        title={
          <>
            <Avatar kind={agent.kind} />
            <span>
              {agent.name} · {session?.title}
            </span>
            <Handoff
              work={t.work_id}
              session={t.session_id}
              busy={
                session?.writer_mode === 'managed' || (session?.writer_mode === 'attached' && t.state === 'working')
              }
            />
          </>
        }
      >
        {session?.writer_mode === 'attached' && (
          <div className="terminal-notice">正在終端使用中，畫布的留言會在它回完下一句時交給它</div>
        )}
        <div className="thread-messages" ref={list}>
          {detail?.messages.map(({ message: m, selections }) => (
            <article key={m.id}>
              <MessageText message={m} agent={agent} />
              {selections.length > 0 && (
                <div className="comment-tags">
                  {selections.map((mark) => {
                    const tile = scene.items.find((t) => t.id === mark.item_id);
                    return (
                      <span key={mark.id}>
                        {selectionLabel(++n, mark.kind, mark.item_title ?? tile, mark.version_num ?? undefined)}
                      </span>
                    );
                  })}
                </div>
              )}
            </article>
          ))}
          {t.state === 'working' && (
            <div className="typing" aria-label="處理中">
              <i />
              <i />
              <i />
            </div>
          )}
        </div>
        <div className="thread-reply">
          <CommentInput
            value={reply?.text ?? ''}
            onChange={(text) => setReplyText(t.session_id, text)}
            onSend={() => run(() => sendReply(t))}
            disabled={reply?.busy ?? false}
            placeholder="回覆…"
          />
        </div>
      </ThreadFrame>
    </>
  );
}
