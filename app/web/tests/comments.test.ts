import { expect, it } from 'vitest';
import type { Agent, Session, ThreadSummary } from '@parallel/shared';
import type { Tile } from '../src/canvas/geometry';
import { canvasShortcuts } from '../src/canvas/shortcuts';
import { captureSize, defaultTarget, owner, panelPosition, selectionLabel, type Rect } from '../src/comments/model';
const screen = { width: 1000, height: 800 },
  r: Rect = { x: 200, y: 100, w: 100, h: 200 };
const tile = {
  ...r,
  id: 'a',
  rotation: 0,
  kind: 'image',
  data_json: { name: '山稜' },
  current_version: { num: 2, width: 400, height: 800 },
} as Tile;
it('anchors right, then left, then below and clamps the stack to the viewport', () => {
  expect(panelPosition(r, screen, 200)).toEqual({ left: 312, top: 100, width: 300 });
  expect(panelPosition({ ...r, x: 700 }, screen, 200)).toEqual({ left: 388, top: 100, width: 300 });
  expect(panelPosition({ ...r, w: 750 }, screen, 200)).toEqual({ left: 200, top: 312, width: 300 });
  expect(panelPosition({ ...r, y: 790 }, screen, 200).top).toBe(588);
});
it('labels whole tiles, one-image regions and regions crossing multiple tiles or empty space', () => {
  const mark = { kind: 'area' as const, world_rect_json: r };
  expect(selectionLabel(1, 'element', tile)).toBe('#1 山稜 v2');
  expect(selectionLabel(2, 'area', owner(mark, [tile]))).toBe('#2 山稜 v2 的區域');
  for (const tiles of [[], [tile, { ...tile, x: 230 }], [{ ...tile, x: 210 }]])
    expect(selectionLabel(2, 'area', owner(mark, tiles))).toBe('#2 畫布的區域');
  expect(selectionLabel(1, 'element', { ...tile, data_json: { name: '一二三四五六七八九十🎨' } })).toBe(
    '#1 一二三四五六七八九十… v2',
  );
});
it('caps capture at native size or 2048 independent of zoom', () => {
  expect(captureSize(r, [tile])).toEqual({ width: 400, height: 800 });
  expect(captureSize({ ...r, w: 1000, h: 750 }, [tile])).toEqual({ width: 2048, height: 1536 });
  expect(captureSize({ ...r, w: 4, h: 8 }, [])).toEqual({ width: 4, height: 8 });
});
it('selects previous conversation, then latest session of the first agent, then the first agent alone', () => {
  const agents = [{ id: 'a' }, { id: 'b' }] as Agent[],
    sessions = [
      { id: '1', agent_id: 'a', updated_at: '01' },
      { id: '2', agent_id: 'a', updated_at: '03' },
      { id: '3', agent_id: 'b', updated_at: '04' },
    ] as Session[],
    threads = [{ session_id: '3' }] as ThreadSummary[];
  expect(defaultTarget(agents, sessions, threads).sessionId).toBe('3');
  expect(defaultTarget(agents, sessions, threads, '1').sessionId).toBe('1');
  expect(defaultTarget(agents, sessions, []).sessionId).toBe('2');
  expect(defaultTarget(agents, [], [])).toEqual({ agentId: 'a', sessionId: null });
  expect(defaultTarget([], [], [])).toEqual({ agentId: null, sessionId: null });
});
it.each(['MacIntel', 'Linux', 'Win32'])('uses platform modifiers for additive selection on %s', (platform) => {
  const keys = canvasShortcuts(platform),
    mac = platform === 'MacIntel';
  expect(keys.additive({ ctrlKey: !mac, metaKey: mac })).toBe(true);
  expect(keys.additive({ ctrlKey: mac, metaKey: !mac })).toBe(false);
  expect(keys.contextClick({ button: 0, ctrlKey: true })).toBe(mac);
  expect(keys.contextClick({ button: 2, ctrlKey: false })).toBe(true);
});
