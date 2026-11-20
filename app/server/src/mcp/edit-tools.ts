import { z } from 'zod';
import { itemSchema, versionSchema, strokeDataSchema } from '@parallel/shared';
import { addNote } from '../db/annotations.js';
import { placeItem, patchItem, addVersion, archiveItem } from '../db/canvas.js';
import { arrange, groupItems, ungroup, setLayer, duplicateItem } from '../db/layout.js';
import { authorize } from '../db/permissions.js';
import type { WorkHandle } from '../works/catalog.js';
import { id, label, result, type Tool } from './tools.js';
import { addLayer } from '../db/layers.js';
import { region } from './read-tools.js';
import { imageInput, importImage, readImage } from './image-input.js';

const { x, y, w, h: height, rotation } = itemSchema.shape;
const position = { x: x.optional(), y: y.optional() };
const size = { w: w.optional(), h: height.optional() };
const title = label.optional();
const move = z.strictObject({ item_id: id, x, y, ...size });
const [drawing, textMark] = strokeDataSchema.options;
const automaticStyle = { color: true, width: true } as const;
const mark = z.discriminatedUnion('tool', [drawing.omit(automaticStyle), textMark.omit(automaticStyle)]);
const protectedEdit = ' Requires edit or full permission; locked or actively edited targets cannot be changed.';

function imageTools(tool: Tool, h: WorkHandle) {
  tool(
    'place_item',
    'Place image at world x,y with optional width and title. Omit x to find space on the right. Requires edit or full permission and a readable image.',
    { image: imageInput, ...position, w: w.positive().optional(), title },
    async ({ image, ...options }, actor) => {
      authorize(h, actor, 'place');
      const file = await importImage(h, image);
      return result(placeItem(h, actor, file, { ...options, sourceUrl: 'url' in image ? image.url : undefined }));
    },
  );
  tool(
    'update_item',
    'Change world position, size, rotation (degrees), title or current version of item_id. A version must belong to the item.' +
      protectedEdit,
    { item_id: id, ...position, ...size, rotation: rotation.optional(), title, current_version_id: id.optional() },
    ({ item_id, ...fields }, actor) => result(patchItem(h, actor, item_id, fields)),
  );
  tool(
    'add_version',
    'Add image to item_id and make it current. Optionally record source_tool, generation metadata and parent version ID. Requires edit or full permission; protected images produce a copy (copied_from, reason).',
    {
      item_id: id,
      image: imageInput,
      source_tool: label.optional(),
      gen_meta: versionSchema.shape.gen_meta_json.unwrap().optional(),
      parent_version_id: id.optional(),
    },
    async ({ item_id, image, source_tool, gen_meta, parent_version_id }, actor) => {
      authorize(h, actor, 'version');
      const file = await importImage(h, image);
      const metadata = 'url' in image ? { ...gen_meta, source_url: image.url } : gen_meta;
      return result(
        addVersion(h, actor, item_id, {
          blob_sha: file.sha,
          mime: file.mime,
          width: file.width,
          height: file.height,
          source_tool: source_tool ?? null,
          gen_meta_json: metadata ?? null,
          parent_version_id: parent_version_id ?? null,
        }),
      );
    },
  );
}

export function editTools(tool: Tool, h: WorkHandle) {
  imageTools(tool, h);
  tool(
    'add_layer',
    'Overlay a named candidate image on the current version. Aspect ratio must match within 1%; optional normalized region {x,y,w,h} makes pixels outside it transparent. Requires edit or full permission; a protected target produces a copy.',
    { item_id: id, image: imageInput, name: label, region: region.optional() },
    async ({ item_id, image, name, region }, actor) =>
      result(await addLayer(h, actor, item_id, async () => (await readImage(image)).bytes, name, region)),
  );
  tool(
    'arrange',
    'Move items in one history step. Each entry in moves gives item_id, world x,y and optional w,h. Do not include a group together with its members.' +
      protectedEdit,
    { moves: z.array(move).min(1) },
    ({ moves }, actor) => result(arrange(h, actor, moves)),
  );
  tool(
    'group_items',
    'Group distinct item_ids under an optional title. Do not include annotations or a group alongside its members.' +
      protectedEdit,
    { item_ids: z.array(id).min(1), title },
    ({ item_ids, title }, actor) => result(groupItems(h, actor, item_ids, title)),
  );
  tool(
    'ungroup',
    'Dissolve group_id and keep its members on the canvas. The target must be a group.' + protectedEdit,
    { group_id: id },
    ({ group_id }, actor) => result(ungroup(h, actor, group_id)),
  );
  tool(
    'set_layer',
    'Change the stacking order or visibility of item_id; use hidden=true to hide. Provide order or hidden. This does not edit internal image layers.' +
      protectedEdit,
    { item_id: id, order: z.enum(['front', 'back', 'up', 'down']).optional(), hidden: z.boolean().optional() },
    ({ item_id, ...fields }, actor) => result(setLayer(h, actor, item_id, fields)),
  );
  tool(
    'duplicate_item',
    'Copy item_id to optional world x,y. Requires edit or full permission and an existing, unarchived target.',
    { item_id: id, ...position },
    ({ item_id, x, y }, actor) => result(duplicateItem(h, actor, item_id, x, y)),
  );
  tool(
    'archive_item',
    'Archive item_id and its descendants. Requires full permission; locked or actively edited objects block archival.',
    { item_id: id },
    ({ item_id }, actor) => result(archiveItem(h, actor, item_id)),
  );
  tool(
    'add_note',
    'Place a note at optional world x,y. Pass item_id to point to that item. Without coordinates, place the note 16px to the right of the target’s top-right corner, or in a free spot if there is no target. Optional marks use 0–1 coordinates on the original image, even when protected. Available at every permission.',
    { text: label, ...position, item_id: id.optional(), marks: z.array(mark).optional() },
    (input, actor) => result(addNote(h, actor, input)),
  );
}
