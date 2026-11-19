import type Konva from 'konva';
import { remove, run, select, viewport, useSpace } from '../api/workspace';
import { zoom } from './geometry';

// M2 can extend this single entry point with a context gesture before selecting.
export function press(e: Konva.KonvaEventObject<MouseEvent>, id: string) {
  const stage = e.target.getStage();
  if (!stage) return;
  const tile = e.target.findAncestor('.tile', true);
  if (e.target.findAncestor('Transformer', true)) return;
  const button = e.evt.button;
  if (button === 2) {
    e.evt.preventDefault();
    if (tile) select(tile.id());
    return;
  }
  if (button === 1) {
    e.evt.preventDefault();
    if (tile) run(() => remove(id, tile.id()));
    return;
  }
  if (button === 0) select(tile?.id() ?? null);
}
export function wheel(e: Konva.KonvaEventObject<WheelEvent>) {
  e.evt.preventDefault();
  const stage = e.target.getStage(),
    p = stage?.getPointerPosition();
  if (p) viewport(zoom(p, useSpace.getState().view, e.evt.deltaY));
}
