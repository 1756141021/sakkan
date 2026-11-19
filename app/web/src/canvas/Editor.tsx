import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import type { Version } from '@parallel/shared';
import { api } from '../api/client';
import { patch, run } from '../api/workspace';
import { Panel } from '../ui/components';
import { Brushes, EditorTools } from './EditorTools';
import { update } from './actions';
import { opacityOf, type Scene, type Tile, type View } from './geometry';
type Dimensions = { width: number; height: number };
function position(t: Tile, view: View, size: Dimensions): CSSProperties {
  const left = t.x * view.scale + view.x,
    right = left + t.w * view.scale,
    top = t.y * view.scale + view.y;
  const width = Math.min(300, size.width - 24),
    fitsRight = right + 12 + width <= size.width - 12,
    fitsLeft = left - width - 12 >= 12;
  const x = fitsRight ? right + 12 : fitsLeft ? left - 12 - width : left;
  const y = (!fitsRight && !fitsLeft ? top + t.h * view.scale + 12 : top) + 8;
  return {
    left: Math.max(12, Math.min(size.width - width - 12, x)),
    top: Math.max(12, Math.min(size.height - 170, Math.max(52, y))),
    width,
  };
}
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
export function Editor({ scene, t, view, size }: { scene: Scene; t: Tile; view: View; size: Dimensions }) {
  const [opacity, setOpacity] = useState(opacityOf(t));
  useEffect(() => setOpacity(opacityOf(t)), [t]);
  const commit = () => {
    if (opacity !== opacityOf(t)) run(() => update(scene, t, { data_json: { ...t.data_json, opacity } }));
  };
  return (
    <Panel className="editor" aria-label="編輯區" style={position(t, view, size)}>
      {t.kind === 'note' ? (
        <textarea
          aria-label="備註文字"
          defaultValue={String(t.data_json.text ?? '')}
          disabled={t.locked}
          onBlur={(e) => {
            const text = e.target.value;
            if (text !== t.data_json.text) run(() => update(scene, t, { data_json: { ...t.data_json, text } }));
          }}
        />
      ) : t.kind === 'image' ? (
        <VersionRow id={scene.work.id} t={t} />
      ) : null}
      <EditorTools scene={scene} t={t} />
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
      <Brushes />
    </Panel>
  );
}
