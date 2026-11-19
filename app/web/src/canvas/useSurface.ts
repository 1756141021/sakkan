import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type Konva from 'konva';
import { setCapture, useSpace, viewport } from '../api/workspace';
import { captureCover } from './cover';
import { useImageDrop } from './useImageDrop';
import type { Point } from './geometry';
import { press } from './pointer';
const dimensions = () => ({ width: window.innerWidth, height: window.innerHeight });
export function useSurface(id: string) {
  const [size, setSize] = useState(dimensions),
    [dragging, setDragging] = useState(false);
  const stage = useRef<Konva.Stage>(null),
    pan = useRef<{ pointer: Point; origin: Point } | null>(null);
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
  function down(e: Konva.KonvaEventObject<globalThis.PointerEvent>) {
    press(e, id);
    if (e.evt.button !== 0 || e.target !== stage.current) return;
    pan.current = { pointer: { x: e.evt.clientX, y: e.evt.clientY }, origin: useSpace.getState().view };
    (e.evt.target as Element).setPointerCapture(e.evt.pointerId);
    setDragging(true);
  }
  function move(e: PointerEvent) {
    mouse.current = { x: e.clientX, y: e.clientY };
    if (pan.current) {
      const { origin, pointer } = pan.current;
      viewport({
        ...useSpace.getState().view,
        x: origin.x + e.clientX - pointer.x,
        y: origin.y + e.clientY - pointer.y,
      });
    }
  }
  function end() {
    pan.current = null;
    setDragging(false);
  }
  return { size, dragging, stage, down, move, end, drop };
}
