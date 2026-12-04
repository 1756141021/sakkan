import { expect, it, vi } from 'vitest';
import { DEFAULT_DISPLAY_SETTINGS } from '@sakkan/shared';
import { loadSettings, saveDisplay, useDisplay } from '../src/api/agentView';
import { defaultCursorPalette, hashedExternalPalette } from '../src/canvas/agentCursorColors';
import {
  applyAgentCursor,
  clearAgentCursors,
  partialStrokeData,
  strokeTipAt,
  useAgentCursors,
} from '../src/canvas/agentCursorStore';

it('display controls load and toggle agent_cursor setting', async () => {
  const get = {
    new_mark: 'click',
    user_name: 'User',
    avatars: {},
    ui_scale: 300,
    bubble_scale: 55,
    agent_cursor: true,
  };
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(get));
  vi.stubGlobal('fetch', fetch);
  try {
    await loadSettings();
    expect(useDisplay.getState()).toEqual({ ui_scale: 300, bubble_scale: 55, agent_cursor: true });
    fetch.mockResolvedValueOnce(Response.json({ ...get, agent_cursor: false }));
    await saveDisplay({ agent_cursor: false });
    const [path, request] = fetch.mock.calls.at(-1)!;
    expect([path, request.method, JSON.parse(request.body)]).toEqual([
      '/api/settings',
      'PATCH',
      { agent_cursor: false },
    ]);
    expect(useDisplay.getState().agent_cursor).toBe(false);
  } finally {
    useDisplay.setState(DEFAULT_DISPLAY_SETTINGS);
    vi.unstubAllGlobals();
  }
});

it('assigns distinct default Bibata cursor palettes per built-in and external agent', () => {
  expect(defaultCursorPalette({ id: '1', kind: 'claude-code', name: 'Claude Code' }).stops[0]).toBe('#ffb37e');
  expect(defaultCursorPalette({ id: '2', kind: 'codex', name: 'Codex' }).stops[0]).toBe('#ffffff');
  expect(defaultCursorPalette({ id: '3', kind: 'agy', name: 'agy' }).stops[1]).toBe('#3b82f6');
  expect(defaultCursorPalette({ id: '4', kind: 'pi', name: 'pi' }).accent).toBe('#8abeb7');
  const extA = defaultCursorPalette({ id: '5', kind: 'external', name: 'Cursor' });
  const extB = defaultCursorPalette({ id: '6', kind: 'external', name: 'Windsurf' });
  expect(extA).toEqual(hashedExternalPalette('Cursor'));
  expect(extA.stops).not.toEqual(extB.stops);
});

it('tracks live agent cursor updates and progressive mark stroke reveal', () => {
  try {
    clearAgentCursors('w1');
    applyAgentCursor(
      'w1',
      {
        agent_id: 'a1',
        phase: 'act',
        x: 120,
        y: 80,
        label: '畫標記',
        drawing: { item_id: 'i1', stroke_ids: ['s1'], note_id: 'n1' },
      },
      null,
    );
    const state = useAgentCursors.getState();
    expect(state.cursors['a1:']).toMatchObject({ agent_id: 'a1', to: { x: 120, y: 80 }, label: '畫標記' });
    expect(state.revealing.s1).toBeGreaterThan(0);

    const arrow = partialStrokeData({ tool: 'arrow', color: '#3b82f6', width: 2, points: [0, 0, 1, 0.5] }, 0.5);
    expect(arrow.points).toEqual([0, 0, 0.5, 0.25]);
    expect(strokeTipAt({ tool: 'arrow', color: '#3b82f6', width: 2, points: [0, 0, 1, 0.5] }, 0.5)).toEqual({
      u: 0.5,
      v: 0.25,
    });
  } finally {
    clearAgentCursors(null);
  }
});
