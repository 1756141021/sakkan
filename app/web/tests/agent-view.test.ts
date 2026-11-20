import { afterEach, expect, it, vi } from 'vitest';
import { watchNewMark } from '../src/canvas/watchNewMark';
import { uid } from '../src/api/fixtures';
import { reportPresence, operatingIds } from '../src/canvas/usePresence';
import { item } from '../src/api/fixtures';
import { openAgentView, toggleNotes, useAgentView } from '../src/api/agentView';
const seen = vi.fn();
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  seen.mockClear();
});
it('click mode clears only selected items; switching mode cancels the dwell', () => {
  vi.useFakeTimers();
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true }));
  vi.stubGlobal('window', new EventTarget());
  const stop = watchNewMark('seen', true, true, seen);
  vi.advanceTimersByTime(1499);
  stop?.();
  watchNewMark('click', false, true, seen);
  vi.advanceTimersByTime(2000);
  expect(seen).not.toHaveBeenCalled();
  watchNewMark('click', true, true, seen);
  expect(seen).toHaveBeenCalledOnce();
});
it('seen requires 1500 continuous visible foreground milliseconds', () => {
  vi.useFakeTimers();
  const doc = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', new EventTarget());
  watchNewMark('seen', true, false, seen);
  vi.advanceTimersByTime(2000);
  expect(seen).not.toHaveBeenCalled();
  const stop = watchNewMark('seen', false, true, seen);
  vi.advanceTimersByTime(1450);
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(2000);
  expect(seen).not.toHaveBeenCalled();
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(1499);
  expect(seen).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(seen).toHaveBeenCalledOnce();
  stop?.();
});
it('PUT presence sends selection, drag/resize, pen and comment image ids every 2 seconds, then [] once', () => {
  vi.useFakeTimers();
  const sent = vi.fn(async () => new Response(JSON.stringify({ ok: true })));
  vi.stubGlobal('fetch', sent);
  const work = uid(),
    selected = uid(),
    drag = uid(),
    pen = uid(),
    t = { ...item(work, 'a'), current_version: null };
  const mark = { kind: 'area' as const, item_id: t.id, world_rect_json: { x: 0, y: 0, w: 10, h: 10 } };
  const ids = [selected, drag, pen, t.id].sort();
  const stop = reportPresence(work, operatingIds([t], selected, drag, pen, [mark, mark]));
  const req = (ids: string[]) => expect.objectContaining({ method: 'PUT', body: JSON.stringify({ item_ids: ids }) });
  expect(sent).toHaveBeenLastCalledWith(`/api/works/${work}/presence`, req(ids));
  vi.advanceTimersByTime(1999);
  expect(sent).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(sent).toHaveBeenCalledTimes(2);
  stop?.();
  reportPresence(work, operatingIds([t], null, null, null, []));
  expect(sent).toHaveBeenLastCalledWith(`/api/works/${work}/presence`, req([]));
  vi.advanceTimersByTime(4000);
  expect(sent).toHaveBeenCalledTimes(3);
});
it('note visibility is per work and storage errors fall back to visible', () => {
  const values = new Map();
  vi.stubGlobal('localStorage', {
    setItem: (k: string, v: string) => values.set(k, v),
    getItem: (k: string) => values.get(k),
  });
  openAgentView('A');
  toggleNotes('A');
  openAgentView('B');
  expect(useAgentView.getState().hiddenWork).toBeNull();
  openAgentView('A');
  expect(useAgentView.getState().hiddenWork).toBe('A');
  vi.stubGlobal('localStorage', {});
  toggleNotes('A');
  openAgentView('A');
  expect(useAgentView.getState().hiddenWork).toBeNull();
});
