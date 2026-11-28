import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Copy, Download, Eye, EyeOff, Layers, Package, Pin, RotateCcw } from 'lucide-react';
import { between, titleOf, type RequestOf } from '@sakkan/shared';
import { api } from '../api/client';
import { applyItems, patch, run, select, useSpace } from '../api/workspace';
import type { Size } from '../comments/model';
import { clampEdge, useUiScale, viewportLayoutSize } from '../ui/scale';
import { byZ, opacityOf, type Point, type Tile } from './geometry';
import { imageUrl } from './layerAssets';
import { blendLabel, blendModes, blendOf, noPreview, type Cluster, type OverlapPreview } from './overlapLayers';
import './psd/psd-panel.css';
import './overlap-panel.css';

type Props = {
  workId: string;
  cluster: Cluster;
  size: Size;
  selected: string | null;
  pinned: boolean;
  pin: () => void;
  preview: OverlapPreview;
  setPreview: Dispatch<SetStateAction<OverlapPreview>>;
};
type Fields = Omit<RequestOf<'patchItem'>['body'], 'rev'>;
type Bounds = 'base' | 'union';
type Menu = { id: string; at: Point };
type Action = { label: string; perform: () => void; disabled?: boolean };

function usePlacement(box: Cluster['box'], size: Size) {
  const ref = useRef<HTMLElement>(null),
    zoom = useUiScale(),
    view = useSpace((s) => s.view);
  useLayoutEffect(() => {
    const el = ref.current!;
    const rect = new DOMRect(
      view.x + box.x * view.scale,
      view.y + box.y * view.scale,
      box.w * view.scale,
      box.h * view.scale,
    );
    const place = () => {
      const width = el.offsetWidth,
        height = el.offsetHeight;
      const right = rect.right + 14;
      const x = right + width * zoom <= size.width ? right : rect.left - 14 - width * zoom;
      el.style.left = `${clampEdge(x / zoom, width, size.width / zoom)}px`;
      el.style.top = `${clampEdge(rect.top / zoom, height, size.height / zoom)}px`;
    };
    const ro = new ResizeObserver(place);
    ro.observe(el);
    place();
    return () => ro.disconnect();
  }, [box.x, box.y, box.w, box.h, size.width, size.height, view, zoom]);
  return ref;
}
function Opacity({
  value,
  disabled,
  preview,
  commit,
}: {
  value: number;
  disabled: boolean;
  preview: (n: number | null) => void;
  commit: (n: number) => void;
}) {
  const zoom = useUiScale(),
    [draft, edit] = useState<string | null>(null),
    cancel = useRef(false),
    input = useRef<HTMLInputElement>(null);
  const drag = useRef<{ id: number; x: number; start: number; value: number; moved: boolean } | null>(null);
  const pct = Math.round(value * 100),
    open = () => {
      cancel.current = false;
      edit(String(pct));
    };
  useLayoutEffect(() => {
    if (draft !== null && document.activeElement !== input.current) input.current?.select();
  }, [draft]);
  return draft !== null ? (
    <label className="psd-scrub editing">
      <span>不透明度</span>
      <input
        ref={input}
        type="number"
        aria-label="不透明度"
        min={0}
        max={100}
        value={draft}
        onChange={(e) => edit(e.target.value)}
        onKeyDown={(e) => {
          if (!e.nativeEvent.isComposing && (e.key === 'Enter' || e.key === 'Escape')) {
            e.preventDefault();
            cancel.current = e.key === 'Escape';
            e.currentTarget.blur();
          }
        }}
        onBlur={() => {
          if (!disabled && !cancel.current && draft.trim() && Number.isFinite(Number(draft)))
            commit(Math.min(100, Math.max(0, Number(draft))) / 100);
          edit(null);
        }}
      />{' '}
      %
    </label>
  ) : (
    <button
      type="button"
      className="psd-scrub"
      aria-label={`不透明度 ${pct}%`}
      title="左右拖曳調整，Shift 精調；點一下輸入百分比"
      disabled={disabled}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id: e.pointerId, x: e.clientX, start: e.clientX, value: pct, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d?.id !== e.pointerId || (!d.moved && Math.abs(e.clientX - d.start) < 3)) return;
        d.moved = true;
        d.value = Math.min(100, Math.max(0, d.value + ((e.clientX - d.x) / zoom) * (e.shiftKey ? 0.1 : 0.5)));
        d.x = e.clientX;
        preview(Math.round(d.value) / 100);
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        if (d?.id !== e.pointerId) return;
        drag.current = null;
        if (d.moved) commit(Math.round(d.value) / 100);
        else open();
      }}
      onLostPointerCapture={() => {
        if (drag.current) {
          drag.current = null;
          preview(null);
        }
      }}
      onClick={(e) => {
        if (!e.detail) open();
      }}
    >
      <span>不透明度</span>
      <b>{pct}%</b>
    </button>
  );
}
function ContextMenu({ at, actions, close }: { at: Point; actions: Action[]; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null),
    zoom = useUiScale();
  useLayoutEffect(() => {
    const el = ref.current!,
      before = document.activeElement;
    const place = () => {
      const s = viewportLayoutSize(zoom);
      el.style.left = `${clampEdge(at.x / zoom, el.offsetWidth, s.width)}px`;
      el.style.top = `${clampEdge(at.y / zoom, el.offsetHeight, s.height)}px`;
    };
    place();
    el.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('resize', place);
      if (el.contains(document.activeElement) && before instanceof HTMLElement && before.isConnected)
        before.focus({ preventScroll: true });
    };
  }, [at.x, at.y, zoom]);
  useEffect(() => {
    const outside = (e: globalThis.PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('blur', close);
    };
  }, [close]);
  return createPortal(
    <div
      ref={ref}
      className="glass psd-context-menu overlap-context-menu"
      role="menu"
      aria-label="重疊圖層操作"
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || e.key === 'Tab') {
          e.preventDefault();
          close();
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const buttons = Array.from(ref.current!.querySelectorAll<HTMLButtonElement>('button:enabled')),
            i = buttons.indexOf(document.activeElement as HTMLButtonElement);
          buttons.at((i + (e.key === 'ArrowDown' ? 1 : -1)) % buttons.length)?.focus();
        }
      }}
    >
      {actions.map((a, i) => (
        <button
          key={a.label}
          role="menuitem"
          className={i === 4 ? 'overlap-menu-divider' : undefined}
          disabled={a.disabled}
          onClick={() => {
            close();
            a.perform();
          }}
        >
          {i === 4 ? <ArrowUp size={13} /> : i === 5 ? <ArrowDown size={13} /> : null}
          {a.label}
        </button>
      ))}
    </div>,
    document.body,
  );
}
function useEyeSweep(rows: Tile[], hide: (t: Tile, v: boolean) => void, solo: (id: string) => void) {
  const gesture = useRef<{ pointer: number; hidden: boolean; last: number; seen: Set<string> } | null>(null);
  useEffect(() => {
    const ac = new AbortController(),
      done = () => {
        gesture.current = null;
      };
    for (const ev of ['pointerup', 'pointercancel', 'blur'])
      window.addEventListener(ev, done, { capture: true, signal: ac.signal });
    return () => ac.abort();
  }, []);
  return {
    down(e: PointerEvent<HTMLButtonElement>, i: number) {
      if (!e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      const t = rows[i];
      if (e.altKey) {
        gesture.current = null;
        solo(t.id);
        return;
      }
      gesture.current = { pointer: e.pointerId, hidden: !t.hidden, last: i, seen: new Set([t.id]) };
      hide(t, !t.hidden);
    },
    enter(e: PointerEvent<HTMLButtonElement>, i: number) {
      const g = gesture.current;
      if (g?.pointer !== e.pointerId || !(e.buttons & 1)) return;
      for (const t of rows.slice(Math.min(i, g.last), Math.max(i, g.last) + 1))
        if (!g.seen.has(t.id)) {
          g.seen.add(t.id);
          hide(t, g.hidden);
        }
      g.last = i;
    },
  };
}
function useRows(rows: Tile[], selected: string | null) {
  const [selection, set] = useState({ ids: selected ? [selected] : [], anchor: selected, focus: selected });
  const inCluster = rows.some((t) => t.id === selected);
  useEffect(() => {
    if (selected && inCluster) set({ ids: [selected], anchor: selected, focus: selected });
  }, [selected, inCluster]);
  const ids = selection.ids.filter((id) => rows.some((t) => t.id === id));
  const active =
    rows.find((t) => t.id === selection.focus && ids.includes(t.id)) ?? rows.find((t) => t.id === ids.at(-1));
  function pick(e: MouseEvent, id: string) {
    const add = e.ctrlKey || e.metaKey;
    if (e.shiftKey && selection.anchor) {
      const a = rows.findIndex((t) => t.id === selection.anchor),
        b = rows.findIndex((t) => t.id === id);
      if (a >= 0) {
        set({
          ...selection,
          focus: id,
          ids: [...new Set([...(add ? ids : []), ...rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((t) => t.id)])],
        });
        return;
      }
    }
    if (add) {
      const next = ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id];
      set({ ids: next, anchor: id, focus: next.includes(id) ? id : (next.at(-1) ?? null) });
    } else {
      set({ ids: [id], anchor: id, focus: id });
      select(id);
    }
  }
  return { ids, active, pick, only: (id: string) => set({ ids: [id], anchor: id, focus: id }) };
}
function useActions({ workId, cluster, setPreview }: Props, bounds: Bounds) {
  const queue = useRef<Promise<unknown>>(Promise.resolve()),
    [busy, setBusy] = useState(false),
    locked = useRef(false);
  function update(t: Tile, fields: (latest: Tile) => Fields | null) {
    const next = queue.current.then(async () => {
      const scene = useSpace.getState().scene,
        latest = scene?.items.find((v) => v.id === t.id);
      if (scene?.work.id !== workId || !latest) return;
      const body = fields(latest);
      if (body) await patch(workId, t.id, { ...body, rev: latest.rev });
    });
    queue.current = next.catch(() => {});
    return next;
  }
  function reorder(t: Tile, target: Tile) {
    if (t === target || t.locked) return;
    run(() =>
      update(t, () => {
        const all = (useSpace.getState().scene?.items ?? []).filter((v) => v.id !== t.id).sort(byZ);
        const at = all.findIndex((v) => v.id === target.id);
        if (at < 0) return null;
        const after = byZ(t, target) < 0,
          i = at + (after ? 1 : 0);
        return { z: between(all[i - 1]?.z, all[i]?.z) };
      }),
    );
  }
  function output(mode: 'flatten' | 'psd' | 'export', sources: Tile[], replace = false) {
    if (locked.current || sources.length < 2 || sources.length > 64) return;
    locked.current = true;
    setBusy(true);
    run(async () => {
      try {
        await queue.current;
        const params = { id: workId },
          item_ids = sources.map((t) => t.id);
        if (mode === 'export') {
          const bytes = await api('exportCanvasStack', { params, body: { item_ids, bounds } }),
            url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
          try {
            const a = document.createElement('a');
            a.href = url;
            a.download = `${titleOf(cluster.layers[0])} · 組合.png`;
            a.click();
          } finally {
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }
        } else {
          const r = await api('stackCanvasImages', { params, body: { item_ids, bounds, mode, replace } });
          if (useSpace.getState().scene?.work.id !== workId) return;
          applyItems([r.item]);
          // An undo can archive the result via SSE before the POST response arrives.
          // applyItems rejects that stale revision; selection must respect it as well.
          if ((mode === 'psd' || replace) && useSpace.getState().scene?.items.some((t) => t.id === r.item.id))
            select(r.item.id);
        }
      } finally {
        locked.current = false;
        setBusy(false);
      }
    });
  }
  function hide(t: Tile, hidden: boolean) {
    if (t.locked) return;
    setPreview((p) => ({ ...p, solo: null }));
    run(() => update(t, (latest) => (latest.hidden === hidden ? null : { hidden })));
  }
  return { busy, update, reorder, output, hide };
}
function Footer({ disabled, output }: { disabled: boolean; output: (mode: 'flatten' | 'psd' | 'export') => void }) {
  return (
    <>
      <div className="psd-hint">Alt+點眼睛 獨顯 · 按住眼睛滑掃批次開關</div>
      <footer className="psd-footer">
        <button className="psd-materialize" disabled={disabled} onClick={() => output('flatten')}>
          <Copy size={13} />
          另存組合到畫布
        </button>
        <button
          className="psd-icon"
          disabled={disabled}
          title="打包為 PSD 圖層"
          aria-label="打包為 PSD 圖層"
          onClick={() => output('psd')}
        >
          <Package size={15} />
        </button>
        <button
          className="psd-icon"
          disabled={disabled}
          title="匯出原解析度 PNG"
          aria-label="匯出原解析度 PNG"
          onClick={() => output('export')}
        >
          <Download size={15} />
        </button>
      </footer>
    </>
  );
}
const transfer = 'application/x-sakkan-overlap-layer';
type ListProps = {
  work: string;
  rows: Tile[];
  solo: string | null;
  selection: ReturnType<typeof useRows>;
  actions: ReturnType<typeof useActions>;
  toggleSolo: (id: string) => void;
  menu: (m: Menu) => void;
};
function LayerList({ work, rows, solo, selection, actions, toggleSolo, menu }: ListProps) {
  const sweep = useEyeSweep(rows, actions.hide, toggleSolo);
  return (
    <div className="psd-tree psd-list" role="tree" aria-label="畫布圖層" aria-multiselectable="true">
      {rows.map((t, i) => {
        const name = titleOf(t),
          mode = blendOf(t),
          shown = solo ? t.id === solo : !t.hidden,
          sha = t.current_version?.poster_sha ?? t.current_version?.blob_sha;
        return (
          <div
            key={t.id}
            className={`psd-row${shown ? '' : ' off'}`}
            role="treeitem"
            aria-label={name}
            aria-selected={selection.ids.includes(t.id)}
            tabIndex={0}
            draggable={!t.locked && !actions.busy}
            onDragStart={(e) => {
              e.dataTransfer.setData(transfer, t.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes(transfer)) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              const from = rows.find((v) => v.id === e.dataTransfer.getData(transfer));
              if (from && !actions.busy) actions.reorder(from, t);
            }}
            onClick={(e) => selection.pick(e, t.id)}
            onKeyDown={(e) => {
              if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                selection.only(t.id);
                select(t.id);
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              if (!selection.ids.includes(t.id)) selection.only(t.id);
              menu({ id: t.id, at: { x: e.clientX, y: e.clientY } });
            }}
          >
            <span className="psd-thumb">
              {sha && <img draggable={false} loading="lazy" src={imageUrl(work, sha, 320)} alt="" />}
            </span>
            <div className="psd-row-info">
              <div className="psd-name-line">
                <span className="psd-name" title={name}>
                  {name}
                </span>
                {i === rows.length - 1 && <small>底圖</small>}
              </div>
              <small className="psd-sub">
                {mode !== 'normal' && `${blendLabel(mode)} · `}
                {Math.round(opacityOf(t) * 100)}%
              </small>
            </div>
            <button
              className={`psd-eye${solo === t.id ? ' solo' : ''}`}
              title="按住滑掃開關，Alt+點擊獨奏"
              aria-label={`${name}可見度`}
              aria-pressed={shown}
              disabled={actions.busy}
              onPointerDown={(e) => sweep.down(e, i)}
              onPointerEnter={(e) => sweep.enter(e, i)}
              onClick={(e) => {
                e.stopPropagation();
                if (!e.detail) actions.hide(t, !t.hidden);
              }}
            >
              {shown ? <Eye size={14} /> : <EyeOff size={14} />}
            </button>
          </div>
        );
      })}
    </div>
  );
}
function menuActions(t: Tile, layers: Tile[], ids: string[], a: ReturnType<typeof useActions>): Action[] {
  const i = layers.indexOf(t),
    lower = layers[i - 1],
    upper = layers[i + 1];
  const merge = (label: string, rows: Tile[]): Action => ({
    label,
    disabled: a.busy || rows.length < 2 || rows.length > 64 || rows.some((r) => r.locked),
    perform: () => a.output('flatten', rows, true),
  });
  return [
    merge('向下合併', lower ? [lower, t] : []),
    merge('向上合併', upper ? [t, upper] : []),
    merge(
      '合併所選圖層',
      layers.filter((r) => ids.includes(r.id)),
    ),
    merge(
      '合併可見圖層',
      layers.filter((r) => !r.hidden),
    ),
    { label: '上移一層', disabled: a.busy || !upper || t.locked, perform: () => a.reorder(t, upper) },
    { label: '下移一層', disabled: a.busy || !lower || t.locked, perform: () => a.reorder(t, lower) },
  ];
}
function Header({
  count,
  pin,
  pinned,
  canReset,
  reset,
}: Pick<Props, 'pin' | 'pinned'> & { count: number; canReset: boolean; reset: () => void }) {
  return (
    <header className="psd-head">
      <Layers size={14} />
      <span>圖層</span>
      <small>{count} 層</small>
      <i />
      <button
        className="psd-icon"
        title={pinned ? '取消釘選' : '釘選面板'}
        aria-label="釘選面板"
        aria-pressed={pinned}
        onClick={pin}
      >
        <Pin size={14} />
      </button>
      <button
        className="psd-icon"
        title="重設目前圖層：顯示、正常、100%"
        aria-label="重設目前圖層"
        disabled={!canReset}
        onClick={reset}
      >
        <RotateCcw size={14} />
      </button>
    </header>
  );
}
function BoundsStrip({ value, change }: { value: Bounds; change: (b: Bounds) => void }) {
  return (
    <div className="psd-comps" role="group" aria-label="合成範圍">
      <div className="psd-comp-strip">
        {(['base', 'union'] as const).map((b, i) => (
          <button key={b} className="psd-comp" aria-pressed={value === b} onClick={() => change(b)}>
            {i ? '保留全部範圍' : '按底圖範圍'}
          </button>
        ))}
      </div>
    </div>
  );
}
const defaultAppearance = (t: Tile) => !t.hidden && blendOf(t) === 'normal' && opacityOf(t) === 1;
function resetAppearance(t: Tile): Fields | null {
  return defaultAppearance(t)
    ? null
    : { hidden: false, data_json: { ...t.data_json, blend_mode: 'normal', opacity: 1 } };
}
export function OverlapLayerPanel(props: Props) {
  const { workId, cluster, selected, pinned, pin, size, preview, setPreview } = props;
  const [bounds, setBounds] = useState<Bounds>('base'),
    [menu, setMenu] = useState<Menu | null>(null);
  const ref = usePlacement(cluster.box, size),
    rows = [...cluster.layers].reverse(),
    selection = useRows(rows, selected),
    active = selection.active;
  const a = useActions(props, bounds),
    menuRow = cluster.layers.find((t) => t.id === menu?.id);
  const disabled = a.busy || !active || active.locked;
  const solo = cluster.layers.some((t) => t.id === preview.solo) ? preview.solo : null;
  useEffect(() => () => setPreview(noPreview), [setPreview]);
  const scrub = (n: number | null) =>
    setPreview((p) => ({ ...p, opacity: active && n !== null ? { id: active.id, value: n } : null }));
  return (
    <section
      ref={ref}
      className="glass panel psd-layer-panel overlap-layer-panel"
      aria-label="重疊圖層面板"
      aria-busy={a.busy}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) e.stopPropagation();
      }}
    >
      <Header
        count={rows.length}
        {...{ pinned, pin }}
        canReset={!!active && !disabled && (!!solo || !defaultAppearance(active))}
        reset={() => {
          setPreview(noPreview);
          if (active) run(() => a.update(active, resetAppearance));
        }}
      />
      <BoundsStrip value={bounds} change={setBounds} />
      <div className="psd-controls">
        <div className="psd-active-line">
          <select
            aria-label="混合模式"
            disabled={disabled}
            value={active ? blendOf(active) : 'normal'}
            onChange={(e) => {
              const blend_mode = e.target.value;
              if (active) run(() => a.update(active, (t) => ({ data_json: { ...t.data_json, blend_mode } })));
            }}
          >
            {blendModes.map((m) => (
              <option key={m} value={m}>
                {blendLabel(m)}
              </option>
            ))}
          </select>
          <Opacity
            key={active?.id}
            value={active ? (preview.opacity?.id === active.id ? preview.opacity.value : opacityOf(active)) : 1}
            disabled={disabled}
            preview={scrub}
            commit={(opacity) => {
              if (!active) return;
              scrub(opacity);
              run(async () => {
                try {
                  await a.update(active, (t) =>
                    opacityOf(t) === opacity ? null : { data_json: { ...t.data_json, opacity } },
                  );
                } finally {
                  setPreview((p) =>
                    p.opacity?.id === active.id && p.opacity.value === opacity ? { ...p, opacity: null } : p,
                  );
                }
              });
            }}
          />
        </div>
      </div>
      <LayerList
        work={workId}
        {...{ rows, selection, solo }}
        actions={a}
        menu={setMenu}
        toggleSolo={(id) => setPreview((p) => ({ ...p, solo: p.solo === id ? null : id }))}
      />
      <Footer disabled={a.busy || rows.length > 64} output={(mode) => a.output(mode, cluster.layers)} />
      {menu && menuRow && (
        <ContextMenu
          at={menu.at}
          actions={menuActions(menuRow, cluster.layers, selection.ids, a)}
          close={() => setMenu(null)}
        />
      )}
    </section>
  );
}
