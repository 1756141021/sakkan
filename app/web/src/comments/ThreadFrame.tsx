import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { GripHorizontal } from 'lucide-react';
import type { Point } from '../canvas/geometry';
import { Panel } from '../ui/components';
import { panelPosition, type Rect, type Size } from './model';

const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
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
function useThreadHandle(
  key: string,
  origin: Point,
  offset: Point | null,
  place: (p: Point | null) => Point,
  setOffset: (p: Point | null) => void,
) {
  const drag = useRef<{ id: number; start: Point; from: Point; next: Point | null } | null>(null);
  return {
    onPointerDown(e: React.PointerEvent<HTMLElement>) {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id: e.pointerId, start: { x: e.clientX, y: e.clientY }, from: place(offset), next: null };
    },
    onPointerMove(e: React.PointerEvent<HTMLElement>) {
      const d = drag.current;
      if (d?.id !== e.pointerId) return;
      const at = place({
        x: d.from.x + e.clientX - d.start.x - origin.x,
        y: d.from.y + e.clientY - d.start.y - origin.y,
      });
      d.next = { x: at.x - origin.x, y: at.y - origin.y };
      setOffset(d.next);
    },
    onPointerCancel() {
      drag.current = null;
      setOffset(readOffset(key));
    },
    onPointerUp(e: React.PointerEvent<HTMLElement>) {
      const d = drag.current;
      if (d?.id !== e.pointerId) return;
      drag.current = null;
      if (!d.next) return;
      const at = place(d.next),
        home = place(null);
      try {
        if (at.x === home.x && at.y === home.y) {
          localStorage.removeItem(key);
          setOffset(null);
        } else localStorage.setItem(key, JSON.stringify(d.next));
      } catch {
        setOffset(null);
      }
    },
  };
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
  const ref = useRef<HTMLDivElement>(null),
    header = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!,
      handle = header.current!;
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
  const handle = useThreadHandle(key, bubble, offset, place, setOffset);
  return (
    <>
      {offset && (left !== home.left || top !== home.top) && (
        <svg aria-hidden="true" className="thread-line">
          <line x1={center.x} y1={center.y} x2={end.x} y2={end.y} />
        </svg>
      )}
      <div ref={ref} className="comment-stack thread-stack" style={{ left, top, width }}>
        <Panel className="thread-card" aria-label="對話卡">
          <header ref={header} {...handle}>
            {title}
            <GripHorizontal size={14} />
          </header>
          {children}
        </Panel>
      </div>
    </>
  );
}
