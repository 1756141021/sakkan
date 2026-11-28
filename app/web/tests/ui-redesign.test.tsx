import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Agent, Session } from '@sakkan/shared';
import { api } from '../src/api/client';
import { work } from '../src/api/fixtures';
import type { Scene } from '../src/canvas/geometry';
import { layerPosition } from '../src/canvas/layerPosition';
import { editorPosition, popupPosition, type Rect } from '../src/comments/model';
import { saveModelChoice } from '../src/comments/modelChoice';
import { ModelOptions, ModelPicker } from '../src/comments/ModelPicker';
import { permissionPosition } from '../src/comments/PermissionPrompt';
import { resetComments, useComments } from '../src/comments/state';
import { clampNumberField, stepPreset } from '../src/ui/NumberField';
import { SCALE_PRESETS } from '../src/ui/DisplaySettings';

vi.mock('../src/api/client', () => ({ api: vi.fn() }));

const overlaps = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)) >
  0;

beforeEach(() => {
  vi.resetAllMocks();
  resetComments();
});

it('NumberField parses, clamps to bounds, reverts invalid text, and steps across presets', () => {
  expect(clampNumberField('237', 100, 50, 400)).toBe(237);
  expect(clampNumberField('999', 100, 50, 400)).toBe(400);
  expect(clampNumberField('10', 100, 50, 400)).toBe(50);
  expect(clampNumberField('abc', 150, 50, 400)).toBe(150);
  expect(clampNumberField('', 150, 50, 400)).toBe(150);
  expect(clampNumberField('-42', 0, -10000, 10000)).toBe(-42);

  expect(stepPreset(100, 1, 50, 400, SCALE_PRESETS)).toBe(110);
  expect(stepPreset(100, -1, 50, 400, SCALE_PRESETS)).toBe(90);
  expect(stepPreset(105, 1, 50, 400, SCALE_PRESETS)).toBe(110);
  expect(stepPreset(105, -1, 50, 400, SCALE_PRESETS)).toBe(100);
  expect(stepPreset(50, -1, 50, 400, SCALE_PRESETS)).toBe(50);
  expect(stepPreset(400, 1, 50, 400, SCALE_PRESETS)).toBe(400);
});

it('editorPosition avoids overlapping the selected note across top, middle, bottom, and right positions', () => {
  const viewport = { width: 1280, height: 720 };
  const width = 300,
    height = 210;
  const cases: Rect[] = [
    { x: 200, y: 20, w: 220, h: 90 }, // near top -> below
    { x: 500, y: 260, w: 220, h: 120 }, // middle -> below
    { x: 400, y: 580, w: 220, h: 110 }, // near bottom -> above
    { x: 1030, y: 560, w: 220, h: 120 }, // bottom-right -> above, clamped left
    { x: 300, y: 20, w: 220, h: 660 }, // tall item -> right
    { x: 1020, y: 20, w: 220, h: 660 }, // tall item on right -> left
  ];
  for (const item of cases) {
    const pos = editorPosition(item, viewport, width, height);
    expect(pos.left).toBeGreaterThanOrEqual(8);
    expect(pos.top).toBeGreaterThanOrEqual(8);
    expect(pos.left + pos.width).toBeLessThanOrEqual(viewport.width - 8);
    expect(pos.top + height).toBeLessThanOrEqual(viewport.height - 8);
    expect(overlaps(item, { x: pos.left, y: pos.top, w: pos.width, h: height })).toBe(false);
  }
});

it('popupPosition, permissionPosition, and layerPosition keep an 8px margin across 50%-400% zoom layouts', () => {
  for (const zoom of [0.5, 1, 1.5, 3, 4]) {
    const vp = { width: 1280 / zoom, height: 720 / zoom };
    const pop = popupPosition({ x: vp.width - 2, y: vp.height - 2 }, vp, Math.min(220, vp.width - 16), 180);
    expect(pop.left).toBeGreaterThanOrEqual(8);
    expect(pop.top).toBeGreaterThanOrEqual(8);
    expect(pop.left + pop.width).toBeLessThanOrEqual(vp.width - 8 + 0.01);

    const perm = permissionPosition({ x: vp.width - 20, y: vp.height - 20, w: 38, h: 38 }, vp, 160, false);
    expect(perm.x).toBeGreaterThanOrEqual(8);
    expect(perm.y).toBeGreaterThanOrEqual(8);
    expect(perm.x + perm.width).toBeLessThanOrEqual(vp.width - 8 + 0.01);
  }
  const layer = layerPosition({ x: 1270, y: 710 }, { width: 1280, height: 720 }, { width: 260, height: 220 }, [], 8);
  expect(layer.x).toBeGreaterThanOrEqual(8);
  expect(layer.y).toBeGreaterThanOrEqual(8);
  expect(layer.x + 260).toBeLessThanOrEqual(1280 - 8);
  expect(layer.y + 220).toBeLessThanOrEqual(720 - 8);
});

it('saveModelChoice patches an existing session directly without an active composer draft', async () => {
  vi.mocked(api).mockResolvedValueOnce({} as never);
  expect(useComments.getState().draft).toBeNull();
  await saveModelChoice('work-1', { agentId: 'a1', sessionId: 's1' }, { model: 'm/pro', effort: 'high' });
  expect(api).toHaveBeenCalledWith('patchSessionModel', {
    params: { id: 'work-1', session_id: 's1' },
    body: { model: 'm/pro', effort: 'high' },
  });
});

it('ModelPicker supports independent menuId slots and disabled attached-terminal state', () => {
  const scene: Scene = {
    work: work('Flyout'),
    items: [],
    layers: [],
    threads: [],
    seq: 1,
    agents: [{ id: 'a1', kind: 'pi', name: 'pi' } as Agent],
    sessions: [{ id: 's1', agent_id: 'a1', model: 'm/pro', effort: 'high', updated_at: '01' } as Session],
  };
  useComments.setState({ modelMenu: 'thread:t1' });
  const composerHtml = renderToStaticMarkup(
    <ModelPicker scene={scene} target={{ agentId: 'a1', sessionId: 's1' }} menuId="composer" />,
  );
  expect(composerHtml).toContain('aria-expanded="false"');

  const disabledHtml = renderToStaticMarkup(
    <ModelPicker
      scene={scene}
      target={{ agentId: 'a1', sessionId: 's1' }}
      menuId="thread:t1"
      disabled
      disabledTitle="正在終端使用中，回到畫布後才能換"
    />,
  );
  expect(disabledHtml).toContain('disabled=""');
  expect(disabledHtml).toContain('正在終端使用中，回到畫布後才能換');

  const manyModels = Array.from({ length: 9 }, (_, i) => ({
    id: `m/${i}`,
    name: `Model ${i}`,
    efforts: i === 0 ? ['low', 'high'] : [],
  }));
  const searchHtml = renderToStaticMarkup(
    <ModelOptions
      data={{ catalog: { models: manyModels, current: { model: 'm/0', effort: 'low' } } }}
      choice={{ model: 'm/0', effort: 'low' }}
      onChoose={vi.fn()}
    />,
  );
  expect(searchHtml).toContain('搜尋模型');
  expect(searchHtml).toContain('思考強度');
});
