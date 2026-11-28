import { useDisplay } from '../api/agentView';

// DOM layout uses unzoomed CSS pixels; canvas geometry and pointer events use screen pixels.
export const useUiScale = () => useDisplay((s) => s.ui_scale / 100);
export const layoutSize = (s: { width: number; height: number }, zoom: number) => ({
  width: s.width / zoom,
  height: s.height / zoom,
});
export const layoutPoint = (p: { x: number; y: number }, zoom: number) => ({ x: p.x / zoom, y: p.y / zoom });
export const layoutRect = (r: { x: number; y: number; w: number; h: number }, zoom: number) => ({
  ...layoutPoint(r, zoom),
  w: r.w / zoom,
  h: r.h / zoom,
});
