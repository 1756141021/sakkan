import { useUiScale } from '../ui/scale';
import { useLayoutEffect, useRef } from 'react';
import type { Point } from './geometry';
import type { Size } from '../comments/model';
const gap = 12;
export function layerPosition(at: Point, size: Size, panel: Size, avoid: DOMRect[], edge = 8) {
  const clamp = (v: number, max: number) => Math.max(edge, Math.min(v, Math.max(edge, max - edge)));
  const preferred = {
    x: at.x + gap + panel.width <= size.width - edge ? at.x + gap : at.x - panel.width - gap,
    y: at.y + gap + panel.height <= size.height - edge ? at.y + gap : at.y - panel.height - gap,
  };
  const xs = [
    preferred.x,
    at.x - panel.width - gap,
    ...avoid.flatMap((r) => [r.right + gap, r.left - gap - panel.width]),
  ];
  const ys = [
    preferred.y,
    at.y - panel.height - gap,
    ...avoid.flatMap((r) => [r.bottom + gap, r.top - gap - panel.height]),
  ];
  const score = (x: number, y: number) =>
    avoid.reduce(
      (n, r) =>
        n +
        Math.max(0, Math.min(x + panel.width, r.right) - Math.max(x, r.left)) *
          Math.max(0, Math.min(y + panel.height, r.bottom) - Math.max(y, r.top)),
      0,
    );
  let best = { ...preferred, overlap: Infinity, distance: Infinity };
  for (const xx of xs)
    for (const yy of ys) {
      const x = clamp(xx, size.width - panel.width),
        y = clamp(yy, size.height - panel.height);
      const overlap = score(x, y),
        distance = Math.hypot(x - preferred.x, y - preferred.y);
      if (overlap < best.overlap || (overlap === best.overlap && distance < best.distance))
        best = { x, y, overlap, distance };
    }
  return { x: best.x, y: best.y };
}
export function useLayerPosition(at: Point, size: Size) {
  const zoom = useUiScale();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const selector = '.editor,.composer,.context-agent-menu,.agent-sub';
    const measure = () => {
      const blocks = Array.from(document.querySelectorAll(selector));
      const { x, y } = layerPosition(
        at,
        size,
        { width: el.offsetWidth * zoom, height: el.offsetHeight * zoom },
        blocks.map((b) => b.getBoundingClientRect()),
        8 * zoom,
      );
      el.style.left = x / zoom + 'px';
      el.style.top = y / zoom + 'px';
    };
    const resize = new ResizeObserver(measure);
    const observe = () => {
      resize.disconnect();
      resize.observe(el);
      document.querySelectorAll(selector).forEach((b) => resize.observe(b));
      measure();
    };
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(observe);
    };
    const mutation = new MutationObserver((records) => {
      if (records.some((r) => !el.contains(r.target) && !(r.target instanceof HTMLCanvasElement))) schedule();
    });
    mutation.observe(el.parentElement!, { childList: true, attributes: true, subtree: true });
    document.addEventListener('animationend', schedule);
    observe();
    return () => {
      resize.disconnect();
      mutation.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener('animationend', schedule);
    };
  }, [at.x, at.y, size.width, size.height, zoom]);
  return ref;
}
