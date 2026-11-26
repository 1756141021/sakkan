import { z } from 'zod';

const modifiers = { ctrl: z.boolean(), shift: z.boolean(), alt: z.boolean(), meta: z.boolean() };
const code = z.string().min(1);
export const inputBindingSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('key'), key: code, ...modifiers }),
  z.strictObject({
    type: z.literal('mouse'),
    button: z.enum(['left', 'middle', 'right']),
    gesture: z.enum(['click', 'double', 'drag']),
    ...modifiers,
    hold: code.optional(),
  }),
  z.strictObject({ type: z.literal('wheel'), ...modifiers }),
]);
// The server doesn't own the action IDs. A different web version may understand more of them.
export const inputOverridesSchema = z.record(z.string(), z.array(inputBindingSchema));
export type InputBinding = z.infer<typeof inputBindingSchema>;
export type InputOverrides = z.infer<typeof inputOverridesSchema>;
