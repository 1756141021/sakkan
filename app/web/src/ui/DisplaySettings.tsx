import { useEffect, useState, type ReactNode } from 'react';
import { useAgentView, saveMode, useDisplay, saveDisplay } from '../api/agentView';
import { toggleSnap } from '../api/snapSettings';
import { useSnapSettings } from '../api/snapState';
import { run } from '../api/workspace';
import { NumberField } from './NumberField';

export const SCALE_PRESETS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400] as const;

function Field({ name, help, children }: { name: string; help?: string; children: ReactNode }) {
  return (
    <section className="settings-field" aria-label={name}>
      <h3>{name}</h3>
      {help && <p>{help}</p>}
      {children}
    </section>
  );
}

export function ScaleSetting({ field }: { field: 'ui_scale' | 'bubble_scale' }) {
  const ui = field === 'ui_scale',
    name = ui ? '介面縮放' : '氣泡大小';
  const saved = useDisplay((s) => s[field]);
  const [draft, setDraft] = useState<number | null>(null);
  useEffect(() => setDraft(null), [saved]);
  const shown = draft ?? saved;
  const commit = (next: number) => {
    setDraft(null);
    if (next !== saved) run(() => saveDisplay({ [field]: next }));
  };
  return (
    <Field name={name} help={ui ? '調整選單、留言框、對話卡與設定視窗的大小，不影響畫布內容。' : undefined}>
      <div className="settings-scale-row">
        <input
          type="range"
          className="settings-scale-slider"
          aria-label={`${name}滑桿`}
          min={50}
          max={400}
          step={1}
          value={shown}
          onChange={(e) => setDraft(e.currentTarget.valueAsNumber)}
          onPointerUp={() => draft !== null && commit(draft)}
          onPointerCancel={() => setDraft(null)}
          onKeyUp={() => draft !== null && commit(draft)}
          onBlur={() => draft !== null && commit(draft)}
        />
        <NumberField
          label={name}
          value={shown}
          min={50}
          max={400}
          unit="%"
          presets={SCALE_PRESETS}
          steppers
          resetValue={100}
          onCommit={commit}
        />
      </div>
    </Field>
  );
}

export function CanvasSettings() {
  const agentCursor = useDisplay((s) => s.agent_cursor),
    snap = useSnapSettings();
  return (
    <>
      <ScaleSetting field="bubble_scale" />
      <Field name="對齊與動畫">
        <button
          type="button"
          className="settings-switch"
          role="switch"
          aria-label="顯示 agent 動作游標與畫筆軌跡"
          aria-checked={agentCursor}
          onClick={() => run(() => saveDisplay({ agent_cursor: !agentCursor }))}
        >
          <span>顯示 agent 動作游標與畫筆軌跡</span>
          <span className="switch-track" aria-hidden="true">
            <span className="switch-thumb" />
          </span>
        </button>
        {(
          [
            ['guides', '拖曳時對齊其他物件的邊緣與間距'],
            ['grid', '吸附至點格'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className="settings-switch"
            role="switch"
            aria-label={label}
            aria-checked={snap[key]}
            onClick={() => run(() => toggleSnap(key))}
          >
            <span>{label}</span>
            <span className="switch-track" aria-hidden="true">
              <span className="switch-thumb" />
            </span>
          </button>
        ))}
      </Field>
    </>
  );
}

export function MarkSetting() {
  const mode = useAgentView((s) => s.mode),
    [saving, setSaving] = useState(false);
  return (
    <Field name="「新」字的消失時機">
      {(['click', 'seen'] as const).map((v) => (
        <label key={v} className="mark-option">
          <input
            type="radio"
            name="new_mark"
            disabled={saving}
            checked={v === mode}
            onChange={() => {
              setSaving(true);
              run(() => saveMode(v).finally(() => setSaving(false)));
            }}
          />
          {v === 'click' ? '點選或選取後' : '於畫面中顯示 1.5 秒後'}
        </label>
      ))}
    </Field>
  );
}
