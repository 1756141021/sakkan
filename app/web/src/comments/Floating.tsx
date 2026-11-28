import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Point } from '../canvas/geometry';
import { useUiScale, layoutSize, layoutPoint, layoutRect } from '../ui/scale';
import { popupPosition, panelPosition, type Rect, type Size } from './model';
export function Floating({
  rect,
  size,
  children,
  className = '',
  at,
  width = 300,
}: {
  rect: Rect;
  size: Size;
  children: (position: ReturnType<typeof panelPosition>) => ReactNode;
  className?: string;
  at?: Point;
  width?: number;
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
  const home = at
    ? popupPosition(layoutPoint(at, zoom), viewport, Math.min(width, viewport.width - 24), height)
    : panelPosition(layoutRect(rect, zoom), viewport, height);
  return (
    <div className={'comment-stack ' + className} ref={ref} style={{ ...home, zoom }}>
      {children(home)}
    </div>
  );
}
