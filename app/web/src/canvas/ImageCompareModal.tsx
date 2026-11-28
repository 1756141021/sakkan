import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, ChevronDown, Columns2, Maximize, Minus, Plus, X } from 'lucide-react';
import { itemToWorld, type Version } from '@sakkan/shared';
import { api } from '../api/client';
import { titleOf, type Point, type Scene, type Tile } from './geometry';
import { imageUrl } from './layerAssets';
import './image-compare.css';

type ImageVersion = Pick<Version, 'item_id' | 'id' | 'num' | 'blob_sha' | 'width' | 'height'>;
export type ComparePair = [ImageVersion, ImageVersion];
type Size = { width: number; height: number };
const current = (t: Tile): ImageVersion | null =>
  t.kind === 'image' && t.current_version && t.current_version_id
    ? { ...t.current_version, item_id: t.id, id: t.current_version_id }
    : null;

export function editorComparePair(t: Tile, versions: Version[], items: Tile[]): ComparePair | null {
  const image = current(t);
  if (!image) return null;
  const index = versions.findIndex((v) => v.id === image.id);
  const adjacent = versions[index - 1] ?? versions[index + 1];
  if (adjacent && adjacent.id !== image.id) return [adjacent, image];
  const center = (row: Tile) => itemToWorld(row, { u: 0.5, v: 0.5 });
  const from = center(t);
  let nearest: ImageVersion | null = null,
    distance = Infinity;
  for (const tile of items) {
    if (tile.id === t.id) continue;
    const other = current(tile);
    if (!other) continue;
    const to = center(tile),
      d = Math.hypot(to.x - from.x, to.y - from.y);
    if (d < distance) {
      nearest = other;
      distance = d;
    }
  }
  return nearest ? [image, nearest] : null;
}

export function selectionComparePair(items: Tile[]): ComparePair | null {
  if (items.length !== 2) return null;
  const [left, right] = [...items].sort((a, b) => a.x - b.x || a.y - b.y || a.id.localeCompare(b.id));
  const a = current(left),
    b = current(right);
  return a && b ? [a, b] : null;
}

