import { expect, vi } from 'vitest';
import sharp from 'sharp';
import { readPsd } from 'ag-psd';
import { rest, psdMime } from '@sakkan/shared';
import { test, type TestEnv } from './fixture.js';
vi.setConfig({ testTimeout: 30_000 });
async function tile(
  f: TestEnv,
  id: string,
  name: string,
  color: string,
  width: number,
  height: number,
  x: number,
  y: number,
) {
  const png = await sharp({ create: { width, height, channels: 4, background: color } })
    .png()
    .toBuffer();
  return rest.upload.response.parse(
    (await f.upload(id, png, name + '.png', 'file', { x: String(x), y: String(y) })).json(),
  ).item;
}
async function setup(f: TestEnv) {
  const { id } = await f.success('createWork', {}, {}),
    base = await tile(f, id, 'base', '#ff8040', 12, 10, 100, 80);
  const over = await tile(f, id, 'over', '#0080ff', 4, 6, 98, 87);
  return { id, base, over, item_ids: [over.id, base.id] };
}
async function pixels(bytes: Buffer) {
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    info,
    at: (x: number, y: number) => Array.from(data.subarray((x + y * info.width) * 4, (x + y * info.width) * 4 + 4)),
  };
}
test('clips an overhanging layer without stretching it; union keeps the off-canvas pixels and transparency', async ({
  f,
}) => {
  const { id, item_ids, over } = await setup(f);
  await f.success(
    'patchItem',
    { id, item_id: over.id },
    { rev: over.rev, data_json: { ...over.data_json, blend_mode: 'multiply', opacity: 1 } },
  );
  const a = await f.call('exportCanvasStack', { id }, { item_ids });
  expect(a.statusCode).toBe(200);
  expect(a.headers['content-type']).toContain('image/png');
  const base = await pixels(a.rawPayload);
  expect(base.info).toMatchObject({ width: 12, height: 10 });
  expect(base.at(0, 7)).toEqual([0, 64, 64, 255]);
  expect(base.at(2, 7)).toEqual([255, 128, 64, 255]);
  const union = await pixels((await f.call('exportCanvasStack', { id }, { item_ids, bounds: 'union' })).rawPayload);
  expect(union.info).toMatchObject({ width: 14, height: 13 });
  expect(union.at(0, 0)[3]).toBe(0);
  expect(union.at(0, 12)).toEqual([0, 128, 255, 255]);
  const copy = await f.success('stackCanvasImages', { id }, { item_ids, bounds: 'union', mode: 'flatten' });
  expect(copy.item).toMatchObject({ x: 136, y: 80, w: 14, h: 13 });
  expect(copy.archived_ids).toEqual([]);
});
test('packs a genuine layered PSD, including a hidden rotated layer with a negative bbox, native assets and poster', async ({
  f,
}) => {
  const { id, item_ids, over } = await setup(f);
  await f.success(
    'patchItem',
    { id, item_id: over.id },
    {
      rev: over.rev,
      rotation: 90,
      hidden: true,
      x: 103,
      y: 79,
      data_json: { name: 'rotated', blend_mode: 'hard-light', opacity: 0.6 },
    },
  );
  const d = await f.success('stackCanvasImages', { id }, { item_ids, mode: 'psd' });
  expect(d.version).toMatchObject({
    mime: psdMime,
    poster_sha: expect.any(String),
    width: 12,
    height: 10,
    media_json: { format: 'psd', layer_count: 2 },
  });
  const params = { id, item_id: d.item.id },
    { manifest } = await f.success('getPsdManifest', params);
  expect(manifest.layers[1]).toMatchObject({
    name: 'rotated',
    visible: false,
    blendMode: 'hard light',
    opacity: 0.6,
    bbox: { left: -3, top: -1, right: 3, bottom: 3 },
  });
  const native = (await f.call('downloadItem', params)).rawPayload;
  expect(native.toString('ascii', 0, 4)).toBe('8BPS');
  const original = readPsd(native, { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
  expect(original.children?.[1]).toMatchObject({ left: -3, top: -1, right: 3, bottom: 3, hidden: true });
  for (const asset of Object.values(manifest.layers[1].assets!))
    expect((await f.call('psdAsset', { id, version_id: d.version.id, asset })).statusCode).toBe(200);
  const fromPsd = await f.call('exportCanvasStack', { id }, { item_ids: [d.item.id, over.id] });
  expect(fromPsd.statusCode).toBe(200);
});
test('replaces at the base z in one undoable step, retaining unrelated images and rejecting locked/invalid sources', async ({
  f,
}) => {
  const { id, item_ids, over, base } = await setup(f),
    hidden = await tile(f, id, 'hidden', '#222', 2, 2, 100, 80);
  await f.success('patchItem', { id, item_id: hidden.id }, { rev: hidden.rev, hidden: true });
  const before = await f.success('getWork', { id });
  const r = await f.success('stackCanvasImages', { id }, { item_ids, mode: 'flatten', replace: true });
  expect(r.item).toMatchObject({ x: 100, y: 80, w: 12, h: 10, z: base.z });
  expect(r.archived_ids).toEqual([base.id, over.id]);
  expect((await f.success('getWork', { id })).items.map((t) => t.id).sort()).toEqual([hidden.id, r.item.id].sort());
  await f.success('undo', { id });
  const restored = (await f.success('getWork', { id })).items;
  expect(restored.map((t) => [t.id, t.x, t.y, t.z, t.hidden]).sort()).toEqual(
    before.items.map((t) => [t.id, t.x, t.y, t.z, t.hidden]).sort(),
  );
  await f.success(
    'patchItem',
    { id, item_id: over.id },
    { rev: restored.find((t) => t.id === over.id)!.rev, locked: true },
  );
  expect((await f.call('stackCanvasImages', { id }, { item_ids, replace: true, mode: 'flatten' })).statusCode).toBe(
    423,
  );
  expect((await f.success('getWork', { id })).items).toHaveLength(3);
  expect((await f.call('exportCanvasStack', { id }, { item_ids: [over.id, over.id] })).statusCode).toBe(400);
  const note = await f.success('createItem', { id }, { kind: 'note' });
  expect((await f.call('stackCanvasImages', { id }, { item_ids: [over.id, note.id], mode: 'psd' })).statusCode).toBe(
    400,
  );
});
