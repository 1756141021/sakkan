import { memo } from 'react';
import { Arrow, Circle, Ellipse, Group, Line, Text } from 'react-konva';
import type { StrokeData } from '@parallel/shared';
import type { Tile } from '../geometry';
import type { Stroke } from './drawing';
import { arrowHead, naturalSize } from './geometry';

function Ink({
  id,
  data,
  width,
  height,
  font,
}: {
  id?: string;
  data: StrokeData;
  width: number;
  height: number;
  font: string;
}) {
  const points = data.points.map((p, i) => p * (i % 2 ? height : width));
  const [x, y, u = x, v = y] = points;
  const style = {
    id,
    name: id ? 'annotation' : undefined,
    stroke: data.color,
    strokeWidth: data.width,
    hitStrokeWidth: Math.max(10, data.width),
    perfectDrawEnabled: false,
  };
  if (data.tool === 'text')
    return (
      <Text
        id={id}
        name={style.name}
        x={x}
        y={y}
        text={data.text}
        fontFamily={font}
        fontSize={14}
        fontStyle={data.width > 3 ? 'bold' : 'normal'}
        fill={data.color}
        wrap="none"
      />
    );
  if (data.tool === 'ellipse')
    return (
      <Ellipse
        {...style}
        x={(x + u) / 2}
        y={(y + v) / 2}
        radiusX={Math.max(0.01, Math.abs(u - x) / 2)}
        radiusY={Math.max(0.01, Math.abs(v - y) / 2)}
      />
    );
  if (data.tool === 'arrow')
    return (
      <Arrow
        {...style}
        fill={data.color}
        points={[x, y, u, v]}
        {...arrowHead(Math.hypot(u - x, v - y), data.width)}
        lineCap="round"
        lineJoin="round"
      />
    );
  if (points.length === 2)
    return <Circle id={id} name={style.name} x={x} y={y} radius={data.width / 2} fill={data.color} />;
  return <Line {...style} points={points} tension={0.35} lineCap="round" lineJoin="round" />;
}
export const Strokes = memo(function Strokes({
  t,
  strokes,
  draft,
  font,
}: {
  t: Tile;
  strokes?: Stroke[];
  draft?: StrokeData;
  font: string;
}) {
  const size = naturalSize(t);
  return (
    <Group clipX={0} clipY={0} clipWidth={t.w} clipHeight={t.h}>
      <Group scaleX={t.w / size.width} scaleY={t.h / size.height}>
        {strokes?.map((s) => (
          <Ink key={s.id} {...s} {...size} font={font} />
        ))}
        {draft && (
          <Group listening={false}>
            <Ink data={draft} {...size} font={font} />
          </Group>
        )}
      </Group>
    </Group>
  );
});
