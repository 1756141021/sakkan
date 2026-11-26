import { useLayoutEffect, type RefObject } from 'react';

const edge = 8;
const gap = 4;
const maxHeight = 420;

export function useModelMenuPosition(
  anchor: RefObject<HTMLDivElement | null>,
  panel: RefObject<HTMLDivElement | null>,
) {
  // The composer can move as well as resize; measure its current position after each render.
  useLayoutEffect(() => {
    const trigger = anchor.current;
    const menu = panel.current;
    const rows = menu?.querySelector<HTMLElement>('.model-rows');
    if (!trigger || !menu || !rows) return;
    const position = () => {
      const { clientWidth: width, clientHeight: height } = document.documentElement;
      const rect = trigger.getBoundingClientRect();
      const below = height - edge - rect.bottom - gap;
      const above = rect.top - edge - gap;
      const controlsHeight = menu.getBoundingClientRect().height - rows.clientHeight;
      const desired = Math.min(maxHeight, height - edge * 2, controlsHeight + rows.scrollHeight);
      const firstRowHeight = rows.firstElementChild?.getBoundingClientRect().height ?? 0;
      // Prefer above when the full menu cannot fit below; keep the list usable near the top edge.
      const opensAbove = below < desired && (above >= controlsHeight + firstRowHeight || above > below);
      const room = Math.max(0, opensAbove ? above : below);
      menu.style.setProperty('--model-menu-room', `${room}px`);
      const box = menu.getBoundingClientRect();
      menu.style.left = `${Math.max(edge, Math.min(rect.left, width - edge - box.width))}px`;
      const top = opensAbove ? rect.top - gap - box.height : rect.bottom + gap;
      menu.style.top = `${Math.max(edge, Math.min(top, height - edge - box.height))}px`;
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
