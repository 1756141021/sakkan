import type { Tile } from './geometry';

export const agentLineHeight = 16;
export const agentTextMaxHeight = agentLineHeight * 8;
export const agentNoteWidth = 220;

export function noteBox(t: Tile, agent: boolean) {
  const x = agent ? 34 : 12;
  const y = agent ? 6 : 12;
  return {
    x,
    y,
    width: Math.max(1, (agent ? Math.min(agentNoteWidth, t.w) : t.w) - x - (agent ? 10 : 12)),
    text: String(t.data_json.text ?? (agent ? '' : '備註')),
    maxHeight: agent ? agentTextMaxHeight : Math.max(0, t.h - 2 * y),
    agent,
  };
}
export type NoteBox = ReturnType<typeof noteBox>;
export const noteContentKey = (note: NoteBox) => JSON.stringify([note.text, note.width, note.agent, note.maxHeight]);
export type NoteMeasure = (id: string, key: string, height: number) => void;
export type NoteMeasurements = ReadonlyMap<string, { key: string; height: number }>;

export function noteLayout(t: Tile, measuredHeight = agentTextMaxHeight): Tile {
  const { y } = noteBox(t, true);
  return {
    ...t,
    w: Math.min(t.w, agentNoteWidth),
    h: 2 * y + Math.max(agentLineHeight, Math.min(agentTextMaxHeight, measuredHeight)),
  };
}
