import { memo, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Konva from 'konva';
import { Group, Rect } from 'react-konva';
import { MediaPicture } from './media/MediaPicture';
import { mediaKey, useMediaSession } from './media/session';
import { MediaControls, MediaFlash } from './media/MediaControls';
import { patch, run, useSpace } from '../api/workspace';
import { token } from '../ui/components';
import { opacityOf, resolution, world, type Tile } from './geometry';
import type { CanvasSnap } from './useCanvasSnap';
import { Selection } from './Selection';
import { AgentBadge } from './AgentBadge';
import { TileContent } from './TileContent';
import { actorAgent } from '../api/agentView';
import { AGENT_COLORS, type Agent, type ImageLayer, type StrokeData } from '@sakkan/shared';
import type { Stroke } from './pen/drawing';
const noSubscribe = () => () => {};
const colors = () => ({
  accent: token('accent'),
  soft: token('text-soft'),
  white: token('white'),
  shadow: token('shadow-ink'),
  placeholder: token('placeholder'),
  font: token('font-family'),
});
function previewResize(s: Konva.Rect, g: Konva.Group) {
  const origin = s.getAbsolutePosition();
  s.position({ x: 0, y: 0 });
  g.setAbsolutePosition(origin);
  for (const child of g.getChildren()) {
    if (child === s) continue;
    if (child.name() === 'caption') child.y(s.height() * s.scaleY() + 8);
    else child.scale(s.scale());
  }
}
function finishResize(id: string, t: Tile, s: Konva.Rect, g: Konva.Group) {
  const w = Math.max(8, s.width() * s.scaleX()),
    h = Math.max(8, s.height() * s.scaleY());
  s.size({ width: w, height: h });
  g.getChildren().forEach((c) => c.scale({ x: 1, y: 1 }));
  run(() => patch(id, t.id, { x: g.x(), y: g.y(), w, h, rev: t.rev }));
}
interface TileProps {
  t: Tile;
  id: string;
  scale: number;
  selected: boolean;
  agents: Agent[];
  badges?: Tile[];
  onScreen?: boolean;
  selectedMark?: boolean;
  operating?: (id: string | null) => void;
  snap?: CanvasSnap;
  captureImage?: CanvasImageSource | null;
  mediaVisible?: boolean;
  animateMedia?: boolean;
  layers?: ImageLayer[];
  captureLayers?: Map<string, HTMLImageElement>;
  strokes?: Stroke[];
  draft?: StrokeData;
  inking?: boolean;
}
export const TileNode = memo(function TileNode({
  t,
  id,
  scale,
  selected,
  captureImage,
  mediaVisible = false,
  animateMedia = false,
  captureLayers,
  layers,
  agents,
  badges,
  onScreen,
  selectedMark,
  operating,
  snap,
  strokes,
  draft,
  inking,
}: TileProps) {
  const group = useRef<Konva.Group>(null),
    shape = useRef<Konva.Rect>(null),
    [palette] = useState(colors);
  const quality = resolution(t.w, scale, devicePixelRatio, selected);
  const session = useMediaSession();
  const key = mediaKey(t);
  const active = useSyncExternalStore(
    session?.state.subscribe ?? noSubscribe,
    () => session?.state.getState().page?.key === key,
  );
  const timeline = useSyncExternalStore(session?.state.subscribe ?? noSubscribe, () => {
    const video = session?.state.getState().videos.get(key);
    return !!video && (video.playing || selected);
  });
  function syncPosition() {
    const g = group.current,
      s = shape.current;
    if (!g || !s || !session || captureImage !== undefined) return;
    session.position(t.id, {
      x: g.x(),
      y: g.y(),
      w: s.width() * s.scaleX(),
      h: s.height() * s.scaleY(),
      rotation: g.rotation(),
    });
  }
  useEffect(() => {
    if (!session || captureImage !== undefined) return;
    session.position(t.id);
    return () => session.position(t.id);
  }, [captureImage, session, t.id, t.rev, t.x, t.y, t.w, t.h, t.rotation]);
  const noteAgent = t.kind === 'note' && actorAgent(t.owner, agents);
  const noteColor = noteAgent && AGENT_COLORS[noteAgent.kind];
  return (
    <>
      <Group
        ref={group}
        id={t.id}
        name="tile"
        x={t.x}
        y={t.y}
        rotation={t.rotation}
        opacity={opacityOf(t)}
        draggable={!t.locked && !inking && !active && captureImage === undefined}
        dragBoundFunc={
          snap &&
          ((at, e) => {
            const view = useSpace.getState().view;
            const box = snap.apply(t.id, { ...world(at, view), w: t.w, h: t.h, rotation: t.rotation }, e);
            return { x: box.x * view.scale + view.x, y: box.y * view.scale + view.y };
          })
        }
        onDragMove={syncPosition}
        onDragStart={(e) => {
          snap?.begin(t.id);
          operating?.(t.id);
          e.cancelBubble = true;
        }}
        onDragEnd={(e) => {
          snap?.end(t.id);
          operating?.(null);
          e.cancelBubble = true;
          syncPosition();
          run(() => patch(id, t.id, { x: e.target.x(), y: e.target.y(), rev: t.rev }));
        }}
      >
        <Rect
          ref={shape}
          width={t.w}
          height={t.h}
          fill={noteColor ? noteColor + '21' : palette.placeholder}
          stroke={noteColor ? noteColor + '73' : undefined}
          strokeWidth={1}
          cornerRadius={10}
          shadowColor={palette.shadow}
          shadowBlur={50}
          shadowOffsetY={18}
          shadowOpacity={noteColor ? 0 : 0.5}
          onTransformStart={() => operating?.(t.id)}
          onTransform={() => {
            previewResize(shape.current!, group.current!);
            syncPosition();
          }}
          onTransformEnd={() => {
            operating?.(null);
            finishResize(id, t, shape.current!, group.current!);
          }}
        />
        <TileContent
          t={t}
          picture={
            <MediaPicture {...{ id, t, quality, scale, captureImage }} visible={mediaVisible} animated={animateMedia} />
          }
          {...{ id, layers, captureLayers, quality }}
          strokes={strokes}
          draft={draft}
          noteAgent={noteAgent || undefined}
          font={palette.font}
          soft={palette.soft}
          captionOffset={timeline ? 40 / scale : 0}
        />
        {session && captureImage === undefined && <MediaFlash t={t} scale={scale} session={session} />}
        {badges?.length ? (
          <AgentBadge
            id={id}
            t={t}
            marks={badges}
            agents={agents}
            selected={selected || !!selectedMark}
            visible={!!onScreen}
            scale={scale}
          />
        ) : null}
      </Group>
      {session && captureImage === undefined && <MediaControls {...{ session, t, group, inking }} />}
      {selected && !active && (
        <Selection shape={shape} t={t} scale={scale} accent={palette.accent} white={palette.white} snap={snap} />
      )}
    </>
  );
});
