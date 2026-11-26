import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import type Konva from 'konva';
import { setCapture, useSpace, viewport } from '../api/workspace';
import { captureCover } from './cover';
import { useImageDrop } from './useImageDrop';
import type { Point } from './geometry';
import { press } from './pointer';
const dimensions = () => ({ width: window.innerWidth, height: window.innerHeight });
export function useSurface(id: string, spaceHeld: boolean) {
  const [size, setSize] = useState(dimensions),
    [dragging, setDragging] = useState(false);
  const stage = useRef<Konva.Stage>(null),
    pan = useRef<{ pointerId: number; pointer: Point; capture: Element; temporary: boolean } | null>(null);
  const mouse = useRef<Point>({ x: size.width / 2, y: size.height / 2 });
  const drop = useImageDrop(id, mouse);
  useEffect(() => {
    const resize = () => setSize(dimensions());
    window.addEventListener('resize', resize);
    setCapture(() => captureCover(stage.current!));
    return () => {
      window.removeEventListener('resize', resize);
      setCapture(null);
    };
  }, [id]);
  const end = useCallback((pointerId?: number) => {
    if (pointerId !== undefined && pan.current?.pointerId !== pointerId) return;
    pan.current = null;
    setDragging(false);
  }, []);
  useLayoutEffect(() => {
    const current = pan.current;
    if (spaceHeld || !current?.temporary) return;
    end(current.pointerId);
    if (current.capture.hasPointerCapture(current.pointerId)) current.capture.releasePointerCapture(current.pointerId);
  }, [spaceHeld, end]);
  function start(
    e: Pick<globalThis.PointerEvent, 'clientX' | 'clientY' | 'pointerId'>,
    capture: Element,
    temporary = false,
  ) {
    pan.current = {
      pointerId: e.pointerId,
      pointer: { x: e.clientX, y: e.clientY },
      capture,
      temporary,
    };
    capture.setPointerCapture(e.pointerId);
    setDragging(true);
  }
  function capturePan(e: PointerEvent, spaceHeld: boolean) {
    if (!spaceHeld || e.button !== 0 || pan.current) return false;
    e.preventDefault();
    e.stopPropagation();
    start(e, e.currentTarget, true);
    return true;
  }
  function down(e: Konva.KonvaEventObject<globalThis.PointerEvent>) {
    press(e, id);
    if (e.evt.button === 0 && e.target === stage.current && !pan.current) start(e.evt, e.evt.target as Element);
  }
  function move(e: PointerEvent) {
    mouse.current = { x: e.clientX, y: e.clientY };
    if (pan.current?.pointerId === e.pointerId) {
      // Move the current view by the pointer's step so a wheel zoom in the middle of a drag is kept.
      const { pointer } = pan.current;
      const view = useSpace.getState().view;
      pan.current.pointer = { x: e.clientX, y: e.clientY };
      viewport({ ...view, x: view.x + e.clientX - pointer.x, y: view.y + e.clientY - pointer.y });
      return true;
    }
    return false;
  }
  return { size, dragging, stage, capturePan, down, move, end, drop };
}
