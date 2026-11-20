import { useEffect, useRef, useState } from 'react';
import { select, useSpace, viewport } from '../api/workspace';
import type { Point } from '../canvas/geometry';
import { viewThread } from './state';

export function useThreadList() {
  const [at, setAt] = useState<Point | null>(null),
    frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  function show(at: Point) {
    cancelAnimationFrame(frame.current);
    setAt(at);
  }
  function choose(id: string) {
    setAt(null);
    const bubble = document.querySelector<HTMLElement>(`[data-thread="${id}"]`);
    if (!bubble) return;
    const r = bubble.getBoundingClientRect(),
      dx = innerWidth / 2 - r.x - r.width / 2,
      dy = innerHeight / 2 - r.y - r.height / 2;
    const start = performance.now(),
      origin = useSpace.getState().view;
    let previous = origin;
    function step(progress: number) {
      // An intervening pan or zoom takes precedence over this navigation.
      if (useSpace.getState().view !== previous) return;
      const eased = 1 - (1 - progress) ** 3;
      previous = { ...origin, x: origin.x + dx * eased, y: origin.y + dy * eased };
      viewport(previous);
      if (progress === 1) {
        select(null);
        viewThread(id);
      } else frame.current = requestAnimationFrame((time) => step(Math.min(1, Math.max(0, (time - start) / 300))));
    }
    cancelAnimationFrame(frame.current);
    step(matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0);
  }
  return { at, show, choose, close: () => setAt(null) };
}
