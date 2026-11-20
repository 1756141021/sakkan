import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { PanelHandle, clamp } from './PanelHandle';
import type { Point } from '../canvas/geometry';
import { Panel } from '../ui/components';
import { panelPosition, type Rect, type Size } from './model';

function readOffset(key: string): Point | null {
  try {
    const p = JSON.parse(localStorage.getItem(key) ?? 'null');
    return Number.isFinite(p?.x) && Number.isFinite(p?.y) ? p : null;
  } catch {
    return null;
  }
}
function connector(p: Point, r: Rect) {
  const x = p.x - r.x,
    y = p.y - r.y;
  const vertical = y - clamp(y, r.h),
    horizontal = x - clamp(x, r.w);
  return [
    { x: r.x, y: r.y + r.h / 2, distance: Math.hypot(x, vertical) },
    { x: r.x + r.w, y: r.y + r.h / 2, distance: Math.hypot(x - r.w, vertical) },
    { x: r.x + r.w / 2, y: r.y, distance: Math.hypot(y, horizontal) },
    { x: r.x + r.w / 2, y: r.y + r.h, distance: Math.hypot(y - r.h, horizontal) },
  ].sort((a, b) => a.distance - b.distance)[0];
}
export function ThreadFrame({
  session,
  bubble,
  size,
  title,
  children,
}: {
  session: string;
  bubble: Rect;
  size: Size;
  title: ReactNode;
  children: ReactNode;
}) {
  const key = `parallel:thread-offset:${session}`;
  const [offset, setOffset] = useState(() => readOffset(key)),
    [height, setHeight] = useState(0),
    [headerBottom, setHeaderBottom] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!,
      handle = el.querySelector('header')!;
    const measure = () => {
      setHeight(el.offsetHeight);
      setHeaderBottom(Math.ceil(handle.getBoundingClientRect().bottom - el.getBoundingClientRect().top));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(handle);
    return () => observer.disconnect();
  }, []);
  const home = panelPosition(bubble, size, height),
    width = home.width;
  const place = (p: Point | null) =>
    p
      ? { x: clamp(bubble.x + p.x, size.width - width), y: clamp(bubble.y + p.y, size.height - headerBottom) }
      : { x: home.left, y: home.top };
  const { x: left, y: top } = place(offset);
  const center = { x: bubble.x + bubble.w / 2, y: bubble.y + bubble.h / 2 };
  const end = connector(center, { x: left, y: top, w: width, h: height });
  const relative = (p: Point) => ({ x: p.x - bubble.x, y: p.y - bubble.y });
  function finish(at: Point) {
    try {
      if (at.x === home.left && at.y === home.top) {
        localStorage.removeItem(key);
        setOffset(null);
      } else localStorage.setItem(key, JSON.stringify(relative(at)));
    } catch {
      setOffset(null);
    }
  }
  return (
    <>
      {offset && (
        <svg aria-hidden="true" className="thread-line">
          <line x1={center.x} y1={center.y} x2={end.x} y2={end.y} />
        </svg>
      )}
      <div ref={ref} className="comment-stack thread-stack" style={{ left, top, width }}>
        <Panel className="thread-card" aria-label="對話卡">
          <PanelHandle move={(p) => setOffset(relative(p))} finish={finish} cancel={() => setOffset(readOffset(key))}>
            {title}
          </PanelHandle>
          {children}
        </Panel>
      </div>
    </>
  );
}
