import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { panelPosition, type Rect, type Size } from './model';
export function Floating({
  rect,
  size,
  children,
  className = '',
}: {
  rect: Rect;
  size: Size;
  children: (position: ReturnType<typeof panelPosition>) => ReactNode;
  className?: string;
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
  const home = panelPosition(rect, size, height);
  return (
    <div className={'comment-stack ' + className} ref={ref} style={home}>
      {children(home)}
    </div>
  );
}
