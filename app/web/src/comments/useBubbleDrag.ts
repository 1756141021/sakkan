import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { flushSync } from 'react-dom';
import type { ThreadSummary } from '@parallel/shared';
import { api } from '../api/client';
import { run } from '../api/workspace';
import type { Point, View } from '../canvas/geometry';
import { clickDistance } from './useOutsideComments';
import { screen } from './model';
import { useAnimatedAnchor } from './useAnimatedAnchor';

export function useBubbleDrag(t: ThreadSummary, view: View, toggle: () => void) {
  const [preview, setPreview] = useState<Point | null>(null),
    [pending, setPending] = useState<(Point & { ack?: string }) | null>(null);
  const override = preview ?? pending;
  const anchor = useAnimatedAnchor(override?.x ?? t.anchor_x, override?.y ?? t.anchor_y, !!override);
  const drag = useRef<{ id: number; from: Point; at: Point; moved: boolean } | null>(null),
    writes = useRef(Promise.resolve());
  useLayoutEffect(() => {
    if (
      pending?.ack &&
      (t.updated_at > pending.ack ||
        (t.updated_at === pending.ack && pending.x === t.anchor_x && pending.y === t.anchor_y))
    )
      setPending(null);
  }, [pending, t.updated_at, t.anchor_x, t.anchor_y]);
  function position(e: PointerEvent, d: NonNullable<typeof drag.current>) {
    return { x: d.at.x + (e.clientX - d.from.x) / view.scale, y: d.at.y + (e.clientY - d.from.y) / view.scale };
  }
  return {
    anchor: screen(anchor, view),
    handlers: {
      onPointerDown(e: PointerEvent<HTMLButtonElement>) {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id: e.pointerId, from: { x: e.clientX, y: e.clientY }, at: anchor, moved: false };
      },
      onPointerMove(e: PointerEvent) {
        const d = drag.current;
        if (d?.id !== e.pointerId) return;
        if (Math.hypot(e.clientX - d.from.x, e.clientY - d.from.y) >= clickDistance) d.moved = true;
        if (d.moved) flushSync(() => setPreview(position(e, d)));
      },
      onPointerCancel(e: PointerEvent) {
        if (drag.current?.id !== e.pointerId) return;
        drag.current = null;
        setPreview(null);
      },
      onPointerUp(e: PointerEvent) {
        const d = drag.current;
        if (d?.id !== e.pointerId) return;
        drag.current = null;
        setPreview(null);
        if (!d.moved) {
          toggle();
          return;
        }
        const next = position(e, d);
        setPending(next);
        const save = writes.current.then(() =>
          api('patchThread', {
            params: { id: t.work_id, thread_id: t.id },
            body: { anchor_x: next.x, anchor_y: next.y },
          }),
        );
        writes.current = save.then(
          () => {},
          () => {},
        );
        run(async () => {
          try {
            const saved = await save;
            setPending((p) => (p === next ? { ...next, ack: saved.updated_at } : p));
          } catch (error) {
            setPending((p) => (p === next ? null : p));
            throw error;
          }
        });
      },
    },
  };
}
