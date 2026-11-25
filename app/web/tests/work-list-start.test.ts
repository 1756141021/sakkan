import { afterEach, expect, it, vi } from 'vitest';
import { work } from '../src/api/fixtures';
import { lists, useSpace } from '../src/api/workspace';

afterEach(() => vi.unstubAllGlobals());

it('returns its own rows even when a newer list refresh finishes first', async () => {
  const older = [work('舊作品')];
  let releaseFirst: () => void = () => {};
  const firstReady = new Promise<void>((resolve) => (releaseFirst = resolve));
  let call = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const archived = String(url).includes('archived=1');
      const n = archived ? 0 : ++call;
      if (n === 1) await firstReady;
      return Response.json(archived ? [] : n === 1 ? older : []);
    }),
  );
  const first = lists();
  const second = lists();
  await second;
  releaseFirst();
  expect((await first).map((w) => w.title)).toEqual(['舊作品']);
  expect(useSpace.getState().active).toEqual([]);
});
