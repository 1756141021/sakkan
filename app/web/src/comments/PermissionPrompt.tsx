import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useUiScale, layoutSize, layoutRect } from '../ui/scale';
import { answerPermission } from './permissionAnswer';
import type { Agent, PermissionRequest } from '@sakkan/shared';
import type { Point } from '../canvas/geometry';
import { Avatar } from './AgentMenu';
import { panelPosition, type Rect, type Size } from './model';

type Props = {
  requests: PermissionRequest[];
  workId: string;
  agent: Agent['kind'];
  agentName: string;
  sessionTitle: string;
  bubble: Rect;
  threadOpen: boolean;
  size: Size;
};

export function keepPermissionOpen(
  event: Pick<KeyboardEvent, 'key' | 'preventDefault' | 'stopPropagation'> | Pick<PointerEvent, 'stopPropagation'>,
) {
  if ('key' in event && event.key === 'Escape') event.preventDefault();
  event.stopPropagation();
}

export function permissionPosition(
  bubble: Rect,
  size: Size,
  height: number,
  threadOpen: boolean,
): Point & { width: number } {
  const margin = 12;
  const width = Math.min(340, Math.max(160, size.width - margin * 2));
  const thread = panelPosition(bubble, size, 0);
  const leftCandidate = bubble.x - width - 10;
  const rightCandidate = bubble.x + bubble.w + 10;
  const preferred = threadOpen ? (thread.left > bubble.x ? leftCandidate : rightCandidate) : rightCandidate;
  const alternative = preferred === rightCandidate ? leftCandidate : rightCandidate;
  const fits = (left: number) => left >= margin && left + width <= size.width - margin;
  const left = fits(preferred) ? preferred : fits(alternative) ? alternative : preferred;
  return {
    x: Math.max(margin, Math.min(size.width - width - margin, left)),
    y: Math.max(margin, Math.min(size.height - height - margin, bubble.y + (bubble.h - height) / 2)),
    width,
  };
}

export function PermissionPrompt({ requests, ...props }: Props) {
  const request = requests[0];
  return request ? (
    <PermissionCard
      key={`${props.workId}:${request.id}`}
      request={request}
      remaining={requests.length - 1}
      {...props}
    />
  ) : null;
}

function PermissionCard({
  request,
  remaining,
  workId,
  agent,
  agentName,
  sessionTitle,
  bubble,
  threadOpen,
  size,
}: Omit<Props, 'requests'> & { request: PermissionRequest; remaining: number }) {
  const [height, setHeight] = useState(0);
  const [sending, setSending] = useState<string | null>(null);
  const [error, setError] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const defaultButton = useRef<HTMLButtonElement>(null);
  const options = request.options_json;
  const focused =
    options.find((option) => option.id === request.default_option && option.role === 'deny') ?? options[0];

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => setHeight(el.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    defaultButton.current?.focus();
  }, [focused?.id]);
  const zoom = useUiScale(),
    viewport = layoutSize(size, zoom);
  const position = permissionPosition(layoutRect(bubble, zoom), viewport, height, threadOpen);
  const detailLines = request.detail.split('\n').length;
  const answer = async (optionId: string) => {
    if (sending) return;
    setSending(optionId);
    setError('');
    try {
      await answerPermission(workId, request.id, optionId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '送出失敗，請再試一次');
      setSending(null);
    }
  };
  return (
    <div
      ref={root}
      className="comment-stack permission-stack"
      style={{ zoom, left: position.x, top: position.y, width: position.width }}
      onPointerDown={keepPermissionOpen}
      onPointerUp={keepPermissionOpen}
      onKeyDown={keepPermissionOpen}
    >
      <section
        className="panel glass permission-card"
        style={{ maxHeight: Math.max(0, viewport.height - 24) }}
        aria-label="權限詢問"
        aria-modal="true"
        role="dialog"
      >
        <div className="permission-session">
          <Avatar kind={agent} />
          <span>
            {agentName} · {sessionTitle}
          </span>
        </div>
        <div className="permission-heading">
          <h2>{request.title}</h2>
          {remaining > 0 && <small>還有 {remaining} 個</small>}
        </div>
        {request.detail && (
          <div className="permission-detail" title={request.detail} data-lines={detailLines}>
            {request.detail}
          </div>
        )}
        <div className={'permission-options' + (options.length > 4 ? ' vertical' : '')}>
          {options.map((option) => (
            <button
              key={option.id}
              ref={focused?.id === option.id ? defaultButton : undefined}
              className={`permission-option ${option.role}`}
              data-default-option={focused?.id === option.id ? option.id : undefined}
              disabled={sending !== null}
              onClick={() => void answer(option.id)}
            >
              {sending === option.id ? <span className="spinner" aria-label="送出中" /> : option.label}
            </button>
          ))}
        </div>
        {error && (
          <div role="alert" className="permission-error">
            {error}
          </div>
        )}
      </section>
    </div>
  );
}
