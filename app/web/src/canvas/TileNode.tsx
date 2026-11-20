import { memo, useEffect, useRef, useState } from 'react';
import Konva from 'konva';
import { Group, Rect } from 'react-konva';
import { asset } from '../api/client';
import { patch, run } from '../api/workspace';
import { token } from '../ui/components';
import { opacityOf, resolution, type Tile } from './geometry';
import { Selection } from './Selection';
import { AgentBadge } from './AgentBadge';
import { TileContent } from './TileContent';
import { actorAgent } from '../api/agentView';
import { AGENT_COLORS, type Agent, type StrokeData } from '@parallel/shared';
import type { Stroke } from './pen/drawing';
const colors = () => ({
  accent: token('accent'),
  soft: token('text-soft'),
  white: token('white'),
  shadow: token('shadow-ink'),
  placeholder: token('placeholder'),
  font: token('font-family'),
});
function useImage(url: string) {
  const [source, setSource] = useState<{ url: string; img: HTMLImageElement } | null>(null);
  useEffect(() => {
    if (!url) return;
    const img = new Image();
    img.onload = () => setSource({ url, img });
    img.src = url;
    return () => {
      img.onload = null;
    };
  }, [url]);
  return source?.url === url ? source.img : undefined;
}
function previewResize(s: Konva.Rect, g: Konva.Group) {
  const offset = s.position();
  g.position({ x: g.x() + offset.x, y: g.y() + offset.y });
  s.position({ x: 0, y: 0 });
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
  captureImage?: HTMLImageElement | null;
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
  agents,
  badges,
  onScreen,
  selectedMark,
  operating,
  strokes,
  draft,
  inking,
}: TileProps) {
  const group = useRef<Konva.Group>(null),
    shape = useRef<Konva.Rect>(null),
    [palette] = useState(colors);
  const v = t.current_version,
    quality = resolution(t.w, scale, devicePixelRatio, selected);
  const preview = useImage(
    v && captureImage === undefined
      ? asset(quality === 'original' ? 'getBlob' : 'getThumb', {
          id,
          sha: v.blob_sha,
          ...(quality === 'original' ? {} : { size: quality }),
        })
      : '',
  );
  const image = captureImage ?? preview;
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
        draggable={!t.locked && !inking && captureImage === undefined}
        onDragStart={(e) => {
          operating?.(t.id);
          e.cancelBubble = true;
        }}
        onDragEnd={(e) => {
          operating?.(null);
          e.cancelBubble = true;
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
          onTransform={() => previewResize(shape.current!, group.current!)}
          onTransformEnd={() => {
            operating?.(null);
            finishResize(id, t, shape.current!, group.current!);
          }}
        />
        <TileContent
          t={t}
          image={image}
          strokes={strokes}
          draft={draft}
          noteAgent={noteAgent || undefined}
          font={palette.font}
          soft={palette.soft}
        />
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
      {selected && <Selection shape={shape} t={t} scale={scale} accent={palette.accent} white={palette.white} />}
    </>
  );
});
