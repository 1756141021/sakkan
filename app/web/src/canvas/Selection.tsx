import { useLayoutEffect, useRef, type RefObject } from 'react';
import Konva from 'konva';
import { Transformer } from 'react-konva';
import { useSpace } from '../api/workspace';
import { Rect } from 'react-konva';
import { type Tile, world } from './geometry';
import type { Handle } from './snap';
import type { CanvasSnap } from './useCanvasSnap';

export function SelectionOutline({ t, accent }: { t: Tile; accent: string }) {
  const scale = useSpace((s) => s.view.scale);
  const padding = 4 / scale;
  return (
    <Rect
      name="selection-outline"
      x={-padding}
      y={-padding}
      width={t.w + 2 * padding}
      height={t.h + 2 * padding}
      stroke={accent}
      strokeWidth={1.5}
      strokeScaleEnabled={false}
      listening={false}
    />
  );
}

export function Selection({
  shape,
  t,
  scale,
  accent,
  white,
  snap,
  handles = true,
}: {
  shape: RefObject<Konva.Rect | null>;
  t: Tile;
  scale: number;
  accent: string;
  white: string;
  snap?: CanvasSnap;
  handles?: boolean;
}) {
  const tr = useRef<Konva.Transformer>(null);
  const event = useRef<MouseEvent | TouchEvent>(null);
  useLayoutEffect(() => {
    if (tr.current && shape.current) {
      tr.current.nodes([shape.current]);
      tr.current.forceUpdate();
    }
  }, [shape, t.w, t.h, t.x, t.y, t.rotation, scale]);
  useLayoutEffect(() => () => snap?.end(t.id), [snap, t.id]);
  return (
    <Transformer
      ref={tr}
      listening={handles}
      resizeEnabled={handles && !t.locked}
      rotateEnabled={false}
      flipEnabled={false}
      ignoreStroke
      padding={4}
      enabledAnchors={['top-left', 'top-right', 'bottom-left', 'bottom-right']}
      anchorSize={8}
      anchorCornerRadius={2}
      anchorFill={white}
      anchorStroke={accent}
      anchorStrokeWidth={1.5}
      borderStroke={accent}
      borderStrokeWidth={1.5}
      keepRatio
      shiftBehavior="inverted"
      onTransformStart={() => snap?.begin(t.id)}
      onTransformEnd={() => {
        event.current = null;
        snap?.end(t.id);
      }}
      anchorDragBoundFunc={(_old, next, e) => {
        event.current = e;
        return next;
      }}
      boundBoxFunc={(old, b) => {
        const view = useSpace.getState().view;
        const min = Math.max(8, 8 / view.scale);
        const valid = b.width >= min * view.scale && b.height >= min * view.scale;
        const anchor = tr.current?.getActiveAnchor();
        if (!snap || !anchor || !event.current) return valid ? b : old;
        const handle: Handle = {
          x: anchor.endsWith('left') ? -1 : anchor.endsWith('right') ? 1 : 0,
          y: anchor.startsWith('top') ? -1 : anchor.startsWith('bottom') ? 1 : 0,
        };
        const box = snap.apply(
          t.id,
          {
            ...world(valid ? b : old, view),
            w: (valid ? b : old).width / view.scale,
            h: (valid ? b : old).height / view.scale,
            rotation: (b.rotation * 180) / Math.PI,
          },
          event.current,
          handle,
          min,
        );
        if (!valid) return old;
        return {
          x: box.x * view.scale + view.x,
          y: box.y * view.scale + view.y,
          width: box.w * view.scale,
          height: box.h * view.scale,
          rotation: b.rotation,
        };
      }}
    />
  );
}
