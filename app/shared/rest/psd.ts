import { z } from 'zod';
import { endpoint, idRequest, itemRequest, itemPath } from './base.js';
import { id } from '../schemas/common.js';
import { itemSchema } from '../schemas/item.js';
import { psdAssetNameSchema, psdManifestSchema, psdKeySchema, psdViewStateSchema } from '../schemas/psd.js';
const path = `${itemPath}/psd` as const;
const stateResult = z.strictObject({ version_id: id, state: psdViewStateSchema });
const result = stateResult.extend({ manifest: psdManifestSchema });
const bytes = z.instanceof(Uint8Array).refine((b) => b.byteLength > 0);
const state = { state: psdViewStateSchema.optional() };
const target = psdKeySchema;
const merge = z.discriminatedUnion('op', [
  z.strictObject({ op: z.enum(['merge-up', 'merge-down', 'merge-group']), layer_id: target, ...state }),
  z.strictObject({
    op: z.literal('merge-selected'),
    layer_ids: target
      .array()
      .min(2)
      .max(4096)
      .refine((ids) => new Set(ids).size === ids.length),
    ...state,
  }),
  z.strictObject({ op: z.literal('merge-visible'), ...state }),
]);
export const psdEndpoints = {
  getPsdManifest: endpoint('GET', path, itemRequest, result),
  patchPsdState: endpoint(
    'PATCH',
    `${path}/state`,
    itemRequest.extend({ body: psdViewStateSchema.partial().refine((s) => Object.keys(s).length > 0) }),
    stateResult,
  ),
  psdAsset: endpoint(
    'GET',
    '/api/works/:id/psd-assets/:version_id/:asset',
    idRequest.extend({ params: idRequest.shape.params.extend({ version_id: id, asset: psdAssetNameSchema }) }),
    bytes,
  ),
  exportPsdPng: endpoint(
    'POST',
    `${path}/export-png`,
    itemRequest.extend({ body: z.strictObject({ ...state, comp_id: target.optional() }).optional() }),
    bytes,
  ),
  materializePsd: endpoint(
    'POST',
    `${path}/materialize`,
    itemRequest.extend({
      body: z.discriminatedUnion('mode', [
        z.strictObject({ mode: z.literal('canvas'), ...state }),
        z.strictObject({ mode: z.literal('tile-comps'), comp_ids: target.array().min(1).max(32).optional(), ...state }),
      ]),
    }),
    z.strictObject({ items: itemSchema.array() }),
  ),
  mergePsdLayers: endpoint('POST', `${path}/merge`, itemRequest.extend({ body: merge }), result),
  resetPsd: endpoint('POST', `${path}/reset`, itemRequest.extend({ body: z.strictObject({}).optional() }), result),
};
