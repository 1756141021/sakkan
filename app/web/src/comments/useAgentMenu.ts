import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Agent } from '@parallel/shared';
import { api } from '../api/client';
import { newSession } from '../api/discussion';
import { run, select } from '../api/workspace';
import type { Scene } from '../canvas/geometry';
import { agentNames, type Target } from './model';
import { editDraft, useComments } from './state';
export function useAgentMenu(scene: Scene, context: boolean) {
  const draftId = useComments((s) => s.draft?.id);
  const menu = useComments((s) => (context ? s.picking : s.menu)),
    [branch, setBranch] = useState<string | null>(null),
    [left, setLeft] = useState(false),
    [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null),
    main = useRef<HTMLDivElement>(null),
    id = scene.work.id;
  function position() {
    const panel = main.current,
      trigger = ref.current;
    if (!panel || !trigger) return;
    const rect = trigger.getBoundingClientRect();
    if (!context)
      panel.style.top = `${Math.max(12 - rect.top, Math.min(rect.height + 4, innerHeight - 12 - panel.offsetHeight - rect.top))}px`;
    const box = panel.getBoundingClientRect();
    setLeft(box.right + (context ? 224 : 184) > innerWidth);
    const sub = panel.querySelector<HTMLElement>('.agent-sub');
    const row = panel.querySelector<HTMLElement>(`[data-branch="${branch}"]`);
    if (sub && row)
      sub.style.top = `${Math.max(-box.top, Math.min(innerHeight - sub.offsetHeight - box.top, row.getBoundingClientRect().top - box.top))}px`;
  }
  useLayoutEffect(() => {
    if (menu) {
      position();
      if (context && !branch) main.current?.focus({ preventScroll: true });
      window.addEventListener('resize', position);
      return () => window.removeEventListener('resize', position);
    }
  }, [menu, branch, scene.agents.length]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (ref.current?.contains(e.target as Node)) return;
      if (context) {
        useComments.setState({ draft: null, picking: false });
        select(null);
      } else useComments.setState({ menu: false });
    };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [menu]);
  const choose = (value: Target) => {
    if (!draftId || useComments.getState().draft?.id !== draftId) return;
    editDraft({ target: value });
    useComments.setState({ menu: false, picking: false });
    ref.current?.closest('.composer')?.querySelector('textarea')?.focus();
  };
  const mutate = (fn: () => Promise<Target>) =>
    run(async () => {
      if (busy) return;
      setBusy(true);
      try {
        choose(await fn());
      } finally {
        setBusy(false);
      }
    });
  const add = (kind: Agent['kind']) =>
    mutate(async () => {
      const base = agentNames[kind];
      let name: string = base;
      for (let n = 2; scene.agents.some((a) => a.name === name); n++) name = `${base} ${n}`;
      const a = await api('createAgent', { params: { id }, body: { kind, name } });
      return { agentId: a.id, sessionId: null };
    });
  const create = (agent_id: string) =>
    mutate(async () => ({ agentId: agent_id, sessionId: (await newSession(id, agent_id)).id }));
  const toggle = () => {
    if (useComments.getState().sending) return;
    setBranch(scene.agents.length ? null : 'add');
    useComments.setState({ menu: !menu });
  };
  return { menu, branch, setBranch, left, busy, ref, main, choose, add, create, toggle, position };
}
