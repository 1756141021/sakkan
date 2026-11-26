import { afterEach, expect, it, vi } from 'vitest';
import { useSpace } from '../src/api/workspace';
import { work } from '../src/api/fixtures';
import { bindCanvasKeys } from '../src/canvas/shortcuts';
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
