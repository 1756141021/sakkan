import { z } from 'zod';
import { THUMB_SIZES } from '../constants.js';
import { label, sha } from '../schemas/common.js';
import { itemSchema, versionSchema } from '../schemas/item.js';
import { workSchema } from '../schemas/work.js';
import { endpoint, idRequest, itemPath, itemRequest, okResponse } from './base.js';

const bytes = z.instanceof(Uint8Array).refine((b) => b.byteLength > 0);
// Binary requests are validated after multipart decoding; Buffer extends Uint8Array.
const file = z.strictObject({ kind: z.literal('file'), bytes, mime: label, name: label });
const clipboard = file
  .omit({ name: true })
  .extend({ kind: z.literal('clipboard'), mime: z.string().regex(/^image\/[\w.+-]+$/) });
const upload = z.discriminatedUnion('kind', [
  file,
  clipboard,
  z.strictObject({ kind: z.literal('url'), url: z.httpUrl() }),
]);
const mediaResult = z.strictObject({ item: itemSchema, version: versionSchema });
const newVersion = versionSchema.omit({ id: true, item_id: true, num: true, created_by: true, created_at: true });
const versionsPath = `${itemPath}/versions` as const;
const versionList = z
  .array(versionSchema)
  .refine(
    (versions) => versions.every((v, i) => i === 0 || versions[i - 1]!.num < v.num),
    'Version numbers must be in ascending order',
  );
const thumbSize = z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]).pipe(z.literal(THUMB_SIZES));
const blobParams = idRequest.shape.params.extend({ sha });
export const mediaEndpoints = {
  upload: endpoint('POST', '/api/works/:id/upload', idRequest.extend({ body: upload }), mediaResult),
  listVersions: endpoint('GET', versionsPath, itemRequest, versionList),
  createVersion: endpoint('POST', versionsPath, itemRequest.extend({ body: newVersion }), versionSchema),
  putBackground: endpoint('PUT', '/api/works/:id/background', idRequest.extend({ body: bytes }), workSchema),
  putCover: endpoint('PUT', '/api/works/:id/cover', idRequest.extend({ body: bytes }), okResponse),
  getCover: endpoint('GET', '/api/works/:id/cover', idRequest, bytes),
  getBlob: endpoint('GET', '/api/works/:id/blobs/:sha', z.strictObject({ params: blobParams }), bytes),
  getThumb: endpoint(
    'GET',
    '/api/works/:id/thumbs/:sha/:size',
    z.strictObject({ params: blobParams.extend({ size: thumbSize }) }),
    bytes,
  ),
};
