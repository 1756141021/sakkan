import { useLayoutEffect, useRef, useState } from 'react';
import { useUiScale } from '../ui/scale';

// Submenus track the active row as the list scrolls and the prompt card grows.
export function useAgentMenuPosition(open: boolean, context: boolean, branch: string | null, count: number) {
  const zoom = useUiScale();
  const ref = useRef<HTMLDivElement>(null),
    main = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(false);
  function position() {
    const panel = main.current,
      trigger = ref.current;
    if (!panel || !trigger) return;
    const rect = trigger.getBoundingClientRect();
    if (!context) {
      panel.style.top = `${Math.max(12 - rect.top / zoom, Math.min(rect.height / zoom + 4, (innerHeight - rect.top) / zoom - 12 - panel.offsetHeight))}px`;
      panel.style.left = `${Math.max(0, Math.min(rect.left / zoom, innerWidth / zoom - panel.offsetWidth)) - rect.left / zoom}px`;
    }
    const box = panel.getBoundingClientRect();
    const sub = panel.querySelector<HTMLElement>('.agent-sub');
    const row = panel.querySelector<HTMLElement>(`[data-branch="${branch}"]`);
    if (!sub || !row) return;
    const right = box.right / zoom,
      left = box.left / zoom,
      top = box.top / zoom;
    const toLeft = right + 4 + sub.offsetWidth > innerWidth / zoom;
    setLeft(toLeft);
    const x = toLeft ? (left >= sub.offsetWidth + 4 ? left - 4 - sub.offsetWidth : left) : right + 4;
    sub.style.left = `${Math.max(0, Math.min(x, innerWidth / zoom - sub.offsetWidth)) - left - panel.clientLeft}px`;
    sub.style.top = `${Math.max(-top, Math.min(innerHeight / zoom - sub.offsetHeight - top, row.getBoundingClientRect().top / zoom - top))}px`;
  }
  useLayoutEffect(() => {
    if (!open || !main.current) return;
    position();
    if (context && !branch) main.current.focus({ preventScroll: true });
    const observer = new ResizeObserver(position);
    observer.observe(main.current);
    const sub = main.current.querySelector('.agent-sub');
    if (sub) observer.observe(sub);
    window.addEventListener('resize', position);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
    };
  }, [open, context, branch, count, zoom]);
  return { ref, main, left, position };
}
