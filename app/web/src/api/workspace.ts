import { create } from 'zustand';
import type { CanvasEvent, Item, RequestOf, Thread, WorkSummary } from '@sakkan/shared';
import { loadSettings, openAgentView, useAgentView } from './agentView';
import { ApiError } from './apiError';
import { flushBackground } from './background';
import { commentEvent } from './commentEvents';
import { switchCommentWork, useComments } from '../comments/state';
import { api, events, uploadFile, workEvents } from './client';
import { initialView, type Point, type Scene, type View } from '../canvas/geometry';
import { itemTree } from '../canvas/groupGeometry';
import type { ActionId } from '../input/actions';
import { reportFailure } from '../debugReport';

type Notice = {
  text: string;
  command?: boolean;
  action?: () => void;
  label?: string;
  hint?: { id: ActionId; text: string };
};
interface State {
  scene: Scene | null;
  active: WorkSummary[];
  archived: WorkSummary[];
  selected: string | null;
  multi: string[];
  groupEdit: string | null;
  selectAt: Point | null;
  view: View;
  notice: Notice | null;
  fading: boolean;
  dirty: number;
}
export const useSpace = create<State>(() => ({
  scene: null,
  active: [],
  archived: [],
  selected: null,
  multi: [],
  groupEdit: null,
  selectAt: null,
  view: initialView,
  notice: null,
  fading: false,
  dirty: 0,
}));
const set = useSpace.setState,
  get = useSpace.getState;
let toastTimer: ReturnType<typeof setTimeout>,
  viewTimer: ReturnType<typeof setTimeout>,
  stopEvents: (() => void) | undefined,
  stopGlobalEvents: (() => void) | undefined;
let pendingView: { id: string; view: View } | null = null,
  switching = false,
  capture: (() => string) | null = null;
export function toast(text: string, action?: () => void, label?: string, hint?: Notice['hint']) {
  clearTimeout(toastTimer);
  set({ notice: { text, action, label, ...(hint && { hint }) } });
  toastTimer = setTimeout(() => set({ notice: null }), 3000);
}
export function showCommand(text: string) {
  clearTimeout(toastTimer);
  set({ notice: { text, command: true, label: '關閉', action: () => set({ notice: null }) } });
}
function failureToast(text: string) {
  toast(text);
  reportFailure(text);
}
export const run = (fn: () => Promise<unknown>) => {
  void fn().catch((e) => failureToast(e instanceof Error ? e.message : '操作失敗'));
};
export const select = (id: string | null, at?: Point) =>
  set({ selected: id, multi: [], groupEdit: null, selectAt: at ?? null });
export function selectMany(ids: string[], at?: Point) {
  if (ids.length < 2) select(ids[0] ?? null, at);
  else set({ selected: null, multi: ids, groupEdit: null, selectAt: null });
}
export const selectedIds = ({ selected, multi }: Pick<State, 'selected' | 'multi'> = get()) =>
  selected ? [selected] : multi;
