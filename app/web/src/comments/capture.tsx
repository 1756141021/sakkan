import Konva from 'konva';
import { Group, Layer, Stage } from 'react-konva';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { visibleLayers, intersection, type ImageLayer, type RequestOf } from '@parallel/shared';
import { imageUrl, loadImage } from '../canvas/layerAssets';
import { NoteLinks } from '../canvas/AgentNote';
import { TileNode } from '../canvas/TileNode';
import type { Tile } from '../canvas/geometry';
import type { Drawing } from '../canvas/pen/drawing';
import { captureSource, captureSize, type Mark } from './model';
import { mediaFrame } from '../canvas/media/MediaPicture';
import { selectionMedia, type Frame } from '../canvas/media/frames';
import type { MediaSession } from '../canvas/media/session';
async function source(
  id: string,
  t: Tile,
  sx: number,
  sy: number,
  frame: Frame | undefined,
  layers: ImageLayer[] = [],
) {
  const size = captureSource(t, sx, sy),
    load = (sha: string) => loadImage(imageUrl(id, sha, size));
  const base = frame?.image ?? null;
  const overlays = await Promise.all(visibleLayers(layers).map(async (l) => [l.id, await load(l.blob_sha)] as const));
  return { captureImage: base, captureLayers: new Map(overlays), layers };
}
async function capture(
  id: string,
  mark: Mark,
  { tiles: ordered, strokes, agents, stacks }: Drawing,
  session?: MediaSession | null,
) {
  const r = mark.world_rect_json,
    { width, height } = captureSize(r, ordered);
  const sx = width / r.w,
    sy = height / r.h;
  const tiles = ordered.filter(
    (t) => intersection(t, r) || t.id === mark.item_id || strokes.get(t.id)?.some((s) => s.id === mark.item_id),
  );
  const frames = new Map<string, Pick<Frame, 'context'>>();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('無法建立選區截圖');
  const root = createRoot(document.createElement('div'));
  const batchSize = 4;
  const ref: { current: Konva.Stage | null } = { current: null };
  try {
    for (let i = 0; i < tiles.length; i += batchSize) {
      const batch = tiles.slice(i, i + batchSize);
      const imgs = await Promise.all(
        batch.map(async (t) => {
          const frame = await mediaFrame(
            { id, t, quality: captureSource(t, sx, sy), width: t.w * sx, height: t.h * sy },
            session,
          );
          if (frame?.context) frames.set(t.id, { context: frame.context });
          return source(id, t, sx, sy, frame, stacks.get(t.id));
        }),
      );
      flushSync(() =>
        root.render(
          <Stage ref={ref} width={width} height={height}>
            <Layer listening={false}>
              <Group x={-r.x * sx} y={-r.y * sy} scaleX={sx} scaleY={sy}>
                {i === 0 && <NoteLinks tiles={ordered} agents={agents} />}
                {batch.map((t, j) => (
                  <TileNode
                    key={t.id}
                    t={t}
                    agents={agents}
                    id={id}
                    scale={sx}
                    selected={false}
                    strokes={strokes.get(t.id)}
                    {...imgs[j]}
                  />
                ))}
              </Group>
            </Layer>
          </Stage>,
        ),
      );
      if (!ref.current) throw Error('無法建立選區截圖');
      const layer = ref.current.getLayers()[0];
      layer.draw();
      ctx.drawImage(layer.getNativeCanvasElement(), 0, 0, width, height);
    }
    return {
      world_rect_json: r,
      screenshot: canvas.toDataURL('image/png'),
      ...selectionMedia(tiles, frames, mark),
    };
  } finally {
    root.unmount();
  }
}
export async function captureSelections(id: string, marks: Mark[], drawing: Drawing, session?: MediaSession | null) {
  const selections: RequestOf<'createMessage'>['body']['selections'] = [];
  for (const m of marks) {
    const fields = await capture(id, m, drawing, session);
    selections.push(
      m.kind === 'element'
        ? { ...fields, kind: 'element', item_id: m.item_id! }
        : { ...fields, kind: 'area', item_id: m.item_id },
    );
  }
  return selections;
}
