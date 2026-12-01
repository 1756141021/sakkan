import { useEffect, useState, type ReactNode } from 'react';
import { useAgentView, saveMode, useDisplay, saveDisplay } from '../api/agentView';
import { toggleSnap } from '../api/snapSettings';
import { useSnapSettings } from '../api/snapState';
import { run } from '../api/workspace';
import { NumberField } from './NumberField';

export const SCALE_PRESETS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400] as const;
export const GAP_PRESETS = [0, 8, 16, 24, 32, 48, 64, 96] as const;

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

const directionGrid = [
  ['top-left', '左上'],
  ['top', '上方'],
  ['top-right', '右上'],
  ['left', '左側'],
  ['center', '留言位置'],
  ['right', '右側'],
  ['bottom-left', '左下'],
  ['bottom', '下方'],
  ['bottom-right', '右下'],
] as const;

export function CanvasSettings() {
  const placement = useDisplay((s) => s.placement),
    snap = useSnapSettings();
  const isCustom = placement.side === 'custom';
  return (
    <>
      <ScaleSetting field="bubble_scale" />
      <Field name="新產出的位置" help="agent 沒有指定座標時，新產出放在留言的哪個方位。">
        <div className="placement-row">
          <div className="placement-grid" role="group" aria-label="新產出方位">
            {directionGrid.map(([side, title]) =>
              side === 'center' ? (
                <div key={side} className="placement-center" aria-hidden="true" title={title}>
                  <i />
                </div>
              ) : (
                <button
                  key={side}
                  type="button"
                  className="placement-cell"
                  title={title}
                  aria-label={title}
                  aria-pressed={placement.side === side}
                  onClick={() => run(() => saveDisplay({ placement: { side } }))}
                >
                  <i />
                </button>
              ),
            )}
          </div>
          <button
            type="button"
            className="placement-custom-btn"
            aria-pressed={isCustom}
            onClick={() => run(() => saveDisplay({ placement: { side: 'custom' } }))}
          >
            自訂
          </button>
        </div>
        {isCustom ? (
          <div className="placement-detail">
            <div className="placement-xy">
              <label className="placement-input-row">
                <span>X</span>
                <NumberField
                  label="自訂 X 偏移"
                  value={placement.offset.x}
                  min={-10000}
                  max={10000}
                  unit="px"
                  onCommit={(x) => run(() => saveDisplay({ placement: { offset: { x } } }))}
                />
              </label>
              <label className="placement-input-row">
                <span>Y</span>
                <NumberField
                  label="自訂 Y 偏移"
                  value={placement.offset.y}
                  min={-10000}
                  max={10000}
                  unit="px"
                  onCommit={(y) => run(() => saveDisplay({ placement: { offset: { y } } }))}
                />
              </label>
            </div>
            <p className="placement-help">新產出左上角相對於留言位置的偏移。</p>
          </div>
        ) : (
          <div className="placement-detail">
            <div className="placement-input-row">
              <span>距離</span>
              <NumberField
                label="新產出距離"
                value={placement.gap}
                min={0}
                max={2000}
                unit="px"
                presets={GAP_PRESETS}
                onCommit={(gap) => run(() => saveDisplay({ placement: { gap } }))}
              />
            </div>
          </div>
        )}
      </Field>
      <Field name="對齊">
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
