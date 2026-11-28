import { useState, type ReactNode } from 'react';
import { ToggleLeft, ToggleRight } from 'lucide-react';
import { useAgentView, saveMode, useDisplay, saveDisplay, type DisplaySettings } from '../api/agentView';
import { toggleSnap } from '../api/snapSettings';
import { useSnapSettings } from '../api/snapState';
import { run } from '../api/workspace';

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
  const value = useDisplay((s) => s[field]);
  return (
    <Field name={name} help={ui ? '調整選單、留言框、對話卡與設定視窗的大小，不影響畫布內容。' : undefined}>
      <label className="settings-scale">
        <input
          type="range"
          aria-label={name}
          min={ui ? 80 : 70}
          max={ui ? 150 : 200}
          step={10}
          value={value}
          onChange={(e) => {
            const next = e.currentTarget.valueAsNumber;
            run(() => saveDisplay({ [field]: next }));
          }}
        />
        <output>{value}%</output>
      </label>
    </Field>
  );
}
const sides = { left: '左側', right: '右側', below: '下方' } as const;
export function CanvasSettings() {
  const placement = useDisplay((s) => s.placement),
    snap = useSnapSettings();
  return (
    <>
      <ScaleSetting field="bubble_scale" />
      <Field name="新產出的位置" help="agent 沒有指定座標時，新產出相對於留言的位置。">
        <div className="placement-choices">
          {(Object.keys(sides) as DisplaySettings['placement'][]).map((side) => (
            <button
              key={side}
              aria-pressed={placement === side}
              onClick={() => run(() => saveDisplay({ placement: side }))}
            >
              <svg width="60" height="29" viewBox="0 0 60 29" aria-hidden="true">
                <rect x={side === 'left' ? 4 : side === 'right' ? 30 : 17} y="7" width="26" height="17" rx="3" />
                <circle cx="30" cy="7" r="3.5" />
              </svg>
              {sides[side]}
            </button>
          ))}
        </div>
      </Field>
      <Field name="對齊">
        {(
          [
            ['guides', '拖曳時對齊其他物件的邊緣與間距'],
            ['grid', '吸附至點格'],
          ] as const
        ).map(([key, label]) => {
          const Icon = snap[key] ? ToggleRight : ToggleLeft;
          return (
            <button
              key={key}
              className="settings-switch"
              role="switch"
              aria-checked={snap[key]}
              onClick={() => run(() => toggleSnap(key))}
            >
              {label}
              <Icon aria-hidden="true" size={24} />
            </button>
          );
        })}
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
