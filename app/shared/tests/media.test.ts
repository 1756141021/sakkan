import { describe, expect, it } from 'vitest';
import { mediaKind, pageUrl, sandboxOrigin, versionSchema, rest } from '../index.js';
import { selectionSchema } from '../schemas/discussion.js';

const id = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const sha = 'a'.repeat(64);
const version = (extra: Record<string, unknown> = {}) => ({
  id,
  item_id: id,
  num: 1,
  parent_version_id: null,
  blob_sha: sha,
  mime: 'image/png',
  width: 10,
  height: 10,
  source_tool: null,
  gen_meta_json: null,
  created_by: 'user',
  created_at: '2026-01-01T00:00:00.000Z',
  ...extra,
});

describe('canvas media contracts', () => {
  it('validates media JSON and emits a poster-aware version', () => {
    expect(versionSchema.parse(version({ poster_sha: null, media_json: { duration_sec: 1.5 } })).media_json).toEqual({
      duration_sec: 1.5,
    });
    expect(versionSchema.safeParse(version({ poster_sha: null, media_json: { frames: 1 } })).success).toBe(false);
    expect(
      versionSchema.safeParse(version({ poster_sha: null, media_json: { csp_domains: ['http://bad'] } })).success,
    ).toBe(false);
  });
  it('keeps unknown video duration as null in the version payload', () => {
    expect(versionSchema.parse(version({ mime: 'video/webm', media_json: { duration_sec: null } })).media_json).toEqual(
      {
        duration_sec: null,
      },
    );
  });
  it('stores selection media context', () => {
    expect(selectionSchema.shape.context_json.parse({ time_sec: 2 })).toEqual({ time_sec: 2 });
  });
  it('derives media kind and sandbox urls from shared helpers', () => {
    expect(mediaKind({ kind: 'image' }, { mime: 'image/svg+xml' })).toBe('svg');
    expect(mediaKind({ kind: 'image' }, { mime: 'image/gif', media_json: { frames: 3 } })).toBe('animated');
    expect(mediaKind({ kind: 'video' }, { mime: 'video/mp4' })).toBe('video');
    expect(mediaKind({ kind: 'html' }, { mime: 'text/html' })).toBe('html');
    expect(sandboxOrigin('127.0.0.1')).toBe('http://localhost:8801');
    expect(sandboxOrigin('127.0.0.1', 18821)).toBe('http://localhost:18821');
    expect(sandboxOrigin('localhost', 18821)).toBe('http://127.0.0.1:18821');
    expect(pageUrl('http://localhost:8801', id, id)).toBe(`http://localhost:8801/p/${id}/${id}/index.html`);
  });
  it('publishes upload source context and poster endpoint', () => {
    expect(
      rest.upload.request.safeParse({
        params: { id },
        body: {
          kind: 'file',
          bytes: new Uint8Array([1]),
          mime: 'video/mp4',
          name: 'clip.mp4',
          source_version_id: id,
          at_sec: 1,
        },
      }).success,
    ).toBe(true);
    expect(rest.putPoster.path).toBe('/api/works/:id/items/:item_id/versions/:version_id/poster');
  });
});
