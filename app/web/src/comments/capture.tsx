import Konva from 'konva';
import { Group, Layer, Stage } from 'react-konva';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { THUMB_SIZES, type RequestOf } from '@parallel/shared';
import { asset } from '../api/client';
import { TileNode } from '../canvas/TileNode';
import { visible } from '../canvas/geometry';
import type { Drawing } from '../canvas/pen/drawing';
import { captureSize, type Mark } from './model';

// A detached stage includes culled artwork and uses the same renderer as the live stage.
// Background, viewport, handles and comment overlays never enter this render tree.
async function capture(id: string, mark: Mark, { tiles: ordered, strokes }: Drawing) {
  const r = mark.world_rect_json,
    { width, height } = captureSize(r, ordered);
  const scale = width / r.w;
  const tiles = ordered.filter((t) => visible(t, { x: -r.x, y: -r.y, scale: 1 }, r.w, r.h));
  const images = new Map<string, HTMLImageElement>();
  for (const t of tiles) {
    const v = t.current_version;
    if (!v || images.has(v.blob_sha)) continue;
    const original = tiles.length === 1 && Math.max(width, height) > THUMB_SIZES[1];
    const img = new Image();
    img.src = original
      ? asset('getBlob', { id, sha: v.blob_sha })
      : asset('getThumb', { id, sha: v.blob_sha, size: THUMB_SIZES[1] });
    await img.decode();
    images.set(v.blob_sha, img);
  }
  const host = document.createElement('div'),
    root = createRoot(host);
  let stage: Konva.Stage | null = null;
  try {
    flushSync(() =>
      root.render(
        <Stage
          ref={(node) => {
            stage = node;
          }}
          width={width}
          height={height}
        >
          <Layer listening={false}>
            <Group x={-r.x * scale} y={(-r.y * height) / r.h} scaleX={scale} scaleY={height / r.h}>
              {tiles.map((t) => (
                <TileNode
                  key={t.id}
                  t={t}
                  id={id}
                  scale={scale}
                  selected={false}
                  strokes={strokes.get(t.id)}
                  captureImage={images.get(t.current_version?.blob_sha ?? '') ?? null}
                />
              ))}
            </Group>
          </Layer>
        </Stage>,
      ),
    );
    if (!stage) throw Error('無法建立選區截圖');
    return (stage as Konva.Stage).toDataURL({ x: 0, y: 0, width, height, pixelRatio: 1 });
  } finally {
    root.unmount();
  }
}
export async function captureSelections(id: string, marks: Mark[], drawing: Drawing) {
  const selections: RequestOf<'createMessage'>['body']['selections'] = [];
  for (const mark of marks) {
    const fields = { world_rect_json: mark.world_rect_json, screenshot: await capture(id, mark, drawing) };
    selections.push(
      mark.kind === 'element' ? { ...fields, kind: 'element', item_id: mark.item_id! } : { ...fields, kind: 'area' },
    );
  }
  return selections;
}
