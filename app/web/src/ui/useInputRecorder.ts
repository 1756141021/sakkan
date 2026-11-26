import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import type { InputBinding } from '@sakkan/shared';
import type { MouseBinding } from '../input/actions';
import { clickSequence, doubleClickTime, mouseButton, readModifiers, trackPointer } from '../input/match';

function pointerRecorder(emit: (binding: InputBinding) => void) {
  const sequence = clickSequence();
  let press: { id: number; binding: MouseBinding; track: ReturnType<typeof trackPointer> } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clearClicks = () => {
    clearTimeout(timer);
    sequence.clear();
  };
  return {
    down(e: PointerEvent, hold: string | undefined, box: HTMLDivElement) {
      const button = mouseButton(e.button);
      if (!button || press) return;
      press = {
        id: e.pointerId,
        binding: { type: 'mouse', button, gesture: 'click', ...readModifiers(e), ...(hold ? { hold } : {}) },
        track: trackPointer(e),
      };
      box.setPointerCapture(e.pointerId);
    },
    move(e: PointerEvent) {
      press?.track.move(e);
    },
    up(e: PointerEvent) {
      if (e.pointerId !== press?.id) return;
      const { binding, track } = press;
      const result = track.release(e);
      if (!result) return;
      press = undefined;
      if (result === 'drag') {
        clearClicks();
        emit({ ...binding, gesture: result });
      } else if (sequence.click(binding, 'blank', e) === 'double') {
        clearClicks();
        emit({ ...binding, gesture: 'double' });
      } else {
        clearTimeout(timer);
        timer = setTimeout(() => {
          sequence.clear();
          emit(binding);
        }, doubleClickTime);
      }
    },
    reset() {
      press = undefined;
      clearClicks();
    },
  };
}

type RecorderOptions = {
  area: RefObject<HTMLDivElement | null>;
  box: RefObject<HTMLDivElement | null>;
  cancel: (() => void) | undefined;
  close: () => void;
  emit: (binding: InputBinding) => void;
};
const modifierKeys = /^(?:Alt|Control|Meta|Shift)(?:Left|Right)$|^(?:CapsLock|NumLock|ScrollLock)$/;
const consume = (e: Event) => {
  e.preventDefault();
  e.stopImmediatePropagation();
};

const contains = (area: HTMLElement | null, e: Event) => !!area?.contains(e.target as Node);
type Listen = <K extends keyof WindowEventMap>(type: K, handle: (e: WindowEventMap[K]) => void) => void;
function bindRecordingKeys(listen: Listen, options: () => RecorderOptions, resetPointer: () => void) {
  const held = new Set<string>();
  const captured = new Set<string>();

  // Capture before the document shortcuts and canvas, even if focus has moved away from the box.
  listen('keydown', (e) => {
    const { area, box, cancel, emit } = options();
    if (!cancel && !(e.repeat && captured.has(e.code))) {
      captured.delete(e.code);
      if (e.code && !e.isComposing && !modifierKeys.test(e.code) && !e.repeat) held.add(e.code);
      return;
    }
    // While confirming a conflict, leave Tab navigation and native button activation available.
    if (
      !box.current &&
      cancel &&
      !captured.has(e.code) &&
      contains(area.current, e) &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.metaKey &&
      (e.key === 'Tab' || (!e.shiftKey && (e.key === 'Enter' || e.key === ' ')))
    ) {
      e.stopImmediatePropagation();
      return;
    }
    consume(e);
    if (e.code) captured.add(e.code);
    if (e.repeat || e.isComposing) return;
    if (e.key === 'Escape') cancel?.();
    else if (box.current && e.code && !modifierKeys.test(e.code)) {
      held.add(e.code);
      resetPointer();
      emit({ type: 'key', key: e.code, ...readModifiers(e) });
    }
  });
  listen('keyup', (e) => {
    held.delete(e.code);
    const { box, cancel } = options();
    if (captured.delete(e.code) || box.current) consume(e);
    else if (cancel) e.stopImmediatePropagation();
  });
  listen('blur', (e) => {
    if (e.target !== window) return;
    held.clear();
    captured.clear();
  });
  return () => [...held].at(-1);
}

export function bindInputRecorder(options: () => RecorderOptions) {
  const pointer = pointerRecorder((binding) => options().emit(binding));
  const presses = new Set<number>();
  let suppressClick = false;
  const controller = new AbortController();
  const listen: Listen = (type, handle) =>
    window.addEventListener(type, handle, { signal: controller.signal, capture: true, passive: false });
  const heldKey = bindRecordingKeys(listen, options, pointer.reset);
  listen('pointerdown', (e) => {
    const { box, area, cancel, close } = options();
    suppressClick = false;
    if (!cancel || !e.isPrimary) return;
    const inside = box.current && contains(box.current, e);
    if (!inside && contains(area.current, e)) return;
    consume(e);
    suppressClick = true;
    presses.add(e.pointerId);
    if (inside && box.current) pointer.down(e, heldKey(), box.current);
    else close();
  });
  listen('pointermove', (e) => {
    if (!presses.has(e.pointerId)) return;
    consume(e);
    pointer.move(e);
  });
  listen('pointerup', (e) => {
    if (!presses.delete(e.pointerId)) return;
    consume(e);
    pointer.up(e);
  });
  listen('pointercancel', (e) => {
    if (presses.delete(e.pointerId)) pointer.reset();
  });
  for (const type of ['click', 'auxclick', 'dblclick', 'contextmenu'] as const)
    listen(type, (e) => {
      if ((suppressClick && (e.detail || type === 'contextmenu')) || contains(options().box.current, e)) consume(e);
    });
  listen('wheel', (e) => {
    const { area, box, cancel, emit } = options();
    if (!cancel) return;
    if (contains(box.current, e)) {
      consume(e);
      pointer.reset();
      emit({ type: 'wheel', ...readModifiers(e) });
    } else if (!contains(area.current, e)) consume(e);
  });
  listen('blur', (e) => {
    if (e.target !== window) return;
    presses.clear();
    suppressClick = false;
    pointer.reset();
  });
  return {
    reset: pointer.reset,
    dispose() {
      controller.abort();
      pointer.reset();
    },
  };
}

export function useInputRecorder(options: RecorderOptions) {
  const current = useRef(options);
  const recorder = useRef<ReturnType<typeof bindInputRecorder>>(null);
  useLayoutEffect(() => {
    current.current = options;
  });
  useLayoutEffect(() => {
    const binding = bindInputRecorder(() => current.current);
    recorder.current = binding;
    return () => binding.dispose();
  }, []);
  return useCallback(() => recorder.current?.reset(), []);
}
