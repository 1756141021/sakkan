import { afterEach, expect, it, vi } from 'vitest';
import { useSpace } from '../src/api/workspace';
import { work } from '../src/api/fixtures';
import { bindCanvasKeys } from '../src/canvas/shortcuts';
import { zoom } from '../src/canvas/geometry';
import { useCanvasPointer, wheel } from '../src/canvas/pointer';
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

const noMods = { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false };
function pointerHandlers(id: string, hit: object | null) {
  const surface = useSurface(id);
  surface.stage.current = { getIntersection: () => hit } as never;
  const handlers = useCanvasPointer(id, [], surface, vi.fn(), vi.fn());
  const target = { setPointerCapture: vi.fn(), hasPointerCapture: vi.fn() };
  const pointer = (x: number, y: number, button = 0) =>
    ({
      ...noMods,
      button,
      isPrimary: true,
      target: { closest: () => null },
      currentTarget: target,
      pointerId: 45,
      clientX: x,
      clientY: y,
      timeStamp: 0,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    }) as unknown as Parameters<typeof handlers.down>[0];
  const capturePan = (e: ReturnType<typeof pointer>) => {
    handlers.down(e);
    const captured = vi.mocked(e.stopPropagation).mock.calls.length > 0;
    if (!captured) handlers.up(e);
    return captured;
  };
  return { handlers, pointer, capturePan, target };
}
const key = (type: string) =>
  Object.assign(new Event(type, { cancelable: true }), { ...noMods, key: ' ', code: 'Space' });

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
  const tile = { id: () => 'object' };
  const { handlers, pointer, capturePan, target } = pointerHandlers(w.id, {
    findAncestor: (name: string) => (name === '.tile' ? tile : null),
  });
  const unbind = bindCanvasKeys({ action: vi.fn(), escape: vi.fn() });
  const e = pointer(70, 80);
  try {
    expect(capturePan(pointer(70, 80))).toBe(false);
    const down = key('keydown');
    document.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(capturePan(pointer(70, 80, 1))).toBe(false);
    expect(capturePan(e)).toBe(true);
    expect(e.stopPropagation).toHaveBeenCalledOnce();
    expect(target.setPointerCapture).toHaveBeenCalledWith(45);
    handlers.move(pointer(90, 45));
    expect(useSpace.getState().view).toEqual({ x: 36, y: -11, scale: 1.2 });
    expect(useSpace.getState().selected).toBe('object');
    handlers.up(pointer(90, 45));
    document.dispatchEvent(key('keyup'));
    expect(capturePan(pointer(70, 80))).toBe(false);
    document.dispatchEvent(key('keydown'));
    window.dispatchEvent(new Event('blur'));
    expect(capturePan(pointer(70, 80))).toBe(false);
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
    const document = new EventTarget();
    vi.stubGlobal('document', document);
    const unbind = bindCanvasKeys({ action: vi.fn(), escape: vi.fn() });
    const { handlers, pointer, capturePan } = pointerHandlers(w.id, null);
    try {
      const e = pointer(70, 80);
      if (how === 'space') {
        document.dispatchEvent(key('keydown'));
        expect(capturePan(e)).toBe(true);
      } else handlers.down(e);
      handlers.move(pointer(90, 45));
      const panned = useSpace.getState().view;
      expect(panned).toEqual({ x: 36, y: -11, scale: 1.2 });
      const cursor = { x: 300, y: 200 };
      wheel({
        evt: { ...noMods, preventDefault: vi.fn(), deltaY: -300 },
        target: { getStage: () => ({ getPointerPosition: () => cursor }) },
      } as never);
      const zoomed = zoom(cursor, panned, -300);
      expect(zoomed.scale).not.toBe(panned.scale);
      expect(useSpace.getState().view).toEqual(zoomed);
      handlers.move(pointer(100, 50));
      expect(useSpace.getState().view).toEqual({ ...zoomed, x: zoomed.x + 10, y: zoomed.y + 5 });
      handlers.up(pointer(100, 50));
    } finally {
      unbind();
      useSpace.setState({ scene: null, selected: null });
    }
  },
);
