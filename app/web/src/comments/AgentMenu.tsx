import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { DEFAULT_SESSION_TITLE, type Agent } from '@parallel/shared';
import type { Scene } from '../canvas/geometry';
import { agentNames, type Target } from './model';
import { useAgentMenu } from './useAgentMenu';
export function Avatar({ kind = 'user' }: { kind?: Agent['kind'] | 'user' }) {
  return (
    <span aria-hidden="true" className={`comment-avatar av-${kind}`}>
      {kind === 'user' ? '妹' : kind === 'pi' ? 'π' : 'C'}
    </span>
  );
}
export function AgentMenu({ scene, target }: { scene: Scene; target: Target }) {
  const { menu, branch, setBranch, left, busy, ref, main, choose, add, create, toggle, position } = useAgentMenu(scene);
  const agent = scene.agents.find((a) => a.id === target.agentId),
    session = scene.sessions.find((s) => s.id === target.sessionId);
  const row = (key: string, content: React.ReactNode) => (
    <div className="branch-row" key={key} data-branch={key} onMouseEnter={() => setBranch(key)}>
      <button onFocus={() => setBranch(key)} onClick={() => setBranch(key)}>
        {content}
        <ChevronRight size={13} />
      </button>
    </div>
  );
  return (
    <div className="agent-picker" ref={ref}>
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
      {menu && (
        <div className="glass agent-menu" ref={main}>
          <div className="agent-rows" onScroll={position}>
            {scene.agents.map((a) =>
              row(
                a.id,
                <>
                  <Avatar kind={a.kind} />
                  <span>
                    {a.name}
                    {agent?.id === a.id && <small>{session?.title ?? DEFAULT_SESSION_TITLE}</small>}
                  </span>
                </>,
              ),
            )}
          </div>
          {row(
            'add',
            <>
              <Plus size={14} />
              <span>{scene.agents.length ? '加入另一個 agent' : '加入 agent'}</span>
            </>,
          )}
          {branch && (
            <div className={'glass agent-sub ' + (left ? 'to-left' : '')}>
              {branch === 'add' ? (
                (Object.keys(agentNames) as Agent['kind'][]).map((k) => (
                  <button key={k} disabled={busy} onClick={() => add(k)}>
                    <Avatar kind={k} />
                    {agentNames[k]}
                  </button>
                ))
              ) : (
                <>
                  {scene.sessions
                    .filter((s) => s.agent_id === branch)
                    .map((s) => (
                      <button
                        key={s.id}
                        aria-pressed={session?.id === s.id}
                        onClick={() => choose({ agentId: branch, sessionId: s.id })}
                      >
                        {s.title}
                      </button>
                    ))}
                  <button disabled={busy} onClick={() => create(branch)}>
                    <Plus size={13} />
                    {DEFAULT_SESSION_TITLE}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
