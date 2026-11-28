import { useEffect, useState } from 'react';
import type { Version } from '@sakkan/shared';
import { api } from '../api/client';
import { patch, run } from '../api/workspace';
import { Panel } from '../ui/components';
import { NumberField } from '../ui/NumberField';
import { mediaTile } from './media/session';
import { NoteFontField } from './NoteFontField';
import { EditorTools, TakeOut } from './EditorTools';
import { Brushes } from './pen/Brushes';
import { update } from './actions';
import { opacityOf, type Scene, type Tile } from './geometry';

function VersionRow({ id, t }: { id: string; t: Tile }) {
  const [versions, setVersions] = useState<Version[]>([]);
  useEffect(() => {
    let live = true;
    run(async () => {
      const rows = await api('listVersions', { params: { id, item_id: t.id } });
      if (live) setVersions(rows);
    });
    return () => {
      live = false;
    };
  }, [id, t.id, t.current_version_id]);
  return (
    <div className="version-row">
      <span>版本</span>
      <div className="segments">
        {versions.map((v) => (
          <button
            key={v.id}
            aria-pressed={t.current_version_id === v.id}
            disabled={t.locked}
            onClick={() => {
              if (v.id !== t.current_version_id) run(() => patchVersion(v.id));
            }}
          >
            v{v.num}
          </button>
        ))}
      </div>
    </div>
  );
  function patchVersion(version: string) {
    return patch(id, t.id, { rev: t.rev, current_version_id: version });
  }
}

export function Editor({ scene, t }: { scene: Scene; t: Tile }) {
  const [opacity, setOpacity] = useState(opacityOf(t));
  const [noteText, setNoteText] = useState(() => String(t.data_json.text ?? ''));
  useEffect(() => setOpacity(opacityOf(t)), [t]);
  useEffect(() => setNoteText(String(t.data_json.text ?? '')), [t.id, t.data_json.text]);

  if (t.kind === 'stroke')
    return (
      <Panel className="editor" aria-label="編輯區">
        <Brushes id={scene.work.id} t={t} parent={scene.items.find((i) => i.id === t.parent_id)} />
      </Panel>
    );

  const commitOpacity = (next = opacity) => {
    if (next !== opacityOf(t)) run(() => update(scene, t, { data_json: { ...t.data_json, opacity: next } }));
  };
  const percent = Math.round(opacity * 100);

  return (
    <Panel className="editor" aria-label="編輯區">
      {t.kind === 'note' ? (
        <textarea
          className="editor-note-text"
          aria-label="備註文字"
          value={noteText}
          disabled={t.locked}
          onChange={(e) => setNoteText(e.currentTarget.value)}
          onBlur={() => {
            if (noteText !== String(t.data_json.text ?? ''))
              run(() => update(scene, t, { data_json: { ...t.data_json, text: noteText } }));
          }}
        />
      ) : mediaTile(t) ? (
        <VersionRow id={scene.work.id} t={t} />
      ) : null}
      <EditorTools scene={scene} t={t} />
      <TakeOut scene={scene} t={t} />
      {t.kind === 'note' && <NoteFontField scene={scene} t={t} />}
      <div className="editor-field-row opacity">
        <span className="editor-field-label">透明度</span>
        <input
          aria-label="透明度"
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={opacity}
          disabled={t.locked}
          onChange={(e) => setOpacity(+e.target.value)}
          onPointerUp={() => commitOpacity()}
          onKeyUp={() => commitOpacity()}
          onBlur={() => commitOpacity()}
        />
        <NumberField
          label="透明度數值"
          value={percent}
          min={0}
          max={100}
          unit="%"
          compact
          disabled={t.locked}
          onCommit={(n) => {
            const next = n / 100;
            setOpacity(next);
            commitOpacity(next);
          }}
        />
      </div>
      {mediaTile(t) && <Brushes id={scene.work.id} t={t} />}
    </Panel>
  );
}
