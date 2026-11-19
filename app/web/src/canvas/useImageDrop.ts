import { useEffect, type DragEvent, type RefObject } from 'react';
import { run, upload, useSpace } from '../api/workspace';
import { world, type Point } from './geometry';
export function useImageDrop(id: string, mouse: RefObject<Point>) {
  function place(transfer: DataTransfer | null, point: Point, clipboard: boolean) {
    const files = [...(transfer?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return false;
    const origin = world(point, useSpace.getState().view);
    run(async () => {
      for (const [index, file] of files.entries())
        await upload(id, file, { x: origin.x + 18 * index, y: origin.y + 18 * index }, clipboard);
    });
    return true;
  }
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (place(e.clipboardData, mouse.current, true)) e.preventDefault();
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, [id]);
  return (e: DragEvent) => {
    e.preventDefault();
    place(e.dataTransfer, { x: e.clientX, y: e.clientY }, false);
  };
}
