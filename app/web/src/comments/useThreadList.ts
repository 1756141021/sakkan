import { useState } from 'react';
import { select } from '../api/workspace';
import type { Point } from '../canvas/geometry';
import { usePanTo } from '../canvas/usePanTo';
import { viewThread } from './state';
export function useThreadList() {
  const [at, setAt] = useState<Point | null>(null),
    { pan, cancel } = usePanTo();
  function choose(id: string) {
    setAt(null);
    const bubble = document.querySelector<HTMLElement>(`[data-thread="${id}"]`);
    if (!bubble) return;
    const r = bubble.getBoundingClientRect();
    pan({ x: r.x + r.width / 2, y: r.y + r.height / 2 }, () => {
      select(null);
      viewThread(id);
    });
  }
  return {
    at,
    show: (at: Point) => {
      cancel();
      setAt(at);
    },
    choose,
    close: () => setAt(null),
  };
}
