import { describe, expect, it } from 'vitest';
import { gridLevel, gridSpacing } from '../src/canvas/grid';

describe('adaptive dots', () => {
  it('keeps a level until its screen spacing drops below 14px', () => {
    expect(gridLevel(14 / 22)).toBe(0);
    expect(gridLevel(14 / 22 - 0.00001)).toBe(1);
    expect(gridLevel(14 / 44)).toBe(1);
    expect(gridLevel(14 / 44 - 0.00001)).toBe(2);
  });
  it('stays within 14–28px throughout zoom-out', () => {
    for (let percent = 10; percent <= 100; percent++) {
      const gap = gridSpacing(percent / 100);
      expect(gap).toBeGreaterThanOrEqual(14);
      expect(gap).toBeLessThan(28);
    }
    expect(gridSpacing(0.3)).toBeCloseTo(26.4);
    expect(gridSpacing(0.1)).toBeCloseTo(17.6);
  });
  it('preserves the base world spacing while zooming in', () => {
    expect(gridSpacing(1)).toBe(22);
    expect(gridSpacing(4)).toBe(88);
  });
});
