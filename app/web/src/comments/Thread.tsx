import { ulid } from 'ulid';
import { useLayoutEffect, useRef, useState } from 'react';
import type { Agent, ThreadSummary } from '@parallel/shared';
import { useThread } from './useThread';
import { postMessage } from '../api/discussion';
import { run } from '../api/workspace';
import type { Scene, View } from '../canvas/geometry';
import { Avatar } from './AgentMenu';
import { MarkBox } from './Composer';
import { ThreadFrame } from './ThreadFrame';
import { CommentInput } from './Input';
import { remainingText, selectionLabel, type Rect, type Size } from './model';
function useReply(t: ThreadSummary) {
  const retry = useRef<{ key: string; text: string } | null>(null),
    [text, setText] = useState(''),
    [busy, setBusy] = useState(false);
  const send = () =>
    run(async () => {
      if (!text.trim() || busy) return;
      setBusy(true);
      try {
        const sent = (retry.current ??= { key: ulid(), text });
        await postMessage(t.work_id, {
          client_key: sent.key,
          text: sent.text.trim(),
          selections: [],
          session_id: t.session_id,
          anchor_x: t.anchor_x,
          anchor_y: t.anchor_y,
        });
        retry.current = null;
        setText((current) => remainingText(current, sent.text));
      } finally {
        setBusy(false);
      }
    });
  return { text, setText, busy, send };
}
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
    { text, setText, busy, send } = useReply(t);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [detail]);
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
              {agent.name} · {scene.sessions.find((s) => s.id === t.session_id)?.title}
            </span>
          </>
        }
      >
        <div className="thread-messages" ref={list}>
          {detail?.messages.map(({ message: m, selections }) => (
            <article key={m.id}>
              <small className={m.role === 'agent' ? `author-${agent.kind}` : ''}>
                {m.role === 'user' ? '妹妹' : (m.author ?? agent.name)}
              </small>
              <p>{m.text}</p>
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
          <CommentInput value={text} onChange={setText} onSend={send} disabled={busy} placeholder="回覆…" />
        </div>
      </ThreadFrame>
    </>
  );
}
