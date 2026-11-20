import { useState } from 'react';
import { Settings } from 'lucide-react';
import { useMenu } from './useMenu';
import { saveMode, useAgentView } from '../api/agentView';
import { run } from '../api/workspace';
import { Panel } from './components';
export function useNewMarkSettings() {
  const menu = useMenu(),
    mode = useAgentView((s) => s.mode),
    [saving, setSaving] = useState(false);
  const button = (
    <button
      className="settings-row"
      ref={menu.button}
      aria-expanded={menu.open}
      onClick={() => menu.setOpen(!menu.open)}
    >
      <Settings size={14} />
      設定
    </button>
  );
  const panel = menu.open && (
    <div ref={menu.area} className="settings-placement">
      <Panel className="settings-panel" aria-label="設定面板">
        <header>設定</header>
        <fieldset disabled={saving}>
          <legend>「新」字什麼時候消失</legend>
          {(['click', 'seen'] as const).map((v) => (
            <label key={v}>
              <input
                type="radio"
                name="new_mark"
                checked={v === mode}
                onChange={() => {
                  setSaving(true);
                  run(() => saveMode(v).finally(() => setSaving(false)));
                }}
              />
              {v === 'click' ? '點一下或選中它' : '在畫面上停留 1.5 秒'}
            </label>
          ))}
        </fieldset>
      </Panel>
    </div>
  );
  return { button, panel };
}
