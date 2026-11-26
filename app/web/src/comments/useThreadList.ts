import { useState } from 'react';
import type { ThreadSummary } from '@sakkan/shared';
import { run, select } from '../api/workspace';
import type { Point } from '../canvas/geometry';
import { usePanTo } from '../canvas/usePanTo';
import { revealThread } from './collapse';
import { viewThread } from './state';
export function useThreadList() {
  const [at, setAt] = useState<Point | null>(null),
    { pan, cancel } = usePanTo();
  function choose(t: ThreadSummary) {
    setAt(null);
    run(async () => {
      const bubble = await revealThread(t);
      if (!bubble) return;
      const r = bubble.getBoundingClientRect();
      pan({ x: r.x + r.width / 2, y: r.y + r.height / 2 }, () => {
        select(null);
        viewThread(t.id);
      });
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
