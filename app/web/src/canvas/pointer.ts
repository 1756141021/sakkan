import type Konva from 'konva';
import type { PointerEvent as UiPointer } from 'react';
import { useEffect, useRef } from 'react';
import { remove, run, select, viewport, useSpace } from '../api/workspace';
import { beginDraft, useComments } from '../comments/state';
import { bounds, box, splitArea, type Rect } from '../comments/model';
import { isAdditive, isArea, isComment, isPan, type ActionId } from '../input/actions';
import {
  areaHoldTime,
  clickSequence,
  doubleClickTime,
  fixedOutsideClick,
  matchWheel,
  mouseButton,
  pointerBinding,
  trackPointer,
  type Location,
} from '../input/match';
import { world, zoom, type Point, type Tile, type View } from './geometry';
import { pointerPoint, type useSurface } from './useSurface';

type Gesture = {
  start: Point;
  at: Point;
  tile?: string;
  inkBounds?: Rect;
  keepPanel: boolean;
  timer?: ReturnType<typeof setTimeout>;
  drawing: boolean;
};
function useContextGesture(tiles: Tile[]) {
  const gesture = useRef<Gesture | null>(null);
  const cancel = () => {
    if (!gesture.current) return;
    clearTimeout(gesture.current.timer);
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
    down(at: Point, hit: Konva.Shape | null, waitsForArea: boolean) {
      cancel();
      if (useComments.getState().sending) return;
      const ink = hit?.findAncestor('.annotation', true),
        inkRect = ink?.getClientRect(),
        view = useSpace.getState().view;
      const g: Gesture = {
        inkBounds: inkRect
          ? {
              ...world(inkRect, view),
              w: Math.max(1, inkRect.width / view.scale),
              h: Math.max(1, inkRect.height / view.scale),
            }
          : undefined,
        at,
        start: world(at, view),
        tile: (ink ?? hit?.findAncestor('.tile', true))?.id(),
        keepPanel: !useComments.getState().hidden,
        drawing: false,
      };
      if (waitsForArea) g.timer = setTimeout(() => draw(g), areaHoldTime);
      gesture.current = g;
    },
    move(at: Point, dragged: boolean) {
      const g = gesture.current;
      if (!g) return;
      g.at = at;
      if (dragged || g.drawing) draw(g);
    },
    take(at: Point, action: ActionId | null) {
      const g = gesture.current;
      cancel();
      return () => {
        const { scene, view } = useSpace.getState();
        if (!g || !scene || !isComment(action)) return;
        const r = box(g.start, world(at, view)),
          t = scene.items.find((t) => t.id === g.tile),
          drawing = isArea(action);
        if (drawing) {
          r.w = Math.max(1 / view.scale, r.w);
          r.h = Math.max(1 / view.scale, r.h);
        }
        select(!drawing && t ? t.id : null, at);
        beginDraft(
          scene,
          g.start,
          drawing
            ? splitArea(r, tiles)
            : t
              ? [{ kind: 'element', item_id: t.id, world_rect_json: g.inkBounds ?? bounds(t) }]
              : [],
          isAdditive(action),
          drawing ? r : undefined,
          at,
          g.keepPanel,
        );
      };
    },
    cancel,
  };
}

