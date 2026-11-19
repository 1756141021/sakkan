import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import type { Agent } from '@parallel/shared';
import type { Scene } from '../canvas/geometry';
import { agentNames, newSessionTitle, type Target } from './model';
import { useAgentMenu } from './useAgentMenu';
export function Avatar({ kind = 'user' }: { kind?: Agent['kind'] | 'user' }) {
  return (
    <span aria-hidden="true" className={`comment-avatar av-${kind}`}>
      {kind === 'user' ? '妹' : kind === 'pi' ? 'π' : 'C'}
    </span>
  );
}
export function AgentMenu({ scene, target }: { scene: Scene; target: Target }) {
  const { menu, branch, setBranch, left, busy, ref, main, choose, add, create, toggle } = useAgentMenu(scene);
  const agent = scene.agents.find((a) => a.id === target.agentId),
    session = scene.sessions.find((s) => s.id === target.sessionId);
  const row = (key: string, content: React.ReactNode, children: React.ReactNode) => (
    <div className="branch-row" key={key} onMouseEnter={() => setBranch(key)}>
      <button onFocus={() => setBranch(key)} onClick={() => setBranch(key)}>
        {content}
        <ChevronRight size={13} />
      </button>
      {branch === key && <div className={'glass agent-sub ' + (left ? 'to-left' : '')}>{children}</div>}
    </div>
  );
  return (
    <div className="agent-picker" ref={ref}>
      <button className="agent-trigger" aria-expanded={menu} onClick={toggle}>
        {agent ? (
          <>
            <Avatar kind={agent.kind} />
            <span>
              {agent.name} · {session?.title ?? newSessionTitle}
            </span>
          </>
        ) : (
          '選擇 agent'
        )}
        <ChevronDown size={12} />
      </button>
      {menu && (
        <div className="glass agent-menu" ref={main}>
          {scene.agents.map((a) =>
            row(
              a.id,
              <>
                <Avatar kind={a.kind} />
                <span>
                  {a.name}
                  {agent?.id === a.id && <small>{session?.title ?? newSessionTitle}</small>}
                </span>
              </>,
              <>
                {scene.sessions
                  .filter((s) => s.agent_id === a.id)
                  .map((s) => (
                    <button
                      key={s.id}
                      aria-pressed={session?.id === s.id}
                      onClick={() => choose({ agentId: a.id, sessionId: s.id })}
                    >
                      {s.title}
                    </button>
                  ))}
                <button disabled={busy} onClick={() => create(a.id)}>
                  <Plus size={13} />
                  新的 session
                </button>
              </>,
            ),
          )}
          {row(
            'add',
            <>
              <Plus size={14} />
              <span>{scene.agents.length ? '加入另一個 agent' : '加入 agent'}</span>
            </>,
            (Object.keys(agentNames) as Agent['kind'][]).map((k) => (
              <button key={k} disabled={busy} onClick={() => add(k)}>
                <Avatar kind={k} />
                {agentNames[k]}
              </button>
            )),
          )}
        </div>
      )}
    </div>
  );
}
