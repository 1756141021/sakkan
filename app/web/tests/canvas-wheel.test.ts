import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { work } from '../src/api/fixtures';
import { useSpace } from '../src/api/workspace';
import { zoom } from '../src/canvas/geometry';
import { wheel } from '../src/canvas/pointer';
import { modifiers } from '../src/input/actions';
import { loadInputs, useInputs } from '../src/input/store';

const at = { x: 140, y: 80 };
const start = { x: 15, y: -25, scale: 1.5 };
const plain = { type: 'wheel', ...modifiers } as const;
const pinch = { ...plain, ctrl: true };

function dispatchWheel(fields: Partial<WheelEvent> = {}, position: typeof at | null = at) {
  const evt = Object.assign(new Event('wheel', { cancelable: true }), {
    deltaX: 0,
    deltaY: -80,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ...fields,
  });
  wheel({ evt, target: { getStage: () => ({ getPointerPosition: () => position }) } } as unknown as Parameters<
    typeof wheel
  >[0]);
  return evt;
}

beforeEach(() => {
  vi.useFakeTimers();
  const w = work('滾輪測試');
  useSpace.setState({
    scene: { work: w, items: [], agents: [], sessions: [], layers: [], threads: [], permissions: [], seq: 0 },
    view: start,
  });
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  useSpace.setState({ scene: null });
  loadInputs();
});

it.each(['Win32', 'MacIntel'])('zooms around the pointer for plain and Ctrl+wheel by default on %s', (platform) => {
  vi.stubGlobal('navigator', { platform });
  loadInputs();
  expect(useInputs.getState().bindings.wheelZoom).toEqual([plain, pinch]);
  for (const ctrlKey of [false, true]) {
    useSpace.setState({ view: start });
    expect(dispatchWheel({ ctrlKey }).defaultPrevented).toBe(true);
    expect(useSpace.getState().view).toEqual(zoom(at, start, -80));
  }
});

it('cancels unbound canvas wheels and wheels without a pointer position without changing the view', () => {
  loadInputs({ wheelZoom: [] });
  expect(dispatchWheel({ ctrlKey: true }).defaultPrevented).toBe(true);
  expect(dispatchWheel().defaultPrevented).toBe(true);
  expect(useSpace.getState().view).toBe(start);
  loadInputs();
  expect(dispatchWheel({ ctrlKey: true }, null).defaultPrevented).toBe(true);
  expect(useSpace.getState().view).toBe(start);
});

it('scrolls on plain wheel and zooms on Ctrl+wheel when those bindings are customized', () => {
  loadInputs({ wheelZoom: [pinch], scrollVertical: [plain] });
  expect(dispatchWheel({ deltaX: 90, deltaY: 40 }).defaultPrevented).toBe(true);
  const scrolled = { ...start, y: start.y - 40 };
  expect(useSpace.getState().view).toEqual(scrolled);
  expect(dispatchWheel({ ctrlKey: true }).defaultPrevented).toBe(true);
  expect(useSpace.getState().view).toEqual(zoom(at, scrolled, -80));
});
