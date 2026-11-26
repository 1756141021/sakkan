import { useRef } from 'react';
import { AgentControls } from './HistoryMenu';
import { InputMenu } from './InputMenu';
import { useMenu } from './useMenu';
import { Image, ImagePlus } from 'lucide-react';
import { gridStyle, patternNames } from './gridStyle';
import { BACKGROUND_PATTERNS, DEFAULT_BACKGROUND, IMAGE_BACKGROUND, type Background } from '@sakkan/shared';
import { asset } from '../api/client';
import { run, useSpace } from '../api/workspace';
import {
  flushBackground,
  lastImage,
  previewBackground,
  releaseBackground,
  rememberImage,
  uploadBackground,
} from '../api/background';
import { Panel, Pill } from './components';
import { useSnapSettings } from '../api/snapState';
import { toggleSnap } from '../api/snapSettings';
import { ToggleLeft, ToggleRight } from 'lucide-react';

function SnapSwitches() {
  const snap = useSnapSettings();
  return (
    <section className="snap-switches" aria-label="對齊">
      <small>對齊</small>
      {(
        [
          ['guides', '對齊其他物件'],
          ['grid', '吸附到點格'],
        ] as const
      ).map(([field, label]) => {
        const checked = snap[field],
          Icon = checked ? ToggleRight : ToggleLeft;
        return (
          <button
            key={field}
            type="button"
            role="switch"
            aria-checked={checked}
            onClick={() => run(() => toggleSnap(field))}
          >
            {label}
            <Icon size={18} aria-hidden="true" />
          </button>
        );
      })}
    </section>
  );
}

type ImageSetting = Extract<Background, { kind: 'image' }>;
function Slider({
  name,
  value,
  min,
  max,
  step,
  change,
  percent,
}: {
  name: string;
  value: number;
  min: number;
  max: number;
  step: number;
  change: (n: number) => void;
  percent?: boolean;
}) {
  return (
    <label className="opacity">
      {name}
      <input
        type="range"
        aria-label={name}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => change(e.target.valueAsNumber)}
        onPointerUp={releaseBackground}
        onPointerCancel={releaseBackground}
        onBlur={releaseBackground}
        onKeyUp={releaseBackground}
      />
      <span>{percent ? `${Math.round(value * 100)}%` : `${value}px`}</span>
    </label>
  );
}
function ImageControls({ id, image, pick }: { id: string; image: ImageSetting; pick: () => void }) {
  return (
    <div className="image-controls">
      <button className="link" onClick={pick}>
        換一張圖
      </button>
      {(['brightness', 'blur'] as const).map((field) => {
        const brightness = field === 'brightness';
        const name = brightness ? '亮度' : '模糊';
        return (
          <Slider
            key={field}
            name={name}
            min={IMAGE_BACKGROUND[field].min}
            max={IMAGE_BACKGROUND[field].max}
            step={brightness ? 0.01 : 1}
            value={image[field]}
            percent={brightness}
            change={(n) => previewBackground(id, { ...image, [field]: n })}
          />
        );
      })}
    </div>
  );
}
function Options({
  id,
  setting,
  image,
  choose,
}: {
  id: string;
  setting: Background;
  image: ImageSetting | undefined;
  choose: (kind: Background['kind']) => void;
}) {
  return (
    <div className="background-options">
      {(
        [
          ['garden', '花草'],
          ['image', '我的圖片'],
          ['none', '無'],
        ] as const
      ).map(([kind, title]) => (
        <button key={kind} aria-pressed={setting.kind === kind} onClick={() => choose(kind)}>
          <span
            className={'preview ' + kind + (!image && kind === 'image' ? ' no-image' : '')}
            style={
              kind === 'image' && image
                ? { backgroundImage: `url("${asset('getBlob', { id, sha: image.sha })}")` }
                : kind === 'none'
                  ? gridStyle(setting, 9)
                  : undefined
            }
          >
            {kind === 'image' && !image && <ImagePlus size={14} />}
          </span>
          {title}
        </button>
      ))}
    </div>
  );
}
export function BackgroundMenu({ id, setting }: { id: string; setting: Background }) {
  return (
    <div className="view-controls">
      <InputMenu />
      <WorkViewControls key={id} id={id} setting={setting} />
    </div>
  );
}

function WorkViewControls({ id, setting }: { id: string; setting: Background }) {
  const { open, setOpen, area, button } = useMenu();
  const file = useRef<HTMLInputElement>(null);
  const zoom = useSpace((s) => Math.round(s.view.scale * 100));
  const image = setting.kind === 'image' ? setting : lastImage(id);
  const pick = () => file.current?.click();
  function choose(kind: Background['kind']) {
    if (kind === 'image' && !image) return pick();
    if (kind === setting.kind) return;
    if (setting.kind === 'image') rememberImage(id, setting);
    previewBackground(id, { ...(kind === 'image' ? image! : { kind }), grid: setting.grid, pattern: setting.pattern });
    run(flushBackground);
  }
  return (
    <>
      <AgentControls id={id} />
      <div className="background-control" ref={area}>
        <button
          ref={button}
          className="glass background-button"
          title="背景"
          aria-label="背景"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Image size={14} />
        </button>
        {open && (
          <Panel className="background-menu" aria-label="背景設定">
            <header>背景</header>
            <Options {...{ id, setting, image, choose }} />
            {setting.kind === 'image' && <ImageControls image={setting} id={id} pick={pick} />}
            <div className="image-controls">
              <div className="pattern-row">
                <span>圖案</span>
                <div>
                  {BACKGROUND_PATTERNS.map((pattern) => (
                    <button
                      key={pattern}
                      aria-label={patternNames[pattern]}
                      title={patternNames[pattern]}
                      aria-pressed={setting.pattern === pattern}
                      style={gridStyle({ ...DEFAULT_BACKGROUND, pattern }, 10)}
                      onClick={() => {
                        previewBackground(id, { ...setting, pattern });
                        run(flushBackground);
                      }}
                    />
                  ))}
                </div>
              </div>
              <Slider
                name="深淺"
                min={0}
                max={1}
                step={0.01}
                value={setting.grid}
                percent
                change={(grid) => previewBackground(id, { ...setting, grid })}
              />
            </div>
            <SnapSwitches />
          </Panel>
        )}
        <input
          hidden
          ref={file}
          type="file"
          accept="image/*"
          onChange={(e) => {
            const selected = e.target.files?.[0];
            e.target.value = '';
            if (selected) run(() => uploadBackground(id, selected));
          }}
        />
      </div>
      <Pill className="zoom">{zoom}%</Pill>
    </>
  );
}
