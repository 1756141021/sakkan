import { ulid } from 'ulid';
import { intersection, titleOf, selectionSchema, type Item, type RequestOf, type Selection } from '@sakkan/shared';
import type { WorkHandle } from '../works/catalog.js';
import { fail, localClock } from '../works/paths.js';
import { storedPath, cleanScreenshot, putFile, type PendingFiles } from '../blobs/store.js';
import { decode, getItem, insert } from './records.js';

type Input = RequestOf<'createMessage'>['body']['selections'][number];
function describe(h: WorkHandle, input: Input) {
  const rect = input.world_rect_json;
  let item: Item | undefined;
  if (input.item_id) {
    item = getItem(h.db, h.id, input.item_id);
    if (item.archived_at) fail(404, '選取的物件已封存');
  }
  const isMedia = item && ['html', 'video', 'image'].includes(item.kind);
  const boundArea = input.kind === 'area' ? item : undefined;
  const clipped = boundArea ? intersection(boundArea, rect)?.clipped : undefined;
  if (boundArea && (!isMedia || !clipped)) fail(400, '選區和指定的圖片沒有交集');
  const query = h.db.prepare(
    `SELECT i.*,v.num,f.rel_path,v.gen_meta_json FROM items i JOIN versions v ON v.item_id=i.id JOIN files f ON f.sha=v.blob_sha WHERE i.id=? AND v.id=?`,
  );
  const refs = new Set<string>();
  const images = input.images.map(({ item_id, version_id }) => {
    const row = query.get(item_id, version_id) ?? fail(400, '截圖版本不屬於這張圖');
    const data = decode(row);
    if (!boundArea || boundArea.id === item_id) {
      refs.add(String(row.rel_path));
      const url = data.gen_meta_json?.source_url;
      if (typeof url === 'string' && /^https?:\/\//i.test(url)) refs.add(url);
    }
    return {
      id: item_id,
      version_id,
      num: Number(row.num),
      title: titleOf({ kind: row.kind as Item['kind'], data_json: data.data_json }),
      norm: item
        ? undefined
        : intersection(
            { x: Number(row.x), y: Number(row.y), w: Number(row.w), h: Number(row.h), rotation: Number(row.rotation) },
            rect,
          )?.norm,
    };
  });
  const single = images.length === 1 && images[0].norm ? images[0] : undefined;
  const image = item ? images.find((i) => i.id === item.id) : single;
  if (isMedia && item?.current_version_id && !image) fail(400, '缺少選取的圖片版本');
  const itemId = item?.id ?? single?.id ?? null;
  let context = input.context;
  if (context?.group) {
    const { id } = context.group;
    const selected = item ?? (itemId ? getItem(h.db, h.id, itemId) : undefined);
    let parentId = selected?.parent_id;
    const seen = new Set<string>();
    let group: Item | undefined;
    while (!selected?.archived_at && parentId && !seen.has(parentId)) {
      seen.add(parentId);
      const parent = getItem(h.db, h.id, parentId);
      if (parent.kind !== 'group' || parent.archived_at) break;
      if (parent.id === id) {
        group = parent;
        break;
      }
      parentId = parent.parent_id;
    }
    if (!group) fail(400, '選取的物件不在這個群組裡');
    context = { ...context, group: { id, name: titleOf(group) } };
  }
  return {
    kind: input.kind,
    item_id: itemId,
    context_json: context ?? null,
    item_title: item ? titleOf(item) : (single?.title ?? null),
    version_id: image?.version_id ?? null,
    version_num: image?.num ?? null,
    world_rect_json: rect,
    norm_rect_json: clipped ?? (isMedia ? { x: 0, y: 0, w: 1, h: 1 } : (single?.norm ?? null)),
    image_refs_json: [...refs],
  };
}
export async function prepareScreenshots(inputs: Input[]) {
  const shots = [];
  for (const input of inputs) {
    const bytes = Buffer.from(input.screenshot.slice(input.screenshot.indexOf(',') + 1), 'base64');
    shots.push({ input, ...(await cleanScreenshot(bytes)) });
  }
  return shots;
}
export function saveSelections(
  h: WorkHandle,
  messageId: string,
  shots: Awaited<ReturnType<typeof prepareScreenshots>>,
  pending: PendingFiles,
) {
  const clock = localClock();
  return shots.map(({ input, bytes, meta }) => {
    const fields = describe(h, input);
    const file = putFile(h, bytes, { kind: 'selection', clock }, meta, pending);
    const selection = selectionSchema.parse({
      ...fields,
      id: ulid(),
      message_id: messageId,
      screenshot_blob: file.sha,
    });
    const { version_num, ...row } = selection;
    insert(h.db, 'selections', row);
    return absoluteRefs(h, selection);
  });
}
export function absoluteRefs(h: WorkHandle, selection: Selection): Selection {
  return {
    ...selection,
    image_refs_json: selection.image_refs_json.map((ref) => (/^https?:\/\//i.test(ref) ? ref : storedPath(h, ref))),
  };
}
