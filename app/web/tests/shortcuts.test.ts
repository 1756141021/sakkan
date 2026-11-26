import { expect, it, vi } from 'vitest';
import { keyboardZoom, world } from '../src/canvas/geometry';
import { canvasShortcuts } from '../src/canvas/shortcuts';

const plain = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };

it.each([
  ['MacIntel', true, '⌘Z'],
  ['Win32', false, 'Ctrl+Z'],
  ['Linux x86_64', false, 'Ctrl+Z'],
] as const)('%s uses its own undo and redo modifiers and accepts both deletion keys', (platform, mac, label) => {
  const shortcuts = canvasShortcuts(platform);
  const undo = { ...plain, key: 'z', ctrlKey: !mac, metaKey: mac };
  expect(shortcuts.label('undo')).toBe(label);
  expect(shortcuts.action(undo)).toBe('undo');
  expect(shortcuts.action({ ...undo, key: 'Z', shiftKey: true })).toBe('redo');
  expect(shortcuts.action({ ...undo, ctrlKey: mac, metaKey: !mac })).toBeNull();
  expect(shortcuts.action({ ...undo, altKey: true })).toBeNull();
  for (const key of ['Delete', 'Backspace']) {
    expect(shortcuts.action({ ...plain, key })).toBe('delete');
    expect(shortcuts.action({ ...undo, key })).toBeNull();
  }
});

it.each([
  ['MacIntel', true, ['⌘C', '⌘⇧S', '⌥⌘R', '⌘D']],
  ['Win32', false, ['Ctrl+C', 'Ctrl+Shift+S', 'Shift+Alt+R', 'Ctrl+D']],
  ['Linux x86_64', false, ['Ctrl+C', 'Ctrl+Shift+S', 'Shift+Alt+R', 'Ctrl+D']],
] as const)('%s matches selected-item, pan, redo and zoom shortcuts with platform hints', (platform, mac, labels) => {
  const shortcuts = canvasShortcuts(platform);
  const mod = { ...plain, ctrlKey: !mac, metaKey: mac };
  const reveal = mac ? { ...mod, altKey: true } : { ...plain, altKey: true, shiftKey: true };
  const cases = [
    ['undo', { ...mod, key: 'z' }],
    ['redo', { ...mod, key: 'Z', shiftKey: true }],
    ['delete', { ...plain, key: 'Delete' }],
    ['delete', { ...plain, key: 'Backspace' }],
    ['clipboard', { ...mod, key: 'c' }],
    ['download', { ...mod, key: 'S', shiftKey: true }],
    ['reveal', { ...reveal, key: mac ? '®' : 'R', code: 'KeyR' }],
    ['duplicate', { ...mod, key: 'd' }],
    ['spacePan', { ...plain, key: ' ' }],
    ['zoomIn', { ...mod, key: '=' }],
    ['zoomIn', { ...mod, key: '+', shiftKey: true, code: 'Equal' }],
    ['zoomIn', { ...mod, key: '=', shiftKey: true, code: 'Equal' }],
    ['zoomIn', { ...mod, key: '+', code: 'NumpadAdd' }],
    ['zoomOut', { ...mod, key: '−' }],
    ['zoomOut', { ...mod, key: '-', code: 'NumpadSubtract' }],
    ['zoomReset', { ...mod, key: '0' }],
    ['zoomReset', { ...mod, key: '0', code: 'Numpad0' }],
    [mac ? null : 'redo', { ...mod, key: 'y' }],
  ] as const;
  class Editable {
    constructor(readonly type: 'input' | 'textarea' | 'contenteditable') {}
    closest() {
      return this.type === 'contenteditable' ? null : this;
    }
    get isContentEditable() {
      return this.type === 'contenteditable';
    }
  }
  vi.stubGlobal('Element', Editable);
  vi.stubGlobal('HTMLElement', Editable);
  try {
    for (const [action, event] of cases) {
      expect(shortcuts.action(event), JSON.stringify(event)).toBe(action);
      for (const type of ['input', 'textarea', 'contenteditable'] as const)
        expect(shortcuts.action({ ...event, target: new Editable(type) as unknown as EventTarget })).toBeNull();
    }
  } finally {
    vi.unstubAllGlobals();
  }
  expect((['clipboard', 'download', 'reveal', 'duplicate'] as const).map((action) => shortcuts.label(action))).toEqual(
    labels,
  );
});

it('zooms at the canvas center and resets to 100% with the same limits as the wheel', () => {
  const size = { width: 900, height: 520 },
    center = { x: 450, y: 260 };
  const view = { x: 72, y: -18, scale: 1.7 };
  for (const [action, compare] of [
    ['zoomIn', 1],
    ['zoomOut', -1],
    ['zoomReset', -1],
  ] as const) {
    const next = keyboardZoom(action, view, size);
    expect(Math.sign(next.scale - view.scale)).toBe(compare);
    expect(world(center, next).x).toBeCloseTo(world(center, view).x);
    expect(world(center, next).y).toBeCloseTo(world(center, view).y);
    if (action === 'zoomReset') expect(next.scale).toBe(1);
  }
  expect(keyboardZoom('zoomIn', { ...view, scale: 3.99 }, size).scale).toBe(4);
  expect(keyboardZoom('zoomOut', { ...view, scale: 0.101 }, size).scale).toBe(0.1);
});