// Include every canvas image's current version immediately. Fetch only metadata for the two selected
// images, retaining visited histories within this dialog. Only the two <img> elements fetch originals.
function useHistories(work: string, left: string, right: string, known?: Version[] | null) {
  const [rows, setRows] = useState<Record<string, Version[]>>(() =>
    known?.length ? { [known[0].item_id]: known } : {},
  );
  const pending = useRef(new Map<string, Promise<Version[]>>());
  const [failed, setFailed] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    for (const item_id of new Set([left, right])) {
      if (rows[item_id]) continue;
      const promises = pending.current;
      const request = promises.get(item_id) ?? api('listVersions', { params: { id: work, item_id } });
      promises.set(item_id, request);
      request.then(
        (versions) => {
          if (live) setRows((prev) => ({ ...prev, [item_id]: versions }));
        },
        () => {
          promises.delete(item_id);
          if (live) setFailed(true);
        },
      );
    }
    return () => {
      live = false;
    };
  }, [work, left, right, attempt, rows]);
  return { rows, failed, retry: () => retry((n) => n + 1) };
}
type Choices = { title: string; itemId: string; versions: ImageVersion[] }[];
function VersionPicker({
  side,
  choices,
  value,
  change,
}: {
  side: 'A' | 'B';
  choices: Choices;
  value: ImageVersion;
  change: (version: ImageVersion) => void;
}) {
  return (
    <label className="compare-picker">
      <span aria-hidden="true">{side}</span>
      <select
        aria-label={`${side} 圖`}
        value={value.id}
        onChange={(e) => {
          const id = e.currentTarget.value;
          const row = choices.flatMap((g) => g.versions).find((v) => v.id === id);
          if (row) change(row);
        }}
      >
        {choices.map((g) => (
          <optgroup key={g.itemId} label={g.title}>
            {g.versions.map((v) => (
              <option key={v.id} value={v.id}>
                {g.title} · v{v.num}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <ChevronDown size={14} aria-hidden="true" />
    </label>
  );
}
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const zero = { x: 0, y: 0 };
const limits = { min: 0.25, max: 8 };
const fitView = { ...zero, scale: null as number | null };
// Leave a sliver of the picture reachable, even after a large pan or window resize.
function limitPan(offset: number, image: number, viewport: number) {
  const max = (viewport + image) / 2 - Math.min(48, image, viewport);
  return clamp(offset, -max, max);
}
function useCamera(base: Size) {
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [view, setView] = useState(fitView);
  useLayoutEffect(() => {
    const el = viewport.current!;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const fit = Math.min(size.width / base.width, size.height / base.height, limits.max) || 1;
  const scale = view.scale ?? fit;
  const width = base.width * scale,
    height = base.height * scale;
  const x = limitPan(view.x, width, size.width),
    y = limitPan(view.y, height, size.height);
  // p is relative to the viewport center. Keep the same original pixel under p after zooming.
  function zoom(factor: number, p = zero) {
    setView((v) => {
      const before = v.scale ?? fit,
        next = clamp(before * factor, limits.min, limits.max),
        ratio = next / before;
      const anchor = (axis: 'x' | 'y', dim: keyof Size) => {
        const from = limitPan(v[axis], base[dim] * before, size[dim]);
        return limitPan(p[axis] - (p[axis] - from) * ratio, base[dim] * next, size[dim]);
      };
      return { scale: next, x: anchor('x', 'width'), y: anchor('y', 'height') };
    });
  }
  useEffect(() => {
    const el = viewport.current!;
    function wheel(e: WheelEvent) {
      e.preventDefault();
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1);
      zoom(Math.exp(-delta * 0.0015), {
        x: e.clientX - rect.left - rect.width / 2,
        y: e.clientY - rect.top - rect.height / 2,
      });
    }
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [fit, base.width, base.height, size.width, size.height]);
  const pan = (p: Point) =>
    setView({ scale, x: limitPan(p.x, width, size.width), y: limitPan(p.y, height, size.height) });
  const fitWindow = () => setView(fitView),
    actualSize = () => setView({ ...zero, scale: 1 });
  return { viewport, size, width, height, scale, x, y, pan, zoom, fitWindow, actualSize, fitted: view.scale === null };
}
type Camera = ReturnType<typeof useCamera>;
function useDivider(camera: Camera, follow: boolean) {
  const frame = useRef<HTMLDivElement>(null);
  const [split, setSplit] = useState(50);
  const drag = useRef<{ id: number; split: boolean; start: Point; pan: Point } | null>(null);
  function at(clientX: number) {
    // This is the actual on-screen image frame *after* zoom and pan, not the viewport.
    const rect = frame.current!.getBoundingClientRect();
    if (rect.width) setSplit(clamp(((clientX - rect.left) / rect.width) * 100, 0, 100));
  }
  const pointer = {
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      if (!e.isPrimary || e.button !== 0 || drag.current) return;
      const onLine = !follow && !!(e.target as Element).closest('.compare-divider');
      drag.current = {
        id: e.pointerId,
        split: onLine,
        start: { x: e.clientX, y: e.clientY },
        pan: { x: camera.x, y: camera.y },
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      if (onLine) at(e.clientX);
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      if (!e.isPrimary) return;
      const d = drag.current;
      if (!d) {
        if (follow && e.pointerType !== 'touch') at(e.clientX);
      } else if (d.id === e.pointerId) {
        if (d.split) at(e.clientX);
        else if (!camera.fitted || e.clientX !== d.start.x || e.clientY !== d.start.y)
          camera.pan({ x: d.pan.x + e.clientX - d.start.x, y: d.pan.y + e.clientY - d.start.y });
      }
    },
    onLostPointerCapture(e: PointerEvent<HTMLDivElement>) {
      if (drag.current?.id === e.pointerId) drag.current = null;
    },
    onDoubleClick() {
      if (camera.fitted) camera.actualSize();
      else camera.fitWindow();
    },
  };
  return { frame, split, setSplit, pointer };
}
function ViewControls({ camera, follow, toggle }: { camera: Camera; follow: boolean; toggle: () => void }) {
  return (
    <footer className="compare-footer">
      <div className="compare-controls">
        <div className="compare-zoom">
          <button
            type="button"
            aria-label="縮小"
            disabled={camera.scale <= limits.min}
            onClick={() => camera.zoom(1 / 1.25)}
          >
            <Minus size={17} />
          </button>
          <output aria-label="目前縮放">{Math.round(camera.scale * 100)}%</output>
          <button
            type="button"
            aria-label="放大"
            disabled={camera.scale >= limits.max}
            onClick={() => camera.zoom(1.25)}
          >
            <Plus size={17} />
          </button>
        </div>
        <button
          type="button"
          title="原尺寸"
          aria-pressed={!camera.fitted && camera.scale === 1}
          onClick={camera.actualSize}
        >
          100%
        </button>
        <button type="button" aria-pressed={camera.fitted} onClick={camera.fitWindow}>
          <Maximize size={15} /> 適應視窗
        </button>
        <button type="button" className="compare-follow" role="switch" aria-checked={follow} onClick={toggle}>
          跟隨滑鼠 <i aria-hidden="true" />
        </button>
      </div>
      <p>完整解析度對比，預設適應視窗。點擊 100% 查看原尺寸像素；拖動圖像查看局部，拖動分割線或開啟跟隨滑鼠對比。</p>
    </footer>
  );
}
function Divider({ split, setSplit, middle }: { split: number; setSplit: (value: number) => void; middle: number }) {
  return (
    <div
      className="compare-divider"
      role="slider"
      tabIndex={0}
      aria-label="對比分割線"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(split)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 10 : 1;
        const next = { ArrowLeft: split - step, ArrowRight: split + step, Home: 0, End: 100 }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        setSplit(clamp(next, 0, 100));
      }}
    >
      <span className="compare-grip" style={{ top: middle }} aria-hidden="true">
        <i />
      </span>
    </div>
  );
}
function Comparison({ work, pair, labels }: { work: string; pair: ComparePair; labels: string[] }) {
  const [follow, setFollow] = useState(false);
  const [natural, setNatural] = useState<Record<string, Size>>({});
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  // Use the larger original as the reference. A/B swap keeps the reference (and current view) unchanged.
  const dims = pair.map((v) => ({
    id: v.id,
    ...(natural[v.blob_sha] ?? { width: v.width || 1, height: v.height || 1 }),
  }));
  const base = dims.sort((a, b) => b.width * b.height - a.width * a.height || a.id.localeCompare(b.id))[0];
  const camera = useCamera(base),
    { size, width, height, x, y } = camera;
  const { frame, pointer, split, setSplit } = useDivider(camera, follow);
  const left = (size.width - width) / 2 + x,
    top = (size.height - height) / 2 + y;
  const visibleLeft = Math.max(0, left),
    visibleRight = Math.min(size.width, left + width);
  const visibleTop = Math.max(0, top),
    visibleBottom = Math.min(size.height, top + height);
  return (
    <>
      <div className="compare-viewport" data-follow={follow} ref={camera.viewport} {...pointer}>
        <div
          className="compare-frame"
          ref={frame}
          style={{ width, height, left, top, '--split': `${split}%` } as CSSProperties}
        >
          {pair.map((v, i) => (
            <img
              key={`${i}:${v.blob_sha}`}
              className={i ? 'compare-b' : 'compare-a'}
              alt={labels[i]}
              draggable={false}
              src={imageUrl(work, v.blob_sha, 'original')}
              onLoad={(e) => {
                const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
                if (w && h)
                  setNatural((s) =>
                    s[v.blob_sha]?.width === w && s[v.blob_sha]?.height === h
                      ? s
                      : { ...s, [v.blob_sha]: { width: w, height: h } },
                  );
                setBroken((s) => (s[v.blob_sha] ? { ...s, [v.blob_sha]: false } : s));
              }}
              onError={() => setBroken((s) => ({ ...s, [v.blob_sha]: true }))}
            />
          ))}
          <Divider split={split} setSplit={setSplit} middle={(visibleTop + visibleBottom) / 2 - top} />
        </div>
        <div
          className="compare-labels"
          style={{ left: visibleLeft, right: size.width - visibleRight, top: visibleTop }}
        >
          {labels.map((label, i) => (
            <span key={i}>
              <b>{i ? 'B' : 'A'}</b> {label}
            </span>
          ))}
        </div>
        {pair.some((v) => broken[v.blob_sha]) && (
          <div className="compare-status" role="alert">
            無法載入
            {pair
              .map((v, i) => broken[v.blob_sha] && (i ? 'B' : 'A'))
              .filter(Boolean)
              .join('、')}{' '}
            圖的原檔
          </div>
        )}
      </div>
      <ViewControls camera={camera} follow={follow} toggle={() => setFollow(!follow)} />
    </>
  );
}
function stop(e: { stopPropagation: () => void }) {
  e.stopPropagation();
}
export function ImageCompareModal({
  scene,
  initial,
  known,
  close,
}: {
  scene: Scene;
  initial: ComparePair;
  known?: Version[] | null;
  close: () => void;
}) {
  const work = scene.work.id;
  const [pair, setPair] = useState(initial),
    [a, b] = pair;
  const { rows, failed, retry } = useHistories(work, a.item_id, b.item_id, known);
  const choices: Choices = useMemo(
    () =>
      scene.items.flatMap((t) => {
        const v = current(t);
        if (!v) return [];
        const versions = new Map(
          [v, ...(rows[t.id] ?? []), ...pair.filter((p) => p.item_id === t.id)].map((v) => [v.id, v]),
        );
        return [{ itemId: t.id, title: titleOf(t), versions: [...versions.values()].sort((x, y) => x.num - y.num) }];
      }),
    [scene.items, rows, pair],
  );
  const labels = pair.map((v) => `${choices.find((g) => g.itemId === v.item_id)?.title ?? '圖片'} · v${v.num}`);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    // Canvas tools (including the active brush) also listen in document capture phase.
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [close]);
  return createPortal(
    <dialog
      ref={dialog}
      className="compare-backdrop"
      aria-label="圖片對比"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={stop}
      onPointerDown={stop}
      onPointerUp={stop}
      onPointerMove={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onDragOver={(e) => {
        e.preventDefault();
        stop(e);
      }}
      onDrop={(e) => {
        e.preventDefault();
        stop(e);
      }}
    >
      <header className="compare-header">
        <h2>
          <Columns2 size={18} />
          <span>圖片對比</span>
        </h2>
        <div className="compare-pickers">
          <VersionPicker side="A" choices={choices} value={a} change={(v) => setPair([v, b])} />
          <button type="button" aria-label="左右互換" title="左右互換" onClick={() => setPair([b, a])}>
            <ArrowLeftRight size={17} />
          </button>
          <VersionPicker side="B" choices={choices} value={b} change={(v) => setPair([a, v])} />
        </div>
        <button type="button" aria-label="關閉對比" title="關閉（Esc）" onClick={close}>
          <X size={18} />
        </button>
      </header>
      {failed && (
        <div className="compare-warning" role="alert">
          無法載入版本清單。
          <button type="button" onClick={retry}>
            重試
          </button>
        </div>
      )}
      <Comparison work={work} pair={pair} labels={labels} />
    </dialog>,
    document.body,
  );
}
