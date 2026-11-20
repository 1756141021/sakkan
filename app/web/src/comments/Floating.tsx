import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Point } from '../canvas/geometry';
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
  const home = at
    ? popupPosition(at, size, Math.min(width, size.width - 24), height)
    : panelPosition(rect, size, height);
  return (
    <div className={'comment-stack ' + className} ref={ref} style={home}>
      {children(home)}
    </div>
  );
}
