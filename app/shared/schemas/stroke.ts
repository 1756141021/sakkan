import { z } from 'zod';
import { label } from './common.js';

const fields = {
  color: label,
  width: z.number().positive(),
  points: z.array(z.number().min(0).max(1)).refine((points) => points.length % 2 === 0, 'Expected coordinate pairs'),
};
export const strokeDataSchema = z.discriminatedUnion('tool', [
  z.strictObject({ tool: z.enum(['pen', 'ellipse', 'arrow']), ...fields }),
  z.strictObject({
    tool: z.literal('text'),
    ...fields,
    text: z.string().min(1),
    font_size: z.number().positive().optional(),
    background: z
      .string()
      .regex(/^#[\da-f]{6}$/i)
      .nullable()
      .optional(),
  }),
]);
export type StrokeData = z.infer<typeof strokeDataSchema>;

// Apply the same check to item records, snapshots and create requests that carry a kind.
export function validateStrokeData(item: { kind: string; data_json?: unknown }, ctx: z.RefinementCtx) {
  if (item.kind !== 'stroke') return;
  const result = strokeDataSchema.safeParse(item.data_json);
  if (!result.success) {
    for (const issue of result.error.issues) {
      ctx.addIssue({ code: 'custom', path: ['data_json', ...issue.path], message: issue.message });
    }
  }
}
