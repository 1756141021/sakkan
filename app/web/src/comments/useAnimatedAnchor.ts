import { useLayoutEffect, useRef, useState } from 'react';
import { easeOut, type Point } from '../canvas/geometry';

const duration = 250;
export function useAnimatedAnchor(x: number, y: number, snap: boolean): Point {
  const [point, setPoint] = useState({ x, y });
  const current = useRef(point);
  const wasSnapped = useRef(snap);
  useLayoutEffect(() => {
    const from = current.current;
    // Drag previews, server acknowledgements and failed saves keep their immediate positioning.
    const immediate = snap || wasSnapped.current;
    wasSnapped.current = snap;
    if (from.x === x && from.y === y) return;
    const move = (next: Point) => setPoint((current.current = next));
    if (immediate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      move({ x, y });
      return;
    }
    const start = performance.now();
    let frame = requestAnimationFrame(step);
    function step(time: number) {
      const progress = Math.max(0, Math.min(1, (time - start) / duration));
      const eased = easeOut(progress);
      move(progress === 1 ? { x, y } : { x: from.x + (x - from.x) * eased, y: from.y + (y - from.y) * eased });
      if (progress < 1) frame = requestAnimationFrame(step);
    }
    return () => cancelAnimationFrame(frame);
  }, [x, y, snap]);
  return snap ? { x, y } : point;
}
