type Key = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

export function canvasShortcuts(platform = navigator.platform) {
  const mac = /^mac/i.test(platform);
  return {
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
