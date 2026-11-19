type Key = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

export function canvasShortcuts(platform = navigator.platform) {
  const mac = /^mac/i.test(platform);
  return {
    addLabel: mac ? '⌘' : 'Ctrl',
    contextClick: (e: Pick<MouseEvent, 'button' | 'ctrlKey'>) => e.button === 2 || (mac && e.button === 0 && e.ctrlKey),
    additive: (e: Pick<MouseEvent, 'ctrlKey' | 'metaKey'>) => (mac ? e.metaKey : e.ctrlKey),
    undoLabel: mac ? '⌘Z' : 'Ctrl+Z',
    action(event: Key) {
      if (event.altKey) return null;
      if (event.key.toLowerCase() === 'z' && event.metaKey === mac && event.ctrlKey === !mac)
        return event.shiftKey ? 'redo' : 'undo';
      if (!event.ctrlKey && !event.metaKey && !event.shiftKey && (event.key === 'Delete' || event.key === 'Backspace'))
        return 'delete';
      return null;
    },
  };
}
