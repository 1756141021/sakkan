import type { InputBinding, InputOverrides } from '@sakkan/shared';
import { create } from 'zustand';
import { actions, actionIds, bindingKind, isActionId, platformOf, type ActionId, type Platform } from './actions';

const defaults = (platform: Platform) =>
  Object.fromEntries(actionIds.map((id) => [id, actions[id].defaults(platform)])) as Record<
    ActionId,
    readonly InputBinding[]
  >;
const defaultBindings = { mac: defaults('mac'), other: defaults('other') };
export type Bindings = Readonly<Record<ActionId, readonly InputBinding[]>>;
export function resolveBindings(inputs: InputOverrides | undefined, platform: Platform): Bindings {
  if (!inputs) return defaultBindings[platform];
  const current = { ...defaultBindings[platform] };
  for (const [id, bindings] of Object.entries(inputs)) {
    if (isActionId(id) && !actions[id].fixed)
      current[id] = bindings.filter((binding) => actions[id].kinds.includes(bindingKind(binding)));
  }
  return current;
}

export const useInputs = create(() => ({
  inputs: undefined as InputOverrides | undefined,
  bindings: defaultBindings[platformOf()] as Bindings,
  held: [] as readonly string[],
}));
export function loadInputs(inputs?: InputOverrides) {
  useInputs.setState({ inputs, bindings: resolveBindings(inputs, platformOf()) });
}
// Keep other versions' action IDs when the panel sends a replacement of its own overrides.
export function preserveUnknownInputs(next: InputOverrides, current = useInputs.getState().inputs): InputOverrides {
  const unknown = Object.entries(current ?? {}).filter(([id]) => !isActionId(id));
  return { ...Object.fromEntries(unknown), ...next };
}
