import type Konva from 'konva';
import type { PointerEvent as UiPointer } from 'react';
import { useEffect, useRef } from 'react';
import { remove, run, select, viewport, useSpace } from '../api/workspace';
import { clickDistance } from '../comments/useOutsideComments';
import { beginDraft, useComments } from '../comments/state';
import { bounds, box, splitArea, type Rect } from '../comments/model';
import { world, zoom, type Point, type Tile } from './geometry';
import { canvasShortcuts } from './shortcuts';

type Gesture = {
  pointerId: number;
  start: Point;
  at: Point;
  tile?: string;
  inkBounds?: Rect;
  add: boolean;
  keepPanel: boolean;
  drawing: boolean;
  timer: ReturnType<typeof setTimeout>;
};
const point = (e: UiPointer) => ({ x: e.clientX, y: e.clientY });
export function useContextGesture(tiles: Tile[]) {
  const gesture = useRef<Gesture | null>(null);
  const cancel = () => {
    if (gesture.current) clearTimeout(gesture.current.timer);
    gesture.current = null;
    useComments.setState({ drawing: null });
  };
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && gesture.current) {
        e.preventDefault();
        cancel();
      }
    };
    document.addEventListener('keydown', escape, true);
    window.addEventListener('blur', cancel);
    return () => {
      document.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', cancel);
      cancel();
    };
  }, []);
  const draw = (g: Gesture) => {
    g.drawing = true;
    useComments.setState({ drawing: box(g.start, world(g.at, useSpace.getState().view)) });
  };
  return {
    down(e: UiPointer, stage: Konva.Stage | null) {
      const keys = canvasShortcuts(),
        context = keys.contextClick(e);
      if (!stage || (!context && !(e.altKey && e.button === 0))) return;
      e.preventDefault();
      e.stopPropagation();
      cancel();
      if (useComments.getState().sending) return;
      const at = point(e),
        hit = stage.getIntersection(at),
        ink = hit?.findAncestor('.annotation', true),
        tile = (ink ?? hit?.findAncestor('.tile', true))?.id();
      const inkRect = ink?.getClientRect();
      const view = useSpace.getState().view;
      const g: Gesture = {
        inkBounds: inkRect
          ? {
              ...world(inkRect, view),
              w: Math.max(1, inkRect.width / view.scale),
              h: Math.max(1, inkRect.height / view.scale),
            }
          : undefined,
        pointerId: e.pointerId,
        at,
        start: world(at, useSpace.getState().view),
        tile,
        add: keys.additive(e),
        keepPanel: !useComments.getState().hidden,
        drawing: false,
        timer: setTimeout(() => draw(g), 200),
      };
      gesture.current = g;
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    move(e: UiPointer) {
      const g = gesture.current;
      if (!g || g.pointerId !== e.pointerId) return false;
      const at = point(e),
        start = g.start,
        now = world(at, useSpace.getState().view);
      g.at = at;
      if (g.drawing || Math.hypot(now.x - start.x, now.y - start.y) * useSpace.getState().view.scale >= clickDistance)
        draw(g);
      return true;
    },
    up(e: UiPointer) {
      const g = gesture.current;
      if (!g || g.pointerId !== e.pointerId) return;
      const { scene, view } = useSpace.getState();
      cancel();
      if (!scene) return;
      const r = box(g.start, world(point(e), view)),
        t = scene.items.find((t) => t.id === g.tile);
      if (g.drawing) {
        r.w = Math.max(1 / view.scale, r.w);
        r.h = Math.max(1 / view.scale, r.h);
      }
      select(!g.drawing && t ? t.id : null, point(e));
      beginDraft(
        scene,
        g.start,
        g.drawing
          ? splitArea(r, tiles)
          : t
            ? [{ kind: 'element', item_id: t.id, world_rect_json: g.inkBounds ?? bounds(t) }]
            : [],
        g.add,
        g.drawing ? r : undefined,
        point(e),
        g.keepPanel,
      );
    },
    cancel,
  };
}
export function press(e: Konva.KonvaEventObject<PointerEvent>, id: string) {
  const tile = e.target.findAncestor('.tile', true);
  if (e.target.findAncestor('Transformer', true)) return;
  if (e.evt.button === 1) {
    e.evt.preventDefault();
    const target = e.target.findAncestor('.annotation', true) ?? tile;
    if (target) run(() => remove(id, target.id()));
  }
  if (e.evt.button === 0) select(tile?.id() ?? null, { x: e.evt.clientX, y: e.evt.clientY });
}
export function wheel(e: Konva.KonvaEventObject<WheelEvent>) {
  e.evt.preventDefault();
  const p = e.target.getStage()?.getPointerPosition();
  if (p) viewport(zoom(p, useSpace.getState().view, e.evt.deltaY));
}
