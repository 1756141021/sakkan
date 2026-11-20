import Konva from 'konva';
import type { Tile } from './geometry';
import { token } from '../ui/components';
const inset = { x: 34, y: 6, right: 10 },
  line = 16;
export function noteText(t: Tile) {
  return {
    x: inset.x,
    y: inset.y,
    width: Math.max(1, t.w - inset.x - inset.right),
    lineHeight: line / 12,
    fontSize: 12,
    text: String(t.data_json.text ?? ''),
  };
}
export function noteLayout(t: Tile) {
  const note = { ...t, w: Math.min(t.w, 220) };
  if (typeof document === 'undefined') return note;
  const text = new Konva.Text({ ...noteText(note), fontFamily: token('font-family') });
  note.h = inset.y * 2 + Math.max(line, Math.min(line * 8, text.height()));
  text.destroy();
  return note;
}
