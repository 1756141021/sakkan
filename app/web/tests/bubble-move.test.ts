import type { PointerEvent } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ThreadSummary } from '@parallel/shared';
import { useBubbleDrag } from '../src/comments/useBubbleDrag';

// Exercise the hook with deterministic renders and animation frames, without a browser dependency.
const hooks = vi.hoisted(() => {
  let index = 0;
  const values: unknown[] = [],
    effects: Array<() => void> = [];
  return {
    render<T>(read: () => T) {
      index = 0;
      const result = read();
      for (const effect of effects.splice(0)) effect();
      return result;
    },
    useState<T>(initial: T | (() => T)) {
      const i = index++;
      if (!(i in values)) values[i] = typeof initial === 'function' ? (initial as () => T)() : initial;
      return [
        values[i],
        (next: T) => {
          values[i] = next;
        },
      ];
    },
    useRef<T>(current: T) {
      const i = index++;
      return (values[i] ??= { current });
    },
    useLayoutEffect(run: () => void | (() => void), deps: unknown[]) {
      const i = index++;
      const prev = values[i] as { deps: unknown[]; clean?: () => void } | undefined;
      if (!prev || deps.some((d, j) => !Object.is(d, prev.deps[j])))
        effects.push(() => {
          prev?.clean?.();
          values[i] = { deps, clean: run() };
        });
    },
  };
});
vi.mock('react', async (load) => ({ ...(await load<typeof import('react')>()), ...hooks }));
vi.mock('react-dom', () => ({ flushSync: (run: () => void) => run() }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('moves a changed anchor in world coordinates over 250ms and drags without easing', () => {
  let frame: FrameRequestCallback | undefined;
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frame = cb;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {
    frame = undefined;
  });
  vi.spyOn(performance, 'now').mockReturnValue(1000);
  let t = { anchor_x: 10, anchor_y: 20 } as ThreadSummary;
  let view = { x: 0, y: 0, scale: 1 };
  const render = () => hooks.render(() => useBubbleDrag(t, view, () => {}));
  expect(render().anchor).toEqual({ x: 10, y: 20 });
  t = { ...t, anchor_x: 110, anchor_y: 60 };
  expect(render().anchor).toEqual({ x: 10, y: 20 });
  frame!(1125);
  view = { x: 15, y: -7, scale: 2 };
  expect(render().anchor).toEqual({ x: 210, y: 103 });
  frame!(1250);
  const { anchor, handlers } = render();
  expect(anchor).toEqual({ x: 235, y: 113 });
  const pointer = (x: number, y: number) =>
    ({
      pointerId: 1,
      button: 0,
      clientX: x,
      clientY: y,
      currentTarget: { setPointerCapture() {} },
    }) as PointerEvent<HTMLButtonElement>;
  handlers.onPointerDown(pointer(240, 100));
  handlers.onPointerMove(pointer(280, 116));
  expect(render().anchor).toEqual({ x: 275, y: 129 });
});