type Press = {
  pointerId: number;
  track: ReturnType<typeof trackPointer>;
  click: ActionId | null;
  double: ReturnType<typeof pointerBinding>;
  place: Location;
  area: ActionId | null;
  item?: string;
  closeMedia: boolean;
};
export function useCanvasPointer(
  id: string,
  tiles: Tile[],
  surface: ReturnType<typeof useSurface>,
  showThreads: (at: Point) => void,
  closeMedia: () => void,
) {
  const comment = useContextGesture(tiles);
  const press = useRef<Press | null>(null);
  const sequence = useRef(clickSequence());
  const timer = useRef<{ handle: ReturnType<typeof setTimeout>; fire: () => void } | null>(null);
  function flushClick() {
    if (timer.current) {
      clearTimeout(timer.current.handle);
      timer.current.fire();
      timer.current = null;
    }
  }
  function cancel(pointerId?: number) {
    if (pointerId !== undefined && press.current?.pointerId !== pointerId) return;
    if (timer.current) clearTimeout(timer.current.handle);
    timer.current = null;
    sequence.current.clear();
    press.current = null;
    surface.end(pointerId);
    comment.cancel();
  }
  useEffect(() => {
    const blur = () => cancel();
    // A press without capture can end outside the surface. Its release must not block the next press.
    const releaseOutside = (e: PointerEvent) => cancel(e.pointerId);
    window.addEventListener('blur', blur);
    window.addEventListener('pointerup', releaseOutside);
    window.addEventListener('pointercancel', releaseOutside);
    return () => {
      window.removeEventListener('blur', blur);
      window.removeEventListener('pointerup', releaseOutside);
      window.removeEventListener('pointercancel', releaseOutside);
      if (timer.current) clearTimeout(timer.current.handle);
    };
  }, []);

  function down(e: UiPointer, usePen?: () => void) {
    if (!e.isPrimary || press.current) return;
    const at = pointerPoint(e),
      hit = surface.stage.current?.getIntersection(at) ?? null,
      tile = hit?.findAncestor('.tile', true)?.id(),
      target = hit?.findAncestor('.annotation', true)?.id() ?? tile,
      place = hit ? 'item' : 'blank',
      drag = pointerBinding(e, place, 'drag'),
      pan = isPan(drag?.id ?? null),
      overlay = (e.target as Element).closest('[data-media-overlay]');
    if (!surface.stage.current || (overlay && !(pan && drag?.binding.hold))) return;
    const handle = !!hit?.findAncestor('Transformer', true),
      hold = pan ? drag?.binding.hold : undefined,
      bindingFor = (gesture: 'click' | 'double') => {
        if (handle) return null;
        const binding = pointerBinding(e, place, gesture);
        return hold && binding?.binding.hold !== hold ? null : binding;
      },
      click = bindingFor('click')?.id ?? null,
      double = bindingFor('double'),
      area = drag && isArea(drag.id) ? drag.id : null,
      context = !!area || isComment(click);
    const button = mouseButton(e.button);
    press.current = {
      pointerId: e.pointerId,
      track: trackPointer(e),
      click,
      double,
      place,
      item: target,
      area,
      closeMedia: !hold && (!!fixedOutsideClick(e) || isComment(click)),
    };
    if (context) comment.down(at, hit, !!area);
    if (pan) surface.start(e, hold);
    // A drag gesture takes over the pointer. A click binding alone leaves fixed item drags available.
    if (pan || area) {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
    } else {
      if (button !== 'left' && (click || double)) e.preventDefault();
      if (!context && !click && !double) usePen?.();
    }
    if (
      !handle &&
      button === 'left' &&
      !context &&
      !hold &&
      (!pan || place === 'blank') &&
      (!e.defaultPrevented || pan)
    ) {
      select(tile ?? null, at);
    }
  }
  function move(e: UiPointer) {
    const p = press.current;
    const dragged = p?.pointerId === e.pointerId && p.track.move(e);
    if (surface.move(e, dragged) || (p?.pointerId === e.pointerId && (p.area || isComment(p.click)))) {
      comment.move(pointerPoint(e), !!p?.area && dragged);
      return true;
    }
    return false;
  }
  function up(e: UiPointer) {
    const p = press.current;
    if (p?.pointerId !== e.pointerId) return;
    press.current = null;
    const result = p.track.release(e, !!p.area),
      at = pointerPoint(e);
    if (result === 'drag') {
      flushClick();
      sequence.current.clear();
      surface.move(e, !p.area);
      comment.take(at, p.area)();
    } else if (result === 'click') {
      if (p.closeMedia) closeMedia();
      const finishComment = comment.take(at, p.click);
      const fire = () => {
        if (p.click === 'delete' && p.item) run(() => remove(id, p.item!));
        finishComment();
      };
      if (p.double) {
        if (sequence.current.click(p.double.binding, p.place, e) === 'double') {
          if (timer.current) clearTimeout(timer.current.handle);
          timer.current = null;
          comment.cancel();
          if (p.double.id === 'threadList') showThreads(at);
        } else if (p.click) {
          flushClick();
          timer.current = { handle: setTimeout(flushClick, doubleClickTime), fire };
        }
      } else {
        flushClick();
        sequence.current.clear();
        fire();
      }
    } else comment.cancel();
    surface.end(e.pointerId);
  }
  return { down, move, up, cancel };
}

export function wheelView(
  action: ActionId | null,
  at: Point,
  view: View,
  { deltaX, deltaY }: Pick<WheelEvent, 'deltaX' | 'deltaY'>,
) {
  if (action === 'wheelZoom') return zoom(at, view, deltaY);
  if (action === 'scrollVertical') return { ...view, y: view.y - deltaY };
  if (action === 'scrollHorizontal') return { ...view, x: view.x - (deltaX || deltaY) };
  return null;
}
export function wheel(e: Konva.KonvaEventObject<WheelEvent>) {
  // Keep browser scrolling/zooming off the canvas, even when the wheel has no binding.
  e.evt.preventDefault();
  const p = e.target.getStage()?.getPointerPosition();
  if (!p) return;
  const view = wheelView(matchWheel(e.evt), p, useSpace.getState().view, e.evt);
  if (view) viewport(view);
}
