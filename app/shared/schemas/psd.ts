import { z } from 'zod';
import { jsonObject } from './common.js';
import { PSD_BLEND_MODES } from '../psd-blend.js';

const unit = z.number().min(0).max(1);
// Asset references are single portable filenames, always relative to the version's asset endpoint.
export const psdAssetNameSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,100}\.png$/);
export const psdKeySchema = z
  .string()
  .min(1)
  .max(128)
  .refine((k) => !Object.hasOwn(Object.prototype, k) && k !== 'prototype');
const bbox = z
  .strictObject({ left: z.int(), top: z.int(), right: z.int(), bottom: z.int() })
  .refine((b) => b.right >= b.left && b.bottom >= b.top);
export type PsdBBox = z.infer<typeof bbox>;
export const psdMaskMetaSchema = z.strictObject({
  bbox,
  defaultColor: z.literal([0, 255]),
  disabled: z.boolean(),
  fromVectorData: z.boolean(),
  density: unit,
  feather: z.number().nonnegative(),
  originalAsset: psdAssetNameSchema.optional(),
  proxyAsset: psdAssetNameSchema.optional(),
});
export type PsdMaskMeta = z.infer<typeof psdMaskMetaSchema>;
const properties = { visible: z.boolean(), opacity: unit, blendMode: z.string().min(1).max(64), fillOpacity: unit };
const base = z.strictObject({
  id: psdKeySchema,
  kind: z.enum(['pixel', 'group', 'adjustment', 'text', 'shape', 'smartObject']),
  name: z.string(),
  ...properties,
  transparencyShapesLayer: z.boolean(),
  blendClippedElements: z.boolean(),
  clipping: z.boolean(),
  isRadioGroup: z.boolean().optional(),
  bbox,
  assets: z
    .strictObject({ original: psdAssetNameSchema, proxy: psdAssetNameSchema, thumbnail: psdAssetNameSchema })
    .optional(),
  mask: psdMaskMetaSchema.optional(),
  realMask: psdMaskMetaSchema.optional(),
  vectorMaskPaths: z.json().optional(),
  adjustment: jsonObject.optional(),
  effects: jsonObject.optional(),
  smartObjectMeta: jsonObject.optional(),
});
export type PsdLayerNode = z.infer<typeof base> & { children?: PsdLayerNode[] };
export const psdLayerNodeSchema: z.ZodType<PsdLayerNode> = base.extend({
  children: z.lazy(() => psdLayerNodeSchema.array()).optional(),
});
const overrides = z.record(
  psdKeySchema,
  z
    .strictObject({ ...properties, blendMode: z.enum([...PSD_BLEND_MODES, 'pass through']), clipping: z.boolean() })
    .partial(),
);
export const psdLayerCompSchema = z.strictObject({
  id: psdKeySchema,
  name: z.string().max(512),
  source: z.enum(['psd-native', 'sakkan-user']),
  layerOverrides: overrides,
});
export type PsdLayerComp = z.infer<typeof psdLayerCompSchema>;
export const psdCapabilitiesReportSchema = z.strictObject({
  hasAdjustmentLayers: z.boolean(),
  hasUnsupportedEffects: z.boolean(),
  hasUnflattenedLinkedSmartObjects: z.boolean(),
  hasPassThroughWithAlphaOrMask: z.boolean(),
});
export const psdManifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  rawAssetRef: z.string().optional(),
  isPsb: z.boolean(),
  sourceSoftwareHint: z.string(),
  width: z.int().positive(),
  height: z.int().positive(),
  colorMode: z.string(),
  bitsPerChannel: z.literal([1, 8, 16, 32]),
  workingColorSpace: z.literal('sRGB'),
  iccProfileName: z.string().optional(),
  iccProfileRef: z.string().optional(),
  hasCompositePreview: z.boolean(),
  compositePreviewAsset: psdAssetNameSchema.optional(),
  layers: psdLayerNodeSchema.array(),
  layerComps: psdLayerCompSchema.array(),
  capabilitiesReport: psdCapabilitiesReportSchema,
});
export type PsdManifest = z.infer<typeof psdManifestSchema>;
export type SakkanPsdManifestV1 = PsdManifest;
export const psdViewStateSchema = z.strictObject({
  activeCompId: psdKeySchema.nullable(),
  useOriginalComposite: z.boolean(),
  overrides,
  radioGroups: z.record(psdKeySchema, z.boolean()),
  userComps: psdLayerCompSchema
    .extend({ source: z.literal('sakkan-user') })
    .array()
    .max(128),
});
export type PsdViewState = z.infer<typeof psdViewStateSchema>;
export function initialPsdState(m: Pick<PsdManifest, 'hasCompositePreview'>): PsdViewState {
  return {
    activeCompId: null,
    useOriginalComposite: m.hasCompositePreview,
    overrides: {},
    radioGroups: {},
    userComps: [],
  };
}
