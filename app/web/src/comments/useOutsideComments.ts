import { useEffect } from 'react';
import { useComments } from './state';

export const clickDistance = 6;
export function useOutsideComments() {
  useEffect(() => {
    let start: { x: number; y: number; id: number; button: number; composer: boolean; thread: boolean } | undefined;
    const cancel = () => {
      start = undefined;
    };
    const inside = (el: Element | null, selector: string) => !!el?.closest(selector);
    const composerSelector = '.composer,.model-menu';
    const threadSelector = (button: number) =>
      button === 0 ? '.thread-card,.comment-bubble,.permission-card' : '.thread-card,.permission-card';
    const down = (e: PointerEvent) => {
      cancel();
      if (e.button !== 0 && e.button !== 2) return;
      const el = e.target instanceof Element ? e.target : null;
      start = {
        x: e.clientX,
        y: e.clientY,
        id: e.pointerId,
        button: e.button,
        composer: !inside(el, composerSelector),
        thread: !inside(el, threadSelector(e.button)),
      };
    };
    const move = (e: PointerEvent) => {
      if (start && (start.id !== e.pointerId || Math.hypot(e.clientX - start.x, e.clientY - start.y) >= clickDistance))
        cancel();
    };
    const up = (e: PointerEvent) => {
      move(e);
      if (!start || start.button !== e.button) return;
      const { composer, thread } = start;
      cancel();
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const s = useComments.getState();
      if (composer && s.draft && !s.picking && !s.hidden && !inside(el, composerSelector))
        useComments.setState({ hidden: true, menu: false, modelMenu: false });
      if (thread && s.threadId && !inside(el, threadSelector(e.button)))
        useComments.setState({ threadId: null, detail: null });
    };
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    window.addEventListener('pointerdown', down, options);
    window.addEventListener('pointermove', move, options);
    window.addEventListener('pointerup', up, options);
    window.addEventListener('pointercancel', cancel, options);
    window.addEventListener('wheel', cancel, options);
    window.addEventListener('blur', cancel, { signal: controller.signal });
    return () => controller.abort();
  }, []);
}
