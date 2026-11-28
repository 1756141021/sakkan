import { useLayoutEffect, type RefObject } from 'react';
import { useUiScale } from '../ui/scale';

const edge = 8;
const gap = 4;
const maxHeight = 420;

export function useModelMenuPosition(
  anchor: RefObject<HTMLDivElement | null>,
  panel: RefObject<HTMLDivElement | null>,
) {
  const zoom = useUiScale();
  // The composer can move as well as resize; measure its current position after each render.
  useLayoutEffect(() => {
    const trigger = anchor.current;
    const menu = panel.current;
    const rows = menu?.querySelector<HTMLElement>('.model-rows');
    const efforts = menu?.querySelector<HTMLElement>('.model-efforts');
    if (!trigger || !menu || !rows || !efforts) return;
    const position = () => {
      const width = document.documentElement.clientWidth / zoom,
        height = document.documentElement.clientHeight / zoom;
      const rect = trigger.getBoundingClientRect();
      const below = height - edge - rect.bottom / zoom - gap;
      const above = rect.top / zoom - edge - gap;
      const chromeHeight = menu.offsetHeight - rows.offsetHeight;
      const desired = Math.min(
        maxHeight,
        height - edge * 2,
        chromeHeight + Math.max(efforts.scrollHeight, rows.scrollHeight),
      );
      const opensAbove = below < desired && above > below;
      const room = Math.max(0, opensAbove ? above : below);
      menu.style.setProperty('--model-menu-room', `${room}px`);
      const box = menu.getBoundingClientRect();
      menu.style.left = `${Math.max(edge, Math.min(rect.left / zoom, width - edge - box.width / zoom))}px`;
      const top = opensAbove ? (rect.top - box.height) / zoom - gap : rect.bottom / zoom + gap;
      menu.style.top = `${Math.max(edge, Math.min(top, height - edge - box.height / zoom))}px`;
    };
    // The opening animation transforms the composer; anchor to its final position.
    trigger
      .closest('.composer')
      ?.getAnimations()
      .forEach((animation) => animation.finish());
    position();
    const observer = new ResizeObserver(position);
    observer.observe(trigger);
    observer.observe(menu);
    observer.observe(rows);
    const composer = trigger.closest('.composer');
    if (composer) observer.observe(composer);
    window.addEventListener('resize', position);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
    };
  });
}