export function toggleSelected(id: string, at: Point) {
  const { scene } = get();
  if (!scene) return;
  const tree = itemTree(scene.items);
  const t = tree.index.get(id);
  if (!t) return;
  const ids = selectedIds();
  // The most recently added item takes precedence over overlapping ancestors/descendants.
  const related = new Set([id, ...Array.from(tree.ancestors(t), (p) => p.id), ...tree.descendants(t).map((p) => p.id)]);
  const next = ids.includes(id) ? ids.filter((i) => i !== id) : [...ids.filter((i) => !related.has(i)), id];
  selectMany(next, at);
}
export function setCapture(fn: (() => string) | null) {
  capture = fn;
}
export async function cover(keepalive = false) {
  const s = get().scene;
  if (!capture || !s) return;
  const url = capture();
  const png = Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0));
  await api('putCover', { params: { id: s.work.id }, body: png }, keepalive && png.length < 60000);
}
export function viewport(view: View) {
  const id = get().scene?.work.id;
  if (!id) return;
  set({ view });
  pendingView = { id, view };
  clearTimeout(viewTimer);
  viewTimer = setTimeout(() => run(() => flushView()), 1000);
}
export async function flushView() {
  clearTimeout(viewTimer);
  if (!pendingView) return;
  const { id, view } = pendingView;
  pendingView = null;
  await api('patchWork', { params: { id }, body: { viewport_json: view } }, true);
}
let listSequence = 0;
export function applyWorkSummary(summary: WorkSummary) {
  set((state) => {
    const active = state.active.filter((row) => row.id !== summary.id);
    const archived = state.archived.filter((row) => row.id !== summary.id);
    if (summary.archived_at) archived.push(summary);
    else active.push(summary);
    active.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return { active, archived };
  });
}
export function dismissPermission(requestId: string) {
  const scene = get().scene;
  if (!scene) return;
  const permissions = scene.permissions.filter((request) => request.id !== requestId);
  set({ scene: { ...scene, permissions } });
}
// A newer call may overwrite the store first, so callers that need the list use the returned rows.
export async function lists() {
  const n = ++listSequence;
  const [active, archived] = await Promise.all([api('listWorks', {}), api('listWorks', { query: { archived: '1' } })]);
  active.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  if (n === listSequence) set({ active, archived });
  return active;
}
export function applyThread(t: Thread) {
  const scene = get().scene;
  if (!scene || scene.work.id !== t.work_id) return;
  const threads = scene.threads.map((row) =>
    row.id === t.id && row.updated_at <= t.updated_at ? { ...row, ...t } : row,
  );
  set({ scene: { ...scene, threads } });
}
function liveSelection(items: TileSummary[]) {
  const { selected, multi, groupEdit } = get();
  const ids = new Set(items.map((t) => t.id));
  const next = multi.filter((id) => ids.has(id));
  return {
    selected: next.length === 1 ? next[0] : selected && ids.has(selected) ? selected : null,
    multi: next.length > 1 ? (next.length === multi.length ? multi : next) : multi.length ? [] : multi,
    groupEdit: groupEdit && ids.has(groupEdit) ? groupEdit : null,
  };
}
type TileSummary = Scene['items'][number];
export function applyItems(rows: readonly Item[]) {
  const scene = get().scene;
  if (!scene || !rows.length) return;
  const byId = new Map(scene.items.map((t) => [t.id, t]));
  let changed = false;
  for (const t of rows) {
    if (t.work_id !== scene.work.id) continue;
    const { work_id, created_at, updated_at, archived_at, ...row } = t;
    const old = byId.get(t.id);
    if (old && old.rev > row.rev) continue;
    changed = true;
    if (archived_at) byId.delete(t.id);
    else
      byId.set(t.id, {
        ...row,
        current_version: old?.current_version_id === row.current_version_id ? old.current_version : null,
      });
  }
  if (!changed) return;
  const items = [...byId.values()];
  set({ scene: { ...scene, items }, dirty: get().dirty + 1, ...liveSelection(items) });
}
const applyItem = (t: Item) => applyItems([t]);
let pendingReload: { id: string; events: CanvasEvent[]; done: Promise<void> } | undefined;
function reload(id: string): Promise<void> {
  if (pendingReload?.id === id) return pendingReload.done;
  const pending = { id, events: [] as CanvasEvent[], done: Promise.resolve() };
  pendingReload = pending;
  pending.done = (async () => {
    let applied = -1;
    try {
      const s = await api('getWork', { params: { id } });
      if (pending !== pendingReload || get().scene?.work.id !== id) return;
      applied = s.seq;
      set({
        scene: s,
        dirty: get().dirty + 1,
        ...liveSelection(s.items),
      });
    } finally {
      if (pendingReload === pending) {
        pendingReload = undefined;
        for (const e of pending.events) if (e.seq > applied || e.type === 'snapshot.reset') receive(id, e);
      }
    }
  })();
  return pending.done;
}
function receive(id: string, e: CanvasEvent) {
  const scene = get().scene;
  if (scene?.work.id !== id) return;
  if (e.type !== 'snapshot.reset' && e.seq <= scene.seq) return;
  // Work snapshots don't contain history or running-agent status. Refresh those even during a reload.
  if (e.type === 'history.updated' || e.type === 'snapshot.reset')
    useAgentView.setState((s) => ({ historyRevision: s.historyRevision + 1 }));
  if (e.type === 'agent.status' || e.type === 'snapshot.reset') run(lists);
  if (pendingReload?.id === id) {
    pendingReload.events.push(e);
    return;
  }
  set({ scene: { ...scene, seq: e.seq } });
  if (
    e.type === 'snapshot.reset' ||
    e.type === 'message.status' ||
    e.type === 'permission.created' ||
    e.type === 'permission.updated'
  ) {
    if (useComments.getState().threadId) useComments.setState((s) => ({ revision: s.revision + 1 }));
    return run(() => reload(id));
  }
  if (
    e.type === 'layer.created' ||
    e.type === 'layer.updated' ||
    e.type === 'layer.restored' ||
    e.type === 'layer.archived'
  ) {
    const layers = scene.layers.filter((l) => l.id !== e.payload.id);
    if (!e.payload.archived_at) layers.push(e.payload);
    set({ scene: { ...scene, layers, seq: e.seq }, dirty: get().dirty + 1 });
    return;
  }
  if (e.type === 'version.created') return run(() => reload(id));
  if (e.type === 'version.updated') {
    const { item_id, id: version, poster_sha, media_json, height } = e.payload;
    const items = scene.items.map((t) =>
      t.id === item_id && t.current_version_id === version && t.current_version
        ? { ...t, current_version: { ...t.current_version, poster_sha, media_json, height } }
        : t,
    );
    set({ scene: { ...scene, items, seq: e.seq }, dirty: get().dirty + 1 });
    return;
  }
  const comments = commentEvent(scene, e);
  if (comments) {
    set({ scene: { ...comments, seq: e.seq } });
    return;
  }
  if (e.type === 'work.updated') {
    if (scene.work.rev <= e.payload.rev) set({ scene: { ...scene, work: e.payload, seq: e.seq } });
    run(lists);
    return;
  }
  if (
    e.type === 'item.created' ||
    e.type === 'item.updated' ||
    e.type === 'item.archived' ||
    e.type === 'item.restored'
  ) {
    const old = scene.items.find((t) => t.id === e.payload.id);
    applyItem(e.payload);
    if (
      !e.payload.archived_at &&
      e.payload.current_version_id &&
      old?.current_version_id !== e.payload.current_version_id
    )
      run(() => reload(id));
  }
}
const pause = () => new Promise((r) => setTimeout(r, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 120));
export async function openWork(id: string) {
  if (switching || get().scene?.work.id === id) return;
  switching = true;
  try {
    if (get().scene) {
      await Promise.all([cover(), flushView(), flushBackground()]);
      set({ fading: true });
      await pause();
    }
    const scene = await api('getWork', { params: { id } });
    stopEvents?.();
    pendingReload = undefined;
    switchCommentWork(id);
    openAgentView(id);
    set({
      scene,
      selected: null,
      multi: [],
      groupEdit: null,
      selectAt: null,
      view: scene.work.viewport_json ?? initialView,
      fading: false,
      dirty: 0,
    });
    stopEvents = events(id, scene.seq, (e) => receive(id, e));
    await lists();
  } finally {
    switching = false;
    set({ fading: false });
  }
}
export async function newWork() {
  const previous = get().scene?.work.id;
  await flushBackground();
  const w = await api('createWork', { body: previous ? { copy_settings_from: previous } : {} });
  await openWork(w.id);
}
export async function start() {
  run(loadSettings);
  stopGlobalEvents?.();
  stopGlobalEvents = workEvents(
    ({ payload }) => applyWorkSummary(payload),
    () => run(lists),
  );
  const active = await lists();
  const w = [...active].sort((a, b) => (b.opened_at ?? '').localeCompare(a.opened_at ?? ''))[0];
  if (w) await openWork(w.id);
  else await newWork();
}
export async function rename(id: string, title: string) {
  if (!title.trim()) return;
  const w = await api('patchWork', { params: { id }, body: { title: title.trim() } });
  const scene = get().scene;
  if (scene?.work.id === id) set({ scene: { ...scene, work: w } });
  await lists();
}
export async function restore(id: string) {
  await api('restoreWork', { params: { id } });
  await lists();
}
export async function archive(w: WorkSummary) {
  const current = get().scene?.work.id === w.id;
  const pos = get().active.findIndex((row) => row.id === w.id);
  await api('archiveWork', { params: { id: w.id } });
  await lists();
  if (current) {
    const rows = get().active;
    const next = rows[Math.min(pos, rows.length - 1)];
    if (next) await openWork(next.id);
    else await newWork();
  }
  toast(`已封存「${w.title}」`, () => run(() => restore(w.id)), '復原');
}
export async function patch(id: string, item_id: string, body: RequestOf<'patchItem'>['body']) {
  const result = await api('patchItem', { params: { id, item_id }, body }).catch(async (e) => {
    await reload(id);
    throw e;
  });
  applyItem(result);
  if ('current_version_id' in body) await reload(id);
}
export async function remove(id: string, item_id: string) {
  const t = get().scene?.items.find((i) => i.id === item_id);
  if (!t) return;
  if (t.locked) {
    failureToast('已鎖定，不能刪除');
    return;
  }
  applyItem(await api('archiveItem', { params: { id, item_id } }));
  toast('已刪除', undefined, undefined, { id: 'undo', text: '復原' });
}
export async function history(key: 'undo' | 'redo') {
  const id = get().scene?.work.id;
  if (id) await historyAction(id, () => api(key, { params: { id } }));
}
export async function historyAction(id: string, action: () => Promise<unknown>) {
  try {
    await action();
  } catch (e) {
    if (get().scene?.work.id !== id) return;
    if (e instanceof ApiError && e.status === 409 && e.conflictId) {
      useAgentView.setState({ conflict: { work: id, step: e.conflictId } });
      failureToast(e.message);
    } else throw e;
  }
}
export async function upload(id: string, file: File, point: { x: number; y: number }, clipboard: boolean) {
  const { item } = await uploadFile(id, file, clipboard);
  await patch(id, item.id, { ...point, rev: item.rev });
}
