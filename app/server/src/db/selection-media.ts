import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { markdownMime, markdownSource, mediaKind, type Selection } from '@sakkan/shared';
import type { WorkHandle } from '../works/catalog.js';
import { storedPath } from '../blobs/store.js';
type Rect = NonNullable<Selection['norm_rect_json']>;
function project(n: Rect, [x, y, w, h]: number[]) {
  return { x: x + n.x * w, y: y + n.y * h, w: n.w * w, h: n.h * h };
}
function viewBox(path: string, width: number, height: number) {
  const root = /<svg\b[^>]*>/i.exec(readFileSync(path, 'utf8').replace(/<!--[\s\S]*?-->/g, ''))?.[0];
  const values =
    root &&
    /\sviewBox\s*=\s*(["'])(.*?)\1/s
      .exec(root)?.[2]
      .trim()
      .split(/[\s,]+/)
      .map(Number);
  return values && values.length === 4 && values.every(Number.isFinite) && values[2] > 0 && values[3] > 0
    ? values
    : [0, 0, width, height];
}
export function selectionMedia(h: WorkHandle, s: Selection) {
  if (!s.version_id) return;
  const row = h.db
    .prepare(
      'SELECT v.mime,v.width,v.height,v.media_json,f.rel_path FROM versions v JOIN files f ON f.sha=v.blob_sha WHERE v.id=? AND v.item_id=?',
    )
    .get(s.version_id, s.item_id);
  if (!row) return;
  const mime = String(row.mime),
    kind = mediaKind(
      { kind: 'image' },
      { mime, media_json: row.media_json ? JSON.parse(String(row.media_json)) : null },
    );
  const path = storedPath(h, String(row.rel_path)),
    media = { kind, mime, path },
    n = s.norm_rect_json,
    w = Number(row.width),
    height = Number(row.height);
  switch (kind) {
    case 'video':
      return { ...media, time_sec: s.context_json?.time_sec };
    case 'animated':
      return { ...media, frame: s.context_json?.frame };
    case 'markdown':
    case 'html':
      return {
        ...(kind === 'markdown'
          ? { kind, mime: markdownMime, path: join(path, markdownSource) }
          : { ...media, index_path: join(path, 'index.html') }),
        page_rect: n ? project(n, [0, 0, w, height]) : undefined,
      };
    case 'svg':
      return { ...media, viewbox_rect: n ? project(n, viewBox(path, w, height)) : undefined };
    default:
      return media;
  }
}
