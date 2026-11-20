import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, History } from 'lucide-react';
import type { HistoryStep } from '@parallel/shared';
import { api } from '../api/client';
import { actorAgent, historyTitle, toggleNotes, useAgentView } from '../api/agentView';
import { historyAction, run, select, useSpace } from '../api/workspace';
import { Avatar } from '../comments/AgentMenu';
import { usePanTo } from '../canvas/usePanTo';
import { screenPoint } from '../canvas/pen/geometry';
import { edited } from './WorkRow';
import { Panel } from './components';
import { useMenu } from './useMenu';
const pageSize = 50;
function useHistoryPages(id: string) {
  const [rows, setRows] = useState<HistoryStep[]>([]),
    [pages, setPages] = useState(1),
    [more, setMore] = useState(false);
  const conflict = useAgentView((s) => s.conflict),
    revision = useAgentView((s) => s.historyRevision);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    setMore(false);
    run(async () => {
      const list: HistoryStep[] = [];
      let page: HistoryStep[];
      do {
        page = await api('listHistory', { params: { id }, query: { before: list.at(-1)?.id, limit: pageSize } });
        if (!live) return;
        list.push(...page);
      } while (
        page.length === pageSize &&
        (list.length < pages * pageSize || (conflict?.work === id && !list.some((r) => r.id === conflict.step)))
      );
      setRows(list);
      setMore(page.length === pageSize);
    });
    return () => {
      live = false;
    };
  }, [id, pages, revision, conflict]);
  useEffect(() => {
    if (conflict?.work !== id) return;
    const row = panel.current?.querySelector<HTMLElement>(`[data-step="${conflict.step}"]`);
    if (!row) return;
    row.scrollIntoView({ block: 'nearest' });
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      row.animate(
        [
          { backgroundColor: 'var(--accent-fill)' },
          { backgroundColor: 'var(--accent)' },
          { backgroundColor: 'transparent' },
        ],
        650,
      );
    setPages(Math.max(1, Math.ceil(rows.length / pageSize)));
    useAgentView.setState({ conflict: null });
  }, [id, conflict, rows]);
  function loadMore() {
    if (more) {
      setMore(false);
      setPages(Math.ceil(rows.length / pageSize) + 1);
    }
  }
  return { rows, panel, loadMore };
}
function HistoryPanel({ id }: { id: string }) {
  const { rows, panel, loadMore } = useHistoryPages(id),
    scene = useSpace((s) => s.scene)!,
    { pan } = usePanTo();
  function jump(step: HistoryStep) {
    let t = step.item_ids.map((id) => scene.items.find((t) => t.id === id)).find(Boolean);
    if (t?.kind === 'stroke') t = scene.items.find((i) => i.id === t!.parent_id);
    if (t) pan(screenPoint({ x: 0.5, y: 0.5 }, t, useSpace.getState().view));
  }
  return (
    <Panel className="background-menu history-menu" aria-label="歷史面板">
      <header>歷史</header>
      <div
        ref={panel}
        className="history-scroll"
        onScroll={(e) => {
          const n = e.currentTarget;
          if (n.scrollTop + n.clientHeight >= n.scrollHeight - 30) loadMore();
        }}
      >
        {rows.map((r) => {
          const agent = actorAgent(r.actor, scene.agents),
            sub = r.actor.startsWith('subagent:') ? r.actor.split(':').slice(2).join(':') : null;
          const title = historyTitle(agent?.name ?? (r.actor === 'user' ? '妹妹' : 'agent'), r.summary);
          return (
            <div key={r.id} data-step={r.id} className={'history-row' + (!r.applied ? ' undone' : '')}>
              <button className="step-target" title={title} onClick={() => jump(r)}>
                <Avatar kind={agent?.kind} />
                {sub && <small>{sub}</small>}
                <span className="step-title">{title}</span>
                <time>{edited(r.created_at)}</time>
              </button>
              <button
                className="link"
                onClick={() =>
                  run(() =>
                    historyAction(id, () =>
                      api(r.applied ? 'revert' : 'reapply', { params: { id, history_id: r.id } }),
                    ),
                  )
                }
              >
                {r.applied ? '復原' : '重做'}
              </button>
            </div>
          );
        })}
        {!rows.length && <small>還沒有歷史紀錄</small>}
      </div>
    </Panel>
  );
}
export function AgentControls({ id }: { id: string }) {
  const menu = useMenu(),
    hidden = useAgentView((s) => s.hiddenWork === id),
    conflict = useAgentView((s) => s.conflict);
  const { setOpen } = menu;
  useEffect(() => {
    if (conflict?.work === id) setOpen(true);
  }, [id, conflict, setOpen]);
  const label = hidden ? '顯示 agent 備註' : '隱藏 agent 備註';
  return (
    <>
      <button
        className="glass background-button"
        aria-label={label}
        title={label}
        aria-pressed={!hidden}
        onClick={() => {
          toggleNotes(id);
          const { scene, selected } = useSpace.getState();
          const t = scene?.items.find((t) => t.id === selected);
          if (
            useAgentView.getState().hiddenWork === id &&
            t &&
            t.owner !== 'user' &&
            (t.kind === 'note' || t.kind === 'stroke')
          )
            select(null);
        }}
      >
        {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
      <div className="background-control" ref={menu.area}>
        <button
          className="glass background-button"
          aria-label="歷史"
          title="歷史"
          ref={menu.button}
          aria-expanded={menu.open}
          onClick={() => menu.setOpen(!menu.open)}
        >
          <History size={14} />
        </button>
        {menu.open && <HistoryPanel id={id} />}
      </div>
    </>
  );
}
