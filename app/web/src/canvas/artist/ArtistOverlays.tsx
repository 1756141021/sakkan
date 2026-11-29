import { useEffect, useLayoutEffect, type RefObject } from 'react';
import type Konva from 'konva';
import type { Scene } from '../geometry';
import type { Size } from '../../comments/model';
import { useSpace } from '../../api/workspace';
import { CanvasInspectBanner } from './CanvasInspectBanner';
import { CropOverlay } from './CropOverlay';
import { Eyedropper } from './Eyedropper';
import { SoftMaskToolbar } from './SoftMaskToolbar';
import { SpotlightSearch } from './SpotlightSearch';
import { canCrop, finishTool, resetArtist, useArtistTools } from './useArtistTools';
import { useCanvasInspect } from './useCanvasInspect';
import './artist.css';

export function ArtistOverlays({
  scene,
  size,
  stage,
}: {
  scene: Scene;
  size: Size;
  stage: RefObject<Konva.Stage | null>;
}) {
  const tool = useArtistTools((s) => s.tool),
    work = scene.work.id,
    selected = useSpace((s) => s.selected);
  const t = tool && 'id' in tool && tool.id === selected ? scene.items.find((t) => t.id === selected) : undefined;
  useLayoutEffect(
    () => () => {
      resetArtist();
      useCanvasInspect.getState().reset();
    },
    [work],
  );
  useEffect(() => {
    if (!tool) return;
    if ('id' in tool && (!t || (tool.kind === 'mask' ? t.locked || !t.current_version : !canCrop(t)))) {
      finishTool();
      return;
    }
    if (tool.kind === 'search') return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing && !document.querySelector('dialog:modal')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        finishTool();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [tool, t]);
  return (
    <>
      <CanvasInspectBanner />
      {tool?.kind === 'mask' && t && <SoftMaskToolbar key={t.id} {...{ t, work }} />}
      {tool?.kind === 'crop' && t && <CropOverlay key={t.id} {...{ t, work, size }} />}
      <Eyedropper {...{ stage, work }} />
      <SpotlightSearch scene={scene} />
    </>
  );
}
