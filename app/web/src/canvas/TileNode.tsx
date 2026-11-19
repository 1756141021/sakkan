import { memo, useEffect, useRef, useState } from 'react';
import Konva from 'konva';
import { Group, Rect, Image as KImage, Text } from 'react-konva';
import { asset } from '../api/client';
import { patch, run } from '../api/workspace';
import { token } from '../ui/components';
import { opacityOf, resolution, titleOf, type Tile } from './geometry';
import { Selection } from './Selection';
import type { StrokeData } from '@parallel/shared';
import type { Stroke } from './pen/drawing';
import { Strokes } from './pen/Strokes';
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
export const TileNode = memo(function TileNode({
  t,
  id,
  scale,
  selected,
  captureImage,
  strokes,
  draft,
  inking,
}: {
  t: Tile;
  id: string;
  scale: number;
  selected: boolean;
  captureImage?: HTMLImageElement | null;
  strokes?: Stroke[];
  draft?: StrokeData;
  inking?: boolean;
}) {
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
          e.cancelBubble = true;
        }}
        onDragEnd={(e) => {
          e.cancelBubble = true;
          run(() => patch(id, t.id, { x: e.target.x(), y: e.target.y(), rev: t.rev }));
        }}
      >
        <Rect
          ref={shape}
          width={t.w}
          height={t.h}
          fill={palette.placeholder}
          cornerRadius={10}
          shadowColor={palette.shadow}
          shadowBlur={50}
          shadowOffsetY={18}
          shadowOpacity={0.5}
          onTransform={() => previewResize(shape.current!, group.current!)}
          onTransformEnd={() => finishResize(id, t, shape.current!, group.current!)}
        />
        {image && <KImage listening={false} image={image} width={t.w} height={t.h} cornerRadius={10} />}
        {strokes?.length || draft ? <Strokes t={t} strokes={strokes} draft={draft} font={palette.font} /> : null}
        {t.kind === 'note' && (
          <Text
            listening={false}
            text={String(t.data_json.text ?? '備註')}
            width={t.w}
            height={t.h}
            padding={12}
            fill={palette.soft}
            fontFamily={palette.font}
            fontSize={14}
          />
        )}
        <Text
          name="caption"
          listening={false}
          x={0}
          y={t.h + 8}
          text={titleOf(t) + (v ? `  ·  v${v.num}` : '')}
          fontSize={13}
          fontFamily={palette.font}
          fill={palette.soft}
          width={Math.max(t.w, 50)}
          ellipsis
          wrap="none"
        />
      </Group>
      {selected && <Selection shape={shape} t={t} scale={scale} accent={palette.accent} white={palette.white} />}
    </>
  );
});
