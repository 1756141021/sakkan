import type { Background } from '@parallel/shared';
import { gridStyle } from '../ui/gridStyle';
import { useState } from 'react';
import type { View } from './geometry';
import { gridLevel, gridSpacing } from './grid';

export function DotGrid({ view, setting }: { view: View; setting: Background }) {
  const level = gridLevel(view.scale);
  const [layers, setLayers] = useState([level]);
  if (!layers.includes(level)) setLayers([...layers, level]);
  return layers.map((layer) => {
    const gap = gridSpacing(view.scale, layer);
    return (
      <div
        key={layer}
        aria-hidden="true"
        className={'dot-grid' + (layer === level ? ' active' : '')}
        style={{
          ...gridStyle(setting, gap, view),
          display: setting.grid ? undefined : 'none',
        }}
        onTransitionEnd={() => {
          if (layer !== level) setLayers((old) => old.filter((n) => n !== layer));
        }}
      />
    );
  });
}
