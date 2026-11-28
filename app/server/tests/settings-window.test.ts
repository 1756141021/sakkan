import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import { test } from './fixture.js';

const defaults = { side: 'left', gap: 24, offset: { x: 24, y: 0 } };
test('missing settings return defaults, including the full placement object', async ({ f }) => {
  const expected = {
    new_mark: 'click',
    user_name: 'User',
    avatars: {},
    ui_scale: 100,
    bubble_scale: 100,
    placement: defaults,
  };
  expect((await f.call('getSettings')).json()).toEqual(expected);
  writeFileSync(join(f.env.platform, 'settings.json'), '{}');
  expect((await f.call('getSettings')).json()).toEqual(expected);
});

test.for([
  ['left', 'left'],
  ['right', 'right'],
  ['below', 'bottom'],
] as const)('reads old %s placement and persists the new format on the next write', async ([old, side], { f }) => {
  const file = join(f.env.platform, 'settings.json');
  writeFileSync(file, JSON.stringify({ new_mark: 'seen', placement: old }));
  const placement = { ...defaults, side };
  expect((await f.success('getSettings')).placement).toEqual(placement);
  await f.success('patchSettings', {}, { ui_scale: 300 });
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ placement, ui_scale: 300, new_mark: 'seen' });
});

test('display settings merge per field and persist across works', async ({ f }) => {
  await f.success('patchSettings', {}, { ui_scale: 300, placement: { gap: 17, offset: { x: -53, y: 29 } } });
  await f.success('patchSettings', {}, { bubble_scale: 55, placement: { side: 'custom' } });
  const partial = await f.success('patchSettings', {}, { placement: { offset: { y: 0 } } });
  expect(partial.placement).toEqual({ side: 'custom', gap: 17, offset: { x: -53, y: 0 } });
  await f.success('createWork', {}, {});
  expect(await f.success('getSettings')).toEqual({
    new_mark: 'click',
    user_name: 'User',
    avatars: {},
    ui_scale: 300,
    bubble_scale: 55,
    placement: partial.placement,
  });
});

test('integer endpoints are inclusive; invalid display patches return a Chinese reason without changing settings', async ({
  f,
}) => {
  for (const [ui_scale, bubble_scale, gap, x, y] of [
    [50, 400, 0, -10000, 10000],
    [400, 50, 2000, 10000, -10000],
  ]) {
    const placement = { ...defaults, gap, offset: { x, y } };
    expect(await f.success('patchSettings', {}, { ui_scale, bubble_scale, placement })).toMatchObject({
      ui_scale,
      bubble_scale,
      placement,
    });
  }
  const before = await f.success('getSettings');
  for (const [body, reason] of [
    [{ ui_scale: 49 }, '50～400'],
    [{ ui_scale: 401 }, '50～400'],
    [{ ui_scale: 55.5 }, '整數'],
    [{ bubble_scale: 49 }, '50～400'],
    [{ bubble_scale: 401 }, '50～400'],
    [{ bubble_scale: 99.5 }, '整數'],
    [{ placement: { gap: -1 } }, '0～2000'],
    [{ placement: { gap: 2001 } }, '0～2000'],
    [{ placement: { gap: 3.5 } }, '整數'],
    [{ placement: { offset: { x: -10001 } } }, '-10000～10000'],
    [{ placement: { offset: { y: 10001 } } }, '-10000～10000'],
    [{ placement: { offset: { x: 0.5 } } }, '整數'],
    [{ placement: { side: 'below' } }, '方位'],
    [{ placement: 'left' }, '無效'],
    [{ placement: {} }, '無效'],
    [{ placement: { offset: {} } }, '無效'],
  ] as const) {
    const response = await f.call('patchSettings', {}, body);
    expect(response.statusCode).toBe(400);
    expect(response.json().reason).toContain(reason);
  }
  expect(await f.success('getSettings')).toEqual(before);
});
