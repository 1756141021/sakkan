import { useLayoutEffect, useRef } from 'react';
import { itemToWorld, type Selection } from '@parallel/shared';
import type { Tile, View } from '../canvas/geometry';
import { useTilePosition, type TilePosition } from '../canvas/media/session';
import { screenRect, type Rect } from './model';

export function MarkBox({
  n,
  r,
  view,
  mode,
  rotation,
}: {
  n: number;
  r: Rect;
  view: View;
  mode: string;
  rotation?: number;
}) {
  const b = screenRect(r, view),
    pad = mode === 'element' ? 4 : 0;
  return (
    <div
      className={'comment-mark ' + mode}
      style={{
        left: b.x - pad,
        top: b.y - pad,
        width: b.w + 2 * pad,
        height: b.h + 2 * pad,
        ...(rotation ? { transformOrigin: 'top left', transform: `rotate(${rotation}deg)` } : {}),
      }}
    >
      <b>#{n}</b>
    </div>
  );
}

export function SelectionMark({
  n,
  selection,
  tile,
  archived,
  view,
}: {
  n: number;
  selection: Selection;
  tile?: Tile;
  archived?: TilePosition;
  view: View;
}) {
  const live = useTilePosition(tile);
  const last = useRef(tile);
  useLayoutEffect(() => {
    if (tile) last.current = tile;
  }, [tile]);
  const position = live ?? archived ?? last.current;
  const norm = selection.norm_rect_json;
  let rect = selection.world_rect_json,
    rotation: number | undefined;
  if (position && selection.kind === 'element') {
    rect = { x: position.x, y: position.y, w: position.w, h: position.h };
    rotation = position.rotation;
  } else if (position && norm && selection.kind === 'area') {
    rect = {
      ...itemToWorld(position, { u: norm.x, v: norm.y }),
      w: norm.w * position.w,
      h: norm.h * position.h,
    };
    rotation = position.rotation;
  }
  return <MarkBox n={n} r={rect} view={view} mode="history-mark" rotation={rotation} />;
}
