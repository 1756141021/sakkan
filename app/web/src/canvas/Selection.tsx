import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import Konva from 'konva';
import { Transformer } from 'react-konva';
import type { Tile } from './geometry';
export function Selection({
  shape,
  t,
  scale,
  accent,
  white,
}: {
  shape: RefObject<Konva.Rect | null>;
  t: Tile;
  scale: number;
  accent: string;
  white: string;
}) {
  const tr = useRef<Konva.Transformer>(null),
    [free, setFree] = useState(false);
  useLayoutEffect(() => {
    if (tr.current && shape.current) {
      tr.current.nodes([shape.current]);
      tr.current.forceUpdate();
    }
  }, [shape, t.w, t.h, t.x, t.y, t.rotation, scale]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => setFree(e.shiftKey),
      blur = () => setFree(false);
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      window.removeEventListener('blur', blur);
    };
  }, []);
  return (
    <Transformer
      ref={tr}
      resizeEnabled={!t.locked}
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
      keepRatio={!free}
      shiftBehavior="none"
      boundBoxFunc={(old, b) => (b.width < 8 || b.height < 8 ? old : b)}
    />
  );
}
