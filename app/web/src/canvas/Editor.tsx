import { useEffect, useState } from 'react';
import type { Version } from '@sakkan/shared';
import { api } from '../api/client';
import { patch, run } from '../api/workspace';
import { Panel } from '../ui/components';
import { mediaTile } from './media/session';
import { NoteFontSlider } from './NoteFontSlider';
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
  useEffect(() => setOpacity(opacityOf(t)), [t]);
  if (t.kind === 'stroke')
    return (
      <Panel className="editor" aria-label="編輯區">
        <Brushes id={scene.work.id} t={t} parent={scene.items.find((i) => i.id === t.parent_id)} />
      </Panel>
    );
  const commit = () => {
    if (opacity !== opacityOf(t)) run(() => update(scene, t, { data_json: { ...t.data_json, opacity } }));
  };
  return (
    <Panel className="editor" aria-label="編輯區">
      {t.kind === 'note' ? (
        <>
          <textarea
            aria-label="備註文字"
            defaultValue={String(t.data_json.text ?? '')}
            disabled={t.locked}
            onBlur={(e) => {
              const text = e.target.value;
              if (text !== t.data_json.text) run(() => update(scene, t, { data_json: { ...t.data_json, text } }));
            }}
          />
          <NoteFontSlider scene={scene} t={t} />
        </>
      ) : mediaTile(t) ? (
        <VersionRow id={scene.work.id} t={t} />
      ) : null}
      <EditorTools scene={scene} t={t} />
      <TakeOut scene={scene} t={t} />
      <label className="opacity">
        透明度
        <input
          aria-label="透明度"
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={opacity}
          disabled={t.locked}
          onChange={(e) => setOpacity(+e.target.value)}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
        />
        <span>{Math.round(opacity * 100)}%</span>
      </label>
      {mediaTile(t) && <Brushes id={scene.work.id} t={t} />}
    </Panel>
  );
}
