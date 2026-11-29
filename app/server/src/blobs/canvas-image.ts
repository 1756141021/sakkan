import { isPsd, psdManifestSchema, psdViewStateSchema, versionSchema, visibleLayers, type Item } from '@sakkan/shared';
import { listLayers } from '../db/layer-records.js';
import { decode } from '../db/records.js';
import type { WorkHandle } from '../works/catalog.js';
import { fail } from '../works/paths.js';
import { renderLayers } from './layer-image.js';
import { composePng, psdDir } from './psd-composite.js';
import { filePath, fileRecord } from './store.js';

export function canvasImageSource(h: WorkHandle, item: Item) {
  if (item.kind !== 'image' || !item.current_version_id) fail(400, '請選取有圖片的圖層');
  const row = h.db.prepare('SELECT * FROM versions WHERE id=? AND item_id=?').get(item.current_version_id, item.id);
  const version = versionSchema.parse(decode(row ?? fail(404, '找不到圖片版本')));
  const doc = isPsd(version.media_json)
    ? (h.db
        .prepare('SELECT manifest_json,state_json,updated_at FROM psd_documents WHERE version_id=?')
        .get(version.id) ?? fail(404, '找不到 PSD 圖層'))
    : undefined;
  const overlays = doc ? [] : visibleLayers(listLayers(h, version.id));
  return { version, doc, overlays };
}
type Source = ReturnType<typeof canvasImageSource>;
export function sameImageContent(a: Source, b: Source) {
  return (
    a.version.id === b.version.id &&
    a.doc?.updated_at === b.doc?.updated_at &&
    JSON.stringify(a.overlays) === JSON.stringify(b.overlays)
  );
}
// Call inside psdJob so large native composites never render concurrently.
export async function canvasImagePixels(h: WorkHandle, { version, doc, overlays }: Source) {
  if (doc) {
    const m = psdManifestSchema.parse(JSON.parse(String(doc.manifest_json))),
      s = psdViewStateSchema.parse(JSON.parse(String(doc.state_json)));
    if (m.hasCompositePreview && s.useOriginalComposite && version.poster_sha)
      return filePath(h, fileRecord(h, version.poster_sha));
    return composePng(psdDir(h.dir, version.id), m, s);
  }
  const path = filePath(h, fileRecord(h, version.blob_sha));
  return overlays.length ? renderLayers(h, path, overlays) : path;
}
