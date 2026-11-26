import { Group } from 'react-konva';
import { intersection, type StrokeData } from '@sakkan/shared';
import type { Drawing } from './pen/drawing';
import { visible, type View } from './geometry';
import { NoteLinks } from './AgentNote';
import { animationSlots } from './media/animated';
import { mediaKey, tileMedia, useMediaSession } from './media/session';
import { useStore } from 'zustand';
import { TileNode } from './TileNode';
import { useNoteDensity } from './NoteMarkdown';
import type { NoteMeasure } from './noteLayout';
import type { Size } from '../comments/model';
import type { CanvasSnap } from './useCanvasSnap';
import type { CanvasMovement } from './useCanvasMovement';
interface Props {
  id: string;
  view: View;
  size: Size;
  drawing: Drawing;
  selected: string | null;
  outlines: ReadonlySet<string>;
  movement: CanvasMovement;
  operating: (id: string | null) => void;
  snap: CanvasSnap;
  draft?: StrokeData;
  inking: boolean;
  measureNote: NoteMeasure;
}
export function CanvasTiles(props: Props) {
  const session = useMediaSession();
  return session && <Tiles {...props} session={session} />;
}
function Tiles({
  id,
  view,
  size,
  drawing,
  selected,
  outlines,
  movement,
  operating,
  snap,
  draft,
  inking,
  measureNote,
  session,
}: Props & { session: NonNullable<ReturnType<typeof useMediaSession>> }) {
  const density = useNoteDensity(view.scale);
  const page = useStore(session.state, (s) => s.page?.key);
  const onscreen = (t: (typeof drawing.tiles)[number]) => visible(t, view, size.width, size.height, 0);
  const animated = new Set(
    animationSlots(
      drawing.tiles
        .filter((t) => tileMedia(t) === 'animated')
        .map((t) => ({
          id: t.id,
          visible: onscreen(t),
          pixels: Math.max(t.w, t.h) * view.scale,
        })),
    ),
  );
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
        .filter((t) => page === mediaKey(t) || visible(t, view, size.width, size.height))
        .map((t) => {
          const focused = t.id === selected,
            badges = drawing.badges.get(t.id);
          return (
            <TileNode
              key={t.id}
              t={t}
              id={id}
              scale={view.scale}
              density={t.kind === 'note' ? density : undefined}
              measure={t.kind === 'note' ? measureNote : undefined}
              selected={focused}
              outlined={outlines.has(t.id)}
              movement={movement}
              agents={drawing.agents}
              operating={operating}
              snap={snap}
              badges={badges}
              mediaVisible={onscreen(t)}
              animateMedia={animated.has(t.id)}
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
