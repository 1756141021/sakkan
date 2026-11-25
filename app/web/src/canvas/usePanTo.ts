import { useEffect, useRef } from 'react';
import { useSpace, viewport } from '../api/workspace';
import { easeOut, type Point } from './geometry';
export function usePanTo() {
  const frame = useRef(0);
  const cancel = () => cancelAnimationFrame(frame.current);
  useEffect(() => cancel, []);
  function pan(point: Point, done?: () => void) {
    cancel();
    const start = performance.now(),
      origin = useSpace.getState().view;
    let previous = origin;
    function step(progress: number) {
      if (useSpace.getState().view !== previous) return;
      const eased = easeOut(progress);
      previous = {
        ...origin,
        x: origin.x + (innerWidth / 2 - point.x) * eased,
        y: origin.y + (innerHeight / 2 - point.y) * eased,
      };
      viewport(previous);
      if (progress === 1) done?.();
      else frame.current = requestAnimationFrame((time) => step(Math.min(1, Math.max(0, (time - start) / 300))));
    }
    step(matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0);
  }
  return { pan, cancel };
}
