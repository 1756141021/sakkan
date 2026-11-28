import { expect, it, vi } from 'vitest';
import { DEFAULT_DISPLAY_SETTINGS } from '@sakkan/shared';
import { loadSettings, saveDisplay, useDisplay } from '../src/api/agentView';

it('display controls send only the chosen side and use the gap and offset returned by the server', async () => {
  const get = {
    new_mark: 'click',
    ui_scale: 300,
    bubble_scale: 55,
    placement: { side: 'custom', gap: 31, offset: { x: 2, y: -8 } },
  };
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(get));
  vi.stubGlobal('fetch', fetch);
  try {
    await loadSettings();
    expect(useDisplay.getState()).toMatchObject({ ui_scale: 300, bubble_scale: 55, placement: get.placement });
    for (const side of ['left', 'right', 'bottom'] as const) {
      // A different tab changed the distance after this tab loaded.
      const placement = { ...get.placement, side, gap: 109 };
      fetch.mockResolvedValueOnce(Response.json({ ...get, placement }));
      await saveDisplay({ placement: { side } });
      const [path, request] = fetch.mock.calls.at(-1)!;
      expect([path, request.method, JSON.parse(request.body)]).toEqual([
        '/api/settings',
        'PATCH',
        { placement: { side } },
      ]);
      expect(useDisplay.getState().placement).toEqual(placement);
    }
  } finally {
    useDisplay.setState(DEFAULT_DISPLAY_SETTINGS);
    vi.unstubAllGlobals();
  }
});
