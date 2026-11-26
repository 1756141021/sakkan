type Key = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'> &
  Partial<Pick<KeyboardEvent, 'code' | 'target' | 'defaultPrevented' | 'isComposing'>>;

const bindings = {
  undo: ['Z', 'primary'],
  redo: ['Z', 'primaryShift'],
  clipboard: ['C', 'primary'],
  download: ['S', 'primaryShift'],
  reveal: ['R', 'reveal'],
  duplicate: ['D', 'primary'],
} as const;
type Binding = keyof typeof bindings;
export type ItemAction = Exclude<Binding, 'undo' | 'redo'> | 'delete';
export type ZoomAction = 'zoomIn' | 'zoomOut' | 'zoomReset';
type Action = Binding | ZoomAction | 'delete' | 'spacePan';

const actions = Object.keys(bindings) as Binding[];
function editable(target: EventTarget | null | undefined) {
  return (
    typeof Element !== 'undefined' &&
    target instanceof Element &&
    (target.closest('input,textarea,select') || (target instanceof HTMLElement && target.isContentEditable))
  );
}
export function canvasShortcuts(platform = navigator.platform) {
  const mac = /^mac/i.test(platform);
  const addLabel = mac ? '⌘' : 'Ctrl';
  const modifiers = mac
    ? { primary: '⌘', primaryShift: '⌘⇧', reveal: '⌥⌘' }
    : { primary: 'Ctrl+', primaryShift: 'Ctrl+Shift+', reveal: 'Shift+Alt+' };
  return {
    addLabel,
    contextClick: (e: Pick<MouseEvent, 'button' | 'ctrlKey'>) => e.button === 2 || (mac && e.button === 0 && e.ctrlKey),
    additive: (e: Pick<MouseEvent, 'ctrlKey' | 'metaKey'>) => (mac ? e.metaKey : e.ctrlKey),
    label(action: Binding | 'delete') {
      if (action === 'delete') return mac ? '⌫' : 'Delete／Backspace';
      const [key, modifier] = bindings[action];
      return modifiers[modifier] + key;
    },
    action(event: Key): Action | null {
      if (event.defaultPrevented || event.isComposing || editable(event.target)) return null;
      const { ctrlKey, metaKey, shiftKey, altKey, code } = event;
      const primary = metaKey === mac && ctrlKey === !mac;
      const plain = !metaKey && !ctrlKey;
      const key = event.key.toUpperCase();
      const reveal = altKey && (mac ? primary && !shiftKey : plain && shiftKey);
      if (reveal && (key === bindings.reveal[0] || code === 'KeyR')) return 'reveal';
      if (altKey) return null;
      if (plain && !shiftKey) {
        if (key === 'DELETE' || key === 'BACKSPACE') return 'delete';
        if (key === ' ' || code === 'Space') return 'spacePan';
      }
      if (!primary) return null;
      if (key === '=' || key === '+' || code === 'NumpadAdd') return 'zoomIn';
      if (!shiftKey) {
        if (key === '-' || key === '−' || code === 'NumpadSubtract') return 'zoomOut';
        if (key === '0' || code === 'Numpad0') return 'zoomReset';
        if (!mac && key === 'Y') return 'redo';
      }
      const modifier = shiftKey ? 'primaryShift' : 'primary';
      return actions.find((action) => bindings[action][0] === key && bindings[action][1] === modifier) ?? null;
    },
  };
}
export function bindCanvasKeys({
  space,
  action,
  escape,
}: {
  space: (held: boolean) => void;
  action: (action: ItemAction | ZoomAction | 'undo' | 'redo', repeat: boolean) => boolean;
  escape: (event: KeyboardEvent) => void;
}) {
  const keys = canvasShortcuts();
  let held = false;
  function setSpace(next: boolean) {
    if (held === next) return;
    held = next;
    space(next);
  }
  const down = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing) return;
    if (e.key === 'Escape') {
      escape(e);
      return;
    }
    const shortcut = keys.action(e);
    if (shortcut === 'spacePan') {
      e.preventDefault();
      if (!e.repeat) setSpace(true);
    } else if (shortcut && action(shortcut, e.repeat)) e.preventDefault();
  };
  const up = (e: KeyboardEvent) => {
    if (e.code === 'Space' || e.key === ' ') setSpace(false);
  };
  const blur = () => setSpace(false);
  document.addEventListener('keydown', down);
  document.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  return () => {
    document.removeEventListener('keydown', down);
    document.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
  };
}
