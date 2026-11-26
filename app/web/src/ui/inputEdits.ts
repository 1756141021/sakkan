import type { InputBinding, InputOverrides } from '@sakkan/shared';
import { actionIds, actions, bindingKind, platformOf, type ActionId, type Kind } from '../input/actions';
import { findConflicts, isRecordableKey } from '../input/conflicts';
import { label, sameBinding } from '../input/match';
import { useInputs, type Bindings } from '../input/store';

const kindLabels: Record<Kind, string> = { key: '按鍵', click: '點一下', double: '雙擊', drag: '拖曳', wheel: '滾輪' };
export type Proposal = { hint: string } | { binding: InputBinding; conflicts: ActionId[] };
export function propose(id: ActionId, binding: InputBinding, bindings: Bindings, platform = platformOf()): Proposal {
  if (binding.type === 'key' && !isRecordableKey(binding, platform)) return { hint: '瀏覽器不讓網頁使用這個按鍵' };
  if (!actions[id].kinds.includes(bindingKind(binding)))
    return { hint: `這個操作只能用 ${actions[id].kinds.map((kind) => kindLabels[kind]).join('、')}` };
  const conflicts = findConflicts(id, binding, bindings);
  const fixed = conflicts.find((other) => actions[other].fixed);
  if (fixed) return { hint: `「${label(binding, platform)}」是固定的「${actions[fixed].name}」用的，不能用在這裡` };
  return { binding, conflicts };
}

export function knownOverrides(inputs: InputOverrides | undefined) {
  const next: InputOverrides = {};
  for (const id of actionIds) if (!actions[id].fixed && inputs?.[id]) next[id] = inputs[id];
  return next;
}

export function assignInput(id: ActionId, binding: InputBinding, conflicts: ActionId[]) {
  const { inputs, bindings } = useInputs.getState();
  const previous = bindings[id];
  const alreadyBound = previous.some((b) => sameBinding(b, binding));
  if (alreadyBound && !conflicts.length) return;
  const next = knownOverrides(inputs);
  if (!alreadyBound) next[id] = [...previous, binding];
  for (const other of conflicts) next[other] = bindings[other].filter((b) => !sameBinding(b, binding));
  return next;
}
