import { useEffect, useRef, type RefObject } from 'react';
import type Konva from 'konva';
import { Rect } from 'react-konva';
import { useStore } from 'zustand';
import { Camera } from 'lucide-react';
import { run } from '../../api/workspace';
import { IconButton, token } from '../../ui/components';
import type { Tile } from '../geometry';
import { mediaKey, isRaster, tileMedia, useMediaSession, type MediaSession } from './session';
import { freeze } from './sources';

export function MediaControls({
  t,
  session,
  group,
  inking,
}: {
  t: Tile;
  session: MediaSession;
  group: RefObject<Konva.Group | null>;
  inking?: boolean;
}) {
  const key = mediaKey(t),
    kind = tileMedia(t);
  useEffect(() => {
    const node = group.current;
    if (!node || !t.current_version || inking) return;
    const start = (e: Konva.KonvaEventObject<MouseEvent>) => {
      if (e.evt.button !== 0 || e.target.name() === 'media-play') return;
      if (kind === 'html' || kind === 'markdown') void session.openPage(key);
      else {
        session.closePage();
        session.state.getState().videos.get(key)?.toggle();
      }
    };
    const click = (e: Konva.KonvaEventObject<MouseEvent>) => {
      if (e.evt.button === 0 && e.target.name() === 'media-play') {
        e.cancelBubble = true;
        // A center double-click also fires two clicks on the play button.
        if (e.evt.detail > 1) return;
        session.closePage();
        session.state.getState().videos.get(key)?.toggle();
      }
    };
    node.on('dblclick.media', start);
    node.on('click.media', click);
    return () => {
      node.off('.media');
    };
  }, [group, inking, key, kind, session, t.current_version]);
  return null;
}
export function MediaFlash({ t, scale, session }: { t: Tile; scale: number; session: MediaSession }) {
  const flash = useStore(session.state, (s) => s.flash === t.id);
  const shape = useRef<Konva.Rect>(null);
  useEffect(() => {
    if (!flash || !shape.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const node = shape.current,
      start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const p = Math.min(1, (now - start) / 900);
      node.opacity((1 - p) * (0.6 + 0.4 * Math.cos(p * 2 * Math.PI)));
      if (p < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [flash]);
  return flash ? (
    <Rect
      ref={shape}
      width={t.w}
      height={t.h}
      listening={false}
      cornerRadius={10}
      stroke={token('accent')}
      strokeWidth={2 / scale}
      shadowColor={token('accent')}
      shadowBlur={4 / scale}
    />
  ) : null;
}
export function FreezeButton({ id, t }: { id: string; t: Tile }) {
  const session = useMediaSession();
  if (!session || !t.current_version || !t.current_version_id || isRaster(t)) return null;
  return <IconButton icon={Camera} label="定格成圖" onClick={() => run(() => freeze(id, t, session))} />;
}
