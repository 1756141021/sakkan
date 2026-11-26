import { useEffect, useRef, useState } from 'react';
export function useMenu(captureOutside = false) {
  const [open, setOpen] = useState(false),
    button = useRef<HTMLButtonElement>(null),
    area = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }
    };
    const outside = (e: PointerEvent) => {
      if (!area.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', escape, true);
    document.addEventListener('pointerdown', outside, captureOutside);
    return () => {
      document.removeEventListener('keydown', escape, true);
      document.removeEventListener('pointerdown', outside, captureOutside);
    };
  }, [open, captureOutside]);
  return { open, setOpen, button, area };
}
