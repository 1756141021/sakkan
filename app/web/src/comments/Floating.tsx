import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Point } from '../canvas/geometry';
import { VIEWPORT_EDGE, useUiScale, layoutSize, layoutPoint, layoutRect } from '../ui/scale';
import { editorPosition, popupPosition, panelPosition, type Rect, type Size } from './model';

export function Floating({
  rect,
  size,
  children,
  className = '',
  at,
  width = 300,
  mode = 'default',
}: {
  rect: Rect;
  size: Size;
  children: (position: ReturnType<typeof panelPosition>) => ReactNode;
  className?: string;
  at?: Point;
  width?: number;
  mode?: 'default' | 'editor';
}) {
  const ref = useRef<HTMLDivElement>(null),
    [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => setHeight(el.offsetHeight);
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const zoom = useUiScale(),
    viewport = layoutSize(size, zoom);
  const clampedWidth = Math.min(width, Math.max(120, viewport.width - VIEWPORT_EDGE * 2));
  const home = at
    ? popupPosition(layoutPoint(at, zoom), viewport, clampedWidth, height)
    : mode === 'editor'
      ? editorPosition(layoutRect(rect, zoom), viewport, clampedWidth, height)
      : panelPosition(layoutRect(rect, zoom), viewport, height);
  return (
    <div className={'comment-stack ' + className} ref={ref} style={{ ...home, zoom }}>
      {children(home)}
    </div>
  );
}
