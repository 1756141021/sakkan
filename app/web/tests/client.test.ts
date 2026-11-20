import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, asset, events } from '../src/api/client';
const id = '01J123456789ABCDEFGHJKMNPQ';
class Stream extends EventTarget {
  static instances: Stream[] = [];
  closed = false;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    super();
    Stream.instances.push(this);
  }
  close() {
    this.closed = true;
  }
  frame(type: string, seq: number) {
    this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify({ type, seq, payload: {} }) }));
  }
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Stream.instances.length = 0;
});
describe('shared REST and SSE transport', () => {
  it('scopes thumbnails, originals and item mutations to the same work', () => {
    const sha = 'a'.repeat(64);
    expect(asset('getThumb', { id, sha, size: 320 })).toBe(`/api/works/${id}/thumbs/${sha}/320`);
    expect(asset('getBlob', { id, sha })).toBe(`/api/works/${id}/blobs/${sha}`);
  });
  it('omits undefined history and work-list filters but keeps defined query values', async () => {
    const fetch = vi.fn(async (_url: string) => Response.json([]));
    vi.stubGlobal('fetch', fetch);
    await api('listHistory', { params: { id }, query: { before: undefined, limit: 50 } });
    await api('listHistory', { params: { id }, query: { before: id, limit: 50 } });
    await api('listWorks', { query: { archived: undefined } });
    await api('listWorks', { query: { archived: '1' } });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      `/api/works/${id}/history?limit=50`,
      `/api/works/${id}/history?before=${id}&limit=50`,
      '/api/works',
      '/api/works?archived=1',
    ]);
  });
  it('validates network responses and reports a rejected revision without replacing data', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ bad: true }))
        .mockResolvedValueOnce(Response.json({ latest: {} }, { status: 409 })),
    );
    await expect(api('listWorks', {})).rejects.toThrow();
    await expect(api('patchItem', { params: { id, item_id: id }, body: { rev: 1, x: 4 } })).rejects.toThrow(
      '資料已變更',
    );
  });
  it('reconnects from the last accepted seq, delivers a reset and cancels retries on switch', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', Stream);
    const receive = vi.fn();
    const stop = events(id, 7, receive);
    const first = Stream.instances[0];
    expect(first.url).toContain('after=7');
    const status = (seq: number) =>
      new MessageEvent('agent.status', {
        data: JSON.stringify({ type: 'agent.status', seq, payload: { agent_id: id, state: 'idle' } }),
      });
    first.dispatchEvent(status(8));
    first.dispatchEvent(status(8));
    expect(receive).toHaveBeenCalledTimes(1);
    first.onerror!();
    expect(first.closed).toBe(true);
    vi.advanceTimersByTime(1000);
    const second = Stream.instances[1];
    expect(second.url).toContain('after=8');
    second.frame('snapshot.reset', 100);
    expect(receive.mock.lastCall?.[0]).toEqual({ type: 'snapshot.reset', seq: 100, payload: {} });
    second.onerror!();
    stop();
    vi.advanceTimersByTime(2000);
    expect(Stream.instances).toHaveLength(2);
  });
});
