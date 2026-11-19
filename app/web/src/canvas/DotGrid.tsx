import { useState } from 'react';
import type { View } from './geometry';
import { gridLevel, gridSpacing } from './grid';

export function DotGrid({ view }: { view: View }) {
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
          backgroundSize: `${gap}px ${gap}px`,
          backgroundPosition: `${view.x - gap / 2}px ${view.y - gap / 2}px`,
        }}
        onTransitionEnd={() => {
          if (layer !== level) setLayers((old) => old.filter((n) => n !== layer));
        }}
      />
    );
  });
}
