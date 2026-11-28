import { expect } from 'vitest';
import { claimMessages } from '../src/db/feedback.js';
import { scene } from './agent-fixture.js';
import { png } from './discussion-fixture.js';
import { test, type TestEnv } from './fixture.js';
import { connect, json } from './mcp-fixture.js';
import { mp4 } from './video-fixture.js';

const point = { x: 40, y: -12 };
async function currentComment(f: TestEnv) {
  const work = await scene(f);
  const { message } = await f.success(
    'createMessage',
    { id: work.id },
    {
      ...work.body,
      anchor_x: point.x,
      anchor_y: point.y,
    },
  );
  claimMessages(work.h, work.actor, [message.id]);
  return connect(f, work.id, work.agent.id, work.session.id);
}
const image = async () => ({ base64: (await png(60, 30, '#ffffff')).toString('base64'), mime: 'image/png' });

// Same point and image (120×60 after resizing), 17px gap, custom offset (-31,+9).
test.for([
  ['top-left', -97, -89],
  ['top', -20, -89],
  ['top-right', 57, -89],
  ['left', -97, -12],
  ['right', 57, -12],
  ['bottom-left', -97, 5],
  ['bottom', -20, 5],
  ['bottom-right', 57, 5],
  ['custom', 9, -3],
] as const)('place_item at %s uses the displayed image size', async ([side, x, y], { f }) => {
  const { call } = await currentComment(f);
  await f.success('patchSettings', {}, { placement: { side, gap: 17, offset: { x: -31, y: 9 } } });
  const media = await image();
  for (const coords of [{}, point]) {
    expect(json(await call('place_item', { media, w: 120, ...coords })).item).toMatchObject({ x, y, w: 120, h: 60 });
  }
});

test('both tools treat a copied comment within half a pixel as omitted and preserve other positions', async ({ f }) => {
  const { call } = await currentComment(f);
  await f.success('patchSettings', {}, { placement: { side: 'bottom', gap: 0 } });
  const media = await image();
  for (const [coords, expected] of [
    [
      { x: 40.5, y: -12.49 },
      { x: -20, y: -12 },
    ],
    [
      { x: 40.51, y: -12 },
      { x: 40.51, y: -12 },
    ],
    [
      { x: 40, y: -11.49 },
      { x: 40, y: -11.49 },
    ],
  ]) {
    expect(json(await call('place_item', { media, w: 120, ...coords })).item).toMatchObject(expected);
    expect(json(await call('add_note', { text: 'note', w: 120, ...coords })).note).toMatchObject(expected);
  }
});

test('north placement uses resized video height and rounded HTML design dimensions', async ({ f }) => {
  const { call } = await currentComment(f);
  await f.success('patchSettings', {}, { placement: { side: 'top', gap: 17 } });
  const video = { base64: mp4().toString('base64'), mime: 'video/mp4' };
  expect(json(await call('place_item', { media: video, w: 160 })).item).toMatchObject({
    x: -40,
    y: -119,
    w: 160,
    h: 90,
  });
  expect(json(await call('place_item', { media: { html: '<p>preview</p>' }, w: 200.5, h: 312.2 })).item).toMatchObject({
    x: -60.5,
    y: -341,
    w: 201,
    h: 312,
  });
});

test('top placement estimates note height from line breaks, width and font size, capped at eight lines', async ({
  f,
}) => {
  const { call } = await currentComment(f);
  await f.success('patchSettings', {}, { placement: { side: 'top' } });
  const note = async (text: string, w?: number, font_size?: number) =>
    json(await call('add_note', { text, w, font_size })).note;
  // Vertical padding is 12px total; at 12px font, each line is 16px high.
  expect(await note('Hello')).toMatchObject({ x: -70, y: -64 });
  expect(await note('A\r\nB')).toMatchObject({ x: -70, y: -80 });
  expect(await note('甲乙丙丁', 80)).toMatchObject({ x: 0, y: -80 });
  expect(await note('甲乙丙丁', 220)).toMatchObject({ x: -70, y: -64 });
  expect(await note('甲乙丙丁', 80, 24)).toMatchObject({ x: 0, y: -176 });
  expect(await note('長'.repeat(200), 80, 24)).toMatchObject({ x: 0, y: -304 });
});
