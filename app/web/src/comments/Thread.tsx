import { sendReply, setReplyText, useReplies } from './replyDraft';
import { useLayoutEffect, useRef } from 'react';
import type { Agent, ThreadSummary } from '@parallel/shared';
import { useThread } from './useThread';
import { run } from '../api/workspace';
import type { Scene, Tile, View } from '../canvas/geometry';
import { Avatar } from './AgentMenu';
import { SelectionMark } from './SelectionMark';
import { MessageText } from './MessageText';
import { Handoff } from './Handoff';
import { ThreadFrame } from './ThreadFrame';
import { ThreadStatus } from './ThreadStatus';
import { PermissionResult } from './PermissionResult';
import { CommentInput } from './Input';
import { selectionLabel, type Rect, type Size } from './model';
export function ThreadCard({
  t,
  agent,
  scene,
  view,
  size,
  bubble,
  tiles,
}: {
  t: ThreadSummary;
  agent: Agent;
  scene: Scene;
  view: View;
  size: Size;
  bubble: Rect;
  tiles?: Map<string, Tile>;
}) {
  const detail = useThread(t),
    reply = useReplies((s) => s[t.session_id]);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [detail, t.state]);
  const session = scene.sessions.find((s) => s.id === t.session_id);
  let n = 0;
  const timeline = detail
    ? [
        ...detail.messages.map(({ message, selections }) => ({
          at: message.created_at,
          id: message.id,
          message,
          selections,
        })),
        ...detail.permissions
          .filter((request) => request.status !== 'pending' && request.answered_at)
          .map((request) => ({ at: request.answered_at!, id: request.id, permission: request })),
      ].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
    : [];
  return (
    <>
      {detail?.messages
        .flatMap((m) => m.selections)
        .map((m, i) => (
          <SelectionMark
            key={m.id}
            n={i + 1}
            selection={m}
            tile={m.item_id ? tiles?.get(m.item_id) : undefined}
            archived={detail.archived_items.find((item) => item.id === m.item_id)}
            view={view}
          />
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
          {timeline.map((row) =>
            'permission' in row ? (
              <PermissionResult key={row.permission.id} request={row.permission} />
            ) : (
              <article key={row.message.id}>
                <MessageText message={row.message} agent={agent} />
                {row.selections.length > 0 && (
                  <div className="comment-tags">
                    {row.selections.map((mark) => {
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
            ),
          )}
          <ThreadStatus state={t.state} working_since={t.working_since} />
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
