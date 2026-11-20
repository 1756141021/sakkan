import type { CSSProperties } from 'react';
import { DEFAULT_BACKGROUND } from '@parallel/shared';

export function gridStyle(grid: number = DEFAULT_BACKGROUND.grid): CSSProperties {
  return {
    '--canvas-dot': `rgba(255,255,255,${grid * 0.3})`,
    '--grid-display': grid ? 'block' : 'none',
  } as CSSProperties;
}
