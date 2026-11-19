import { ulid } from 'ulid';
import { selectionSchema, type Item, type RequestOf, type Selection } from '@parallel/shared';
import type { WorkHandle } from '../works/catalog.js';
import { dateParts, fail } from '../works/paths.js';
import { storedPath, inspectImage, putFile } from '../blobs/store.js';
import { decode, getItem, insert } from './records.js';
import { intersection } from './selection-geometry.js';

type Input = RequestOf<'createMessage'>['body']['selections'][number];
function canvasImages(h: WorkHandle) {
  return h.db
    .prepare(
      `WITH RECURSIVE visible(id) AS (
    SELECT id FROM items WHERE parent_id IS NULL AND hidden=0 AND archived_at IS NULL
    UNION ALL SELECT i.id FROM items i JOIN visible p ON i.parent_id=p.id WHERE i.hidden=0 AND i.archived_at IS NULL
  ) SELECT i.id,i.x,i.y,i.w,i.h,i.rotation,i.current_version_id,f.rel_path,v.gen_meta_json,p.id visible
    FROM items i LEFT JOIN visible p ON p.id=i.id LEFT JOIN versions v ON v.id=i.current_version_id
    LEFT JOIN files f ON f.sha=v.blob_sha WHERE i.kind='image' AND i.archived_at IS NULL ORDER BY i.z,i.id`,
    )
    .all()
    .map((r) => ({
      id: String(r.id),
      visible: Boolean(r.visible),
      x: Number(r.x),
      y: Number(r.y),
      w: Number(r.w),
      h: Number(r.h),
      rotation: Number(r.rotation),
      version: r.current_version_id as string | null,
      path: r.rel_path as string | null,
      url: decode(r).gen_meta_json?.source_url as unknown,
    }));
}
type Image = ReturnType<typeof canvasImages>[number];
function describe(h: WorkHandle, input: Input, images: Image[]) {
  const rect = input.world_rect_json;
  let item: Item | undefined;
  if (input.kind === 'element') {
    item = getItem(h.db, h.id, input.item_id);
    if (item.archived_at) fail(404, '選取的物件已封存');
  }
  const hits = images.flatMap((image) => {
    const hit = image.visible ? intersection(image, rect) : null;
    return hit || image.id === item?.id || (item?.kind === 'stroke' && image.id === item.parent_id)
      ? [{ image, norm: hit?.norm ?? null }]
      : [];
  });
  const refs = new Set<string>();
  for (const { image } of hits) {
    if (image.path) refs.add(image.path);
    if (typeof image.url === 'string' && /^https?:\/\//i.test(image.url)) refs.add(image.url);
  }
  const single = hits.length === 1 && hits[0].norm ? hits[0] : undefined;
  return {
    kind: input.kind,
    item_id: item ? item.id : (single?.image.id ?? null),
    version_id: item ? (item.kind === 'image' ? item.current_version_id : null) : (single?.image.version ?? null),
    world_rect_json: rect,
    norm_rect_json: item ? (item.kind === 'image' ? { x: 0, y: 0, w: 1, h: 1 } : null) : (single?.norm ?? null),
    image_refs_json: [...refs],
  };
}
export async function prepareScreenshots(inputs: Input[]) {
  const shots = [];
  for (const input of inputs) {
    const bytes = Buffer.from(input.screenshot.slice(input.screenshot.indexOf(',') + 1), 'base64');
    shots.push({ input, bytes, meta: await inspectImage(bytes, true) });
  }
  return shots;
}
export function saveSelections(
  h: WorkHandle,
  messageId: string,
  shots: Awaited<ReturnType<typeof prepareScreenshots>>,
  createdPaths: string[],
) {
  if (!shots.length) return [];
  const images = canvasImages(h);
  const name = `留言_${dateParts(new Date()).clock}`;
  return shots.map(({ input, bytes, meta }): Selection => {
    const fields = describe(h, input, images);
    const file = putFile(h, bytes, meta, name, 'selection', createdPaths);
    const selection = selectionSchema.parse({
      ...fields,
      id: ulid(),
      message_id: messageId,
      screenshot_blob: file.sha,
    });
    insert(h.db, 'selections', selection);
    return absoluteRefs(h, selection);
  });
}
export function absoluteRefs(h: WorkHandle, selection: Selection): Selection {
  return {
    ...selection,
    image_refs_json: selection.image_refs_json.map((ref) => (/^https?:\/\//i.test(ref) ? ref : storedPath(h, ref))),
  };
}
