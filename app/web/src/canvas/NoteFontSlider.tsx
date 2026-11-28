import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { noteLimits } from '@sakkan/shared';
import { actorAgent } from '../api/agentView';
import { history, run } from '../api/workspace';
import { assignedKey } from '../input/match';
import { observeInput, traceKey } from '../input/trace';
import { update } from './actions';
import type { Scene, Tile } from './geometry';
import { noteFontSize } from './noteLayout';

type Preview = { id: string; size: number };
export const useNotePreview = create(() => ({ draft: null as Preview | null }));
const clear = (draft: Preview) => {
  if (useNotePreview.getState().draft === draft) useNotePreview.setState({ draft: null });
};

export function NoteFontSlider({ scene, t }: { scene: Scene; t: Tile }) {
  const size = noteFontSize(t, !!actorAgent(t.owner, scene.agents));
  const draft = useNotePreview((s) => (s.draft?.id === t.id ? s.draft : null));
  const dirty = useRef<Preview | null>(null);
  useEffect(
    () => () => {
      if (dirty.current) clear(dirty.current);
    },
    [],
  );
  const commit = () => {
    const changed = dirty.current;
    if (!changed) return;
    dirty.current = null;
    run(async () => {
      try {
        if (changed.size !== size) await update(scene, t, { data_json: { ...t.data_json, font_size: changed.size } });
      } finally {
        clear(changed);
      }
    });
  };
  return (
    <label className="opacity">
      字級
      <input
        aria-label="字級"
        type="range"
        min={noteLimits.minFont}
        max={noteLimits.maxFont}
        value={draft?.size ?? size}
        disabled={t.locked}
        onChange={(e) => {
          dirty.current = { id: t.id, size: e.currentTarget.valueAsNumber };
          useNotePreview.setState({ draft: dirty.current });
        }}
        onPointerUp={commit}
        onPointerCancel={commit}
        onBlur={commit}
        onKeyUp={commit}
        onKeyDown={(e) => {
          // This range has no editable text. Let the configured undo/redo work while it has focus.
          const action = assignedKey(e.nativeEvent);
          if (action === 'undo' || action === 'redo') {
            e.preventDefault();
            const result = traceKey(action, e.nativeEvent);
            run(async () => observeInput(() => history(action), result));
          }
        }}
      />
      <span>{draft?.size ?? size}</span>
    </label>
  );
}
