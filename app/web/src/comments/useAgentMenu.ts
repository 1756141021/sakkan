import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Agent } from '@parallel/shared';
import { api } from '../api/client';
import { newSession } from '../api/discussion';
import { run } from '../api/workspace';
import type { Scene } from '../canvas/geometry';
import { agentNames, type Target } from './model';
import { editDraft, useComments } from './state';
export function useAgentMenu(scene: Scene) {
  const menu = useComments((s) => s.menu),
    [branch, setBranch] = useState<string | null>(null),
    [left, setLeft] = useState(false),
    [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null),
    main = useRef<HTMLDivElement>(null),
    id = scene.work.id;
  useLayoutEffect(() => {
    if (menu && main.current) setLeft(main.current.getBoundingClientRect().right + 184 > innerWidth);
  }, [menu]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) useComments.setState({ menu: false });
    };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [menu]);
  const choose = (value: Target) => {
    if (useComments.getState().draft?.workId !== id) return;
    editDraft({ target: value });
    useComments.setState({ menu: false });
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
    setBranch(scene.agents.length ? null : 'add');
    useComments.setState({ menu: !menu });
  };
  return { menu, branch, setBranch, left, busy, ref, main, choose, add, create, toggle };
}
