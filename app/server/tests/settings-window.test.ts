import { expect } from 'vitest';
import { test } from './fixture.js';
import { scene } from './agent-fixture.js';
import { png } from './discussion-fixture.js';
import { claimMessages } from '../src/db/feedback.js';
import { connect, json } from './mcp-fixture.js';

test.for(['left', 'right', 'below'] as const)(
  'current comment, copied point and explicit positions (%s)',
  async (placement, { f }) => {
    const work = await scene(f),
      point = { x: 40, y: -12 };
    const { message } = await f.success(
      'createMessage',
      { id: work.id },
      { ...work.body, anchor_x: point.x, anchor_y: point.y },
    );
    claimMessages(work.h, work.actor, [message.id]);
    const { call } = await connect(f, work.id, work.agent.id, work.session.id);
    await f.success('patchSettings', {}, { placement });
    const expected = { x: point.x - (placement === 'left' ? 120 : placement === 'right' ? 0 : 60), y: point.y };
    const media = { base64: (await png(60, 30, '#ffffff')).toString('base64'), mime: 'image/png' };
    for (const coordinates of [{}, point, { x: 40.5, y: -12.49 }, { x: 40.51, y: -12 }]) {
      const result = 'x' in coordinates && coordinates.x === 40.51 ? coordinates : expected;
      expect(json(await call('place_item', { media, w: 120, ...coordinates })).item).toMatchObject(result);
      expect(json(await call('add_note', { text: 'note', w: 120, ...coordinates })).note).toMatchObject(result);
    }
  },
);
test('display settings merge per field across works, enforce bounds and 10% steps', async ({ f }) => {
  await f.success('patchSettings', {}, { ui_scale: 80, placement: 'below' });
  await f.success('patchSettings', {}, { bubble_scale: 200 });
  await f.success('createWork', {}, {});
  expect(await f.success('getSettings')).toMatchObject({ ui_scale: 80, bubble_scale: 200, placement: 'below' });
  for (const body of [
    { ui_scale: 70 },
    { ui_scale: 160 },
    { bubble_scale: 60 },
    { bubble_scale: 210 },
    { bubble_scale: 75 },
    { placement: 'top' },
  ])
    expect((await f.call('patchSettings', {}, body)).statusCode).toBe(400);
});
