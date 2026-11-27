import { useRef, type KeyboardEvent, type ReactNode, type MouseEvent } from 'react';
import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { AGENT_INFO, AGENT_KINDS, DEFAULT_SESSION_TITLE, type Agent } from '@sakkan/shared';
import type { Scene, Point } from '../canvas/geometry';
import { edited } from '../ui/WorkRow';
import { agentSessions, type Target } from './model';
import { useAgentMenu } from './useAgentMenu';
export function Avatar({ kind = 'user' }: { kind?: Agent['kind'] | 'user' }) {
  const info = kind === 'user' ? undefined : AGENT_INFO[kind];
  return (
    <span
      aria-hidden="true"
      className={`comment-avatar av-${kind}`}
      style={info && 'avatarStyle' in info ? info.avatarStyle : undefined}
    >
      {info?.avatar ?? '妹'}
    </span>
  );
}
function keys(e: KeyboardEvent, open: (id: string | null) => void) {
  const root = e.currentTarget,
    button = (e.target as HTMLElement).closest('button'),
    sub = button?.closest('.agent-sub');
  const rows = Array.from(
    root.querySelectorAll<HTMLButtonElement>(sub ? '.agent-sub button:not(:disabled)' : '.branch-row > button'),
  );
  const i = button ? rows.indexOf(button) : -1;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp')
    rows[
      ((i < 0 && e.key === 'ArrowUp' ? 0 : i) + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
    ]?.focus();
  else if (!sub && (e.key === 'ArrowRight' || e.key === 'Enter')) {
    const id = (button ?? rows[0])?.parentElement?.dataset.branch;
    if (!id) return;
    open(id);
    requestAnimationFrame(() => root.querySelector<HTMLButtonElement>('.agent-sub button')?.focus());
  } else if (sub && e.key === 'ArrowLeft') {
    root.querySelector<HTMLButtonElement>('.branch-row.active > button')?.focus();
    open(null);
  } else return;
  e.preventDefault();
}
function Branch({
  id,
  active,
  hover,
  open,
  children,
}: {
  id: string;
  active: boolean;
  hover: (e: MouseEvent) => void;
  open: () => void;
  children: ReactNode;
}) {
  return (
    <div className={'branch-row' + (active ? ' active' : '')} data-branch={id} onMouseMove={hover} onMouseEnter={hover}>
      <button onClick={open}>
        {children}
        <ChevronRight size={13} />
      </button>
    </div>
  );
}
type BranchMenu = Pick<ReturnType<typeof useAgentMenu>, 'busy' | 'add' | 'create' | 'choose' | 'left'> & {
  branch: string;
  scene: Scene;
  target: Target;
  context: boolean;
};
function SubMenu({ branch, scene, target, context, left, busy, add, choose, create }: BranchMenu) {
  return (
    <div className={'glass agent-sub ' + (left ? 'to-left' : '')}>
      {branch === 'add' ? (
        AGENT_KINDS.map((k) => (
          <button key={k} disabled={busy} onClick={() => add(k)}>
            <Avatar kind={k} />
            {AGENT_INFO[k].name}
          </button>
        ))
      ) : (
        <>
          {context && <small>{scene.agents.find((a) => a.id === branch)?.name} 的 session</small>}
          {agentSessions(scene.sessions, branch).map((s) => (
            <button
              key={s.id}
              aria-pressed={!context && target.sessionId === s.id}
              onClick={() => choose({ agentId: branch, sessionId: s.id })}
            >
              <span>{s.title}</span>
              {context && <time dateTime={s.updated_at}>{edited(s.updated_at)}</time>}
            </button>
          ))}
          <button disabled={busy} onClick={() => create(branch)}>
            <Plus size={13} />
            {DEFAULT_SESSION_TITLE}
          </button>
        </>
      )}
    </div>
  );
}
export function AgentMenu({ scene, target, context = false }: { scene: Scene; target: Target; context?: boolean }) {
  const { menu, branch, setBranch, left, busy, ref, main, choose, add, create, toggle, position } = useAgentMenu(
    scene,
    context,
  );
  const last = useRef<Point | null>(null);
  const agent = scene.agents.find((a) => a.id === target.agentId),
    session = scene.sessions.find((s) => s.id === target.sessionId);
  const row = (id: string, body: ReactNode) => (
    <Branch
      key={id}
      id={id}
      active={id === branch}
      open={() => setBranch(id)}
      hover={(e) => {
        const at = { x: e.clientX, y: e.clientY },
          from = last.current,
          sub = main.current?.querySelector('.agent-sub')?.getBoundingClientRect();
        if (branch && branch !== id && from && sub) {
          const edge = left ? sub.right : sub.left,
            t = (at.x - from.x) / (edge - from.x);
          if (t > 0 && t < 1 && at.y >= from.y + t * (sub.top - from.y) && at.y <= from.y + t * (sub.bottom - from.y))
            return;
        }
        last.current = at;
        if (id !== 'add' || !context) setBranch(id);
      }}
    >
      {body}
    </Branch>
  );
  return (
    <div className={'agent-picker' + (context ? ' context-picker' : '')} ref={ref}>
      {!context && (
        <button className="agent-trigger" aria-expanded={menu} onClick={toggle}>
          {agent ? (
            <>
              <Avatar kind={agent.kind} />
              <span>
                {agent.name} · {session?.title ?? DEFAULT_SESSION_TITLE}
              </span>
            </>
          ) : (
            '選擇 agent'
          )}
          <ChevronDown size={12} />
        </button>
      )}
      {menu && (
        <div
          className={'glass agent-menu' + (context ? ' context-agent-menu' : '')}
          ref={main}
          tabIndex={-1}
          onKeyDown={(e) => keys(e, setBranch)}
        >
          {context && scene.agents.length > 0 && <small>交給誰？</small>}
          <div className="agent-rows" onScroll={position}>
            {scene.agents.map((a) =>
              row(
                a.id,
                <>
                  <Avatar kind={a.kind} />
                  <span>
                    {a.name}
                    {!context && agent?.id === a.id && <small>{session?.title ?? DEFAULT_SESSION_TITLE}</small>}
                  </span>
                </>,
              ),
            )}
          </div>
          {row(
            'add',
            <>
              <Plus size={14} />
              <span>{context || scene.agents.length ? '加入另一個 agent' : '加入 agent'}</span>
            </>,
          )}
          {branch && <SubMenu {...{ branch, scene, target, context, left, busy, add, choose, create }} />}
        </div>
      )}
    </div>
  );
}
