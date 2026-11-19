import { expect, it } from 'vitest';
import { canvasShortcuts } from '../src/canvas/shortcuts';

it.each([
  ['MacIntel', true, '⌘Z'],
  ['Win32', false, 'Ctrl+Z'],
  ['Linux x86_64', false, 'Ctrl+Z'],
] as const)('%s uses its own undo and redo modifiers and accepts both deletion keys', (platform, mac, label) => {
  const shortcuts = canvasShortcuts(platform);
  const plain = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  const undo = { ...plain, key: 'z', ctrlKey: !mac, metaKey: mac };
  expect(shortcuts.undoLabel).toBe(label);
  expect(shortcuts.action(undo)).toBe('undo');
  expect(shortcuts.action({ ...undo, key: 'Z', shiftKey: true })).toBe('redo');
  expect(shortcuts.action({ ...undo, ctrlKey: mac, metaKey: !mac })).toBeNull();
  expect(shortcuts.action({ ...undo, altKey: true })).toBeNull();
  for (const key of ['Delete', 'Backspace']) {
    expect(shortcuts.action({ ...plain, key })).toBe('delete');
    expect(shortcuts.action({ ...undo, key })).toBeNull();
  }
});
