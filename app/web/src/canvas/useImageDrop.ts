import { useEffect, type DragEvent, type RefObject } from 'react';
import { isMarkdownFile, isPsdFile, markdownMime, psdMime } from '@sakkan/shared';
import { run, useSpace } from '../api/workspace';
import { artworkPoint } from './artist/useCanvasInspect';
import { uploadFile } from '../api/client';
import { world, type Point } from './geometry';
const known = new Map([
  ['mp4', 'video/mp4'],
  ['webm', 'video/webm'],
  ['svg', 'image/svg+xml'],
  ['html', 'text/html'],
  ['htm', 'text/html'],
]);
export function uploadMime({ name, type }: Pick<File, 'name' | 'type'>) {
  if (isPsdFile(name, type)) return psdMime;
  if (isMarkdownFile(name, type)) return markdownMime;
  return (
    known.get(name.split('.').at(-1)?.toLowerCase() ?? '') ??
    (type.startsWith('image/') || [...known.values()].includes(type) ? type : '')
  );
}
export function useImageDrop(id: string, mouse: RefObject<Point>) {
  function place(transfer: DataTransfer | null, point: Point, clipboard: boolean) {
    const files = [...(transfer?.files ?? [])].flatMap((file) => {
      const mime = uploadMime(file);
      return !mime ? [] : [mime === file.type ? file : new File([file], file.name, { type: mime })];
    });
    if (!files.length) return false;
    const origin = world(point, useSpace.getState().view);
    run(async () => {
      for (const [index, file] of files.entries())
        await uploadFile(id, file, clipboard, { x: origin.x + 18 * index, y: origin.y + 18 * index });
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
    place(e.dataTransfer, artworkPoint(e), false);
  };
}
