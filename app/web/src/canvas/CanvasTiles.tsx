import { Group } from 'react-konva';
import { intersection, type StrokeData } from '@parallel/shared';
import type { Drawing } from './pen/drawing';
import { visible, type View } from './geometry';
import { NoteLinks } from './AgentNote';
import { TileNode } from './TileNode';
import type { Size } from '../comments/model';
interface Props {
  id: string;
  view: View;
  size: Size;
  drawing: Drawing;
  selected: string | null;
  operating: (id: string | null) => void;
  draft?: StrokeData;
  inking: boolean;
}
export function CanvasTiles({ id, view, size, drawing, selected, operating, draft, inking }: Props) {
  const rect = {
    x: -view.x / view.scale,
    y: -view.y / view.scale,
    w: size.width / view.scale,
    h: size.height / view.scale,
  };
  return (
    <Group x={view.x} y={view.y} scaleX={view.scale} scaleY={view.scale}>
      <NoteLinks tiles={drawing.tiles} agents={drawing.agents} />
      {drawing.tiles
        .filter((t) => visible(t, view, size.width, size.height))
        .map((t) => {
          const focused = t.id === selected,
            badges = drawing.badges.get(t.id);
          return (
            <TileNode
              key={t.id}
              t={t}
              id={id}
              scale={view.scale}
              selected={focused}
              agents={drawing.agents}
              operating={operating}
              badges={badges}
              selectedMark={badges?.some((m) => m.id === selected)}
              onScreen={!!badges && !!intersection(t, rect)}
              strokes={drawing.strokes.get(t.id)}
              layers={drawing.stacks.get(t.id)}
              draft={focused && inking ? draft : undefined}
              inking={focused && inking}
            />
          );
        })}
    </Group>
  );
}
