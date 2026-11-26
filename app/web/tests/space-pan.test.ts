import { afterEach, expect, it, vi } from 'vitest';
import { useSpace } from '../src/api/workspace';
import { work } from '../src/api/fixtures';
import { bindCanvasKeys } from '../src/canvas/shortcuts';
import { zoom } from '../src/canvas/geometry';
import { wheel } from '../src/canvas/pointer';
import { useSurface } from '../src/canvas/useSurface';

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useCallback: <T>(callback: T) => callback,
  useEffect: () => {},
  useLayoutEffect: () => {},
  useRef: <T>(current: T) => ({ current }),
  useState: <T>(value: T | (() => T)) => [typeof value === 'function' ? (value as () => T)() : value, vi.fn()],
}));
vi.mock('../src/canvas/useImageDrop', () => ({ useImageDrop: () => vi.fn() }));
vi.mock('../src/canvas/cover', () => ({ captureCover: vi.fn() }));

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('uses space-left-drag over an object for panning, then restores the tool on release or blur', () => {
  vi.useFakeTimers();
  const window = Object.assign(new EventTarget(), { innerWidth: 900, innerHeight: 600 });
  const document = new EventTarget();
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', document);
  vi.stubGlobal('navigator', { platform: 'Win32' });
  const w = work('暫時平移');
  useSpace.setState({
    selected: 'object',
    view: { x: 16, y: 24, scale: 1.2 },
    scene: { work: w, items: [], agents: [], sessions: [], layers: [], threads: [], permissions: [], seq: 0 },
  });
  const surface = useSurface(w.id, false);
  let held = false;
  const unbind = bindCanvasKeys({
    space: (value) => {
      held = value;
    },
    action: vi.fn(),
    escape: vi.fn(),
  });
  const key = (type: string) =>
    Object.assign(new Event(type, { cancelable: true }), {
      key: ' ',
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    });
  const target = { setPointerCapture: vi.fn() };
  const tile = { name: 'tile' };
  const pointer = (x: number, y: number, button = 0) =>
    ({
      button,
      target: tile,
      currentTarget: target,
      pointerId: 45,
      clientX: x,
      clientY: y,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    }) as unknown as Parameters<typeof surface.capturePan>[0];
  const e = pointer(70, 80);
  try {
    expect(surface.capturePan(e, held)).toBe(false);
    const down = key('keydown');
    document.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(surface.capturePan(pointer(70, 80, 1), held)).toBe(false);
    expect(surface.capturePan(e, held)).toBe(true);
    expect(e.stopPropagation).toHaveBeenCalledOnce();
    expect(target.setPointerCapture).toHaveBeenCalledWith(45);
    surface.move(pointer(90, 45));
    expect(useSpace.getState().view).toEqual({ x: 36, y: -11, scale: 1.2 });
    expect(useSpace.getState().selected).toBe('object');
    surface.end();
    document.dispatchEvent(key('keyup'));
    expect(surface.capturePan(e, held)).toBe(false);
    document.dispatchEvent(key('keydown'));
    window.dispatchEvent(new Event('blur'));
    expect(surface.capturePan(e, held)).toBe(false);
  } finally {
    unbind();
    useSpace.setState({ scene: null, selected: null });
  }
});

it.for(['space', 'left'] as const)(
  'keeps a wheel zoom made during a %s-drag pan and continues from the zoomed view',
  (how) => {
    vi.stubGlobal('window', Object.assign(new EventTarget(), { innerWidth: 900, innerHeight: 600 }));
    const w = work('平移途中縮放');
    const start = { x: 16, y: 24, scale: 1.2 };
    useSpace.setState({
      selected: null,
      view: start,
      scene: { work: w, items: [], agents: [], sessions: [], layers: [], threads: [], permissions: [], seq: 0 },
    });
    const surface = useSurface(w.id, how === 'space');
    const capture = { setPointerCapture: vi.fn() };
    const stage = { findAncestor: () => null };
    surface.stage.current = stage as never;
    const pointer = (x: number, y: number) => ({ pointerId: 7, clientX: x, clientY: y });
    try {
      if (how === 'space') {
        const e = {
          ...pointer(70, 80),
          button: 0,
          currentTarget: capture,
          preventDefault: vi.fn(),
          stopPropagation: vi.fn(),
        };
        expect(surface.capturePan(e as never, true)).toBe(true);
      } else {
        surface.down({ target: stage, evt: { ...pointer(70, 80), button: 0, target: capture } } as never);
      }
      surface.move(pointer(90, 45) as never);
      const panned = useSpace.getState().view;
      expect(panned).toEqual({ x: 36, y: -11, scale: 1.2 });
      const cursor = { x: 300, y: 200 };
      wheel({
        evt: { preventDefault: vi.fn(), deltaY: -300 },
        target: { getStage: () => ({ getPointerPosition: () => cursor }) },
      } as never);
      const zoomed = zoom(cursor, panned, -300);
      expect(zoomed.scale).not.toBe(panned.scale);
      expect(useSpace.getState().view).toEqual(zoomed);
      surface.move(pointer(100, 50) as never);
      expect(useSpace.getState().view).toEqual({ ...zoomed, x: zoomed.x + 10, y: zoomed.y + 5 });
      surface.end(7);
    } finally {
      useSpace.setState({ scene: null, selected: null });
    }
  },
);
