import { isPan, type ActionId } from '../input/actions';
import { availableKey, matchKey } from '../input/match';
import { useInputs } from '../input/store';

export type ItemAction = 'clipboard' | 'download' | 'reveal' | 'duplicate' | 'delete';
export type ZoomAction = 'zoomIn' | 'zoomOut' | 'zoomReset';
export type GroupAction = 'createGroup' | 'ungroup' | 'arrangeGroup';
type KeyboardAction = ItemAction | ZoomAction | GroupAction | 'undo' | 'redo' | 'toggleGridSnap';
export function bindCanvasKeys({
  action,
  escape,
}: {
  action: (action: KeyboardAction, repeat: boolean) => void;
  escape: (event: KeyboardEvent) => void;
}) {
  const down = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (!e.defaultPrevented && !e.isComposing) escape(e);
      return;
    }
    const shortcut = matchKey(e);
    if (!shortcut && !availableKey(e)) return;
    if (shortcut) {
      e.preventDefault();
      action(shortcut as KeyboardAction, e.repeat);
    }
    const { bindings, held } = useInputs.getState();
    if (Object.values(bindings).some((list) => list.some((b) => b.type === 'mouse' && b.hold === e.code))) {
      e.preventDefault();
      if (!e.repeat && !held.includes(e.code)) useInputs.setState({ held: [...held, e.code] });
    }
  };
  const up = (e: KeyboardEvent) => {
    const { held } = useInputs.getState();
    if (held.includes(e.code)) useInputs.setState({ held: held.filter((code) => code !== e.code) });
  };
  const blur = () => useInputs.setState({ held: [] });
  document.addEventListener('keydown', down);
  document.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  return () => {
    document.removeEventListener('keydown', down);
    document.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
    blur();
  };
}
export function isPanHeld({ bindings, held }: ReturnType<typeof useInputs.getState>): boolean {
  return (Object.keys(bindings) as ActionId[]).some(
    (id) => isPan(id) && bindings[id].some((b) => b.type === 'mouse' && b.hold && held.includes(b.hold)),
  );
}
