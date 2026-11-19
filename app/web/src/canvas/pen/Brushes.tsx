import { useState } from 'react';
import { Brush, Circle, MoveUpRight, Type, Eye, EyeOff, Trash2 } from 'lucide-react';
import { strokeDataSchema } from '@parallel/shared';
import { IconButton, token } from '../../ui/components';
import { patch, remove, run } from '../../api/workspace';
import type { Tile } from '../geometry';
import { usePen } from './settings';

const tools = [
  ['pen', '自由畫', Brush],
  ['ellipse', '圈', Circle],
  ['arrow', '箭頭', MoveUpRight],
  ['text', '文字', Type],
] as const;
const colors = [
  ['yellow', '黃色'],
  ['red', '紅色'],
  ['white', '白色'],
] as const;
export function Brushes({ id, t }: { id: string; t: Tile }) {
  const pen = usePen(),
    stroke = t.kind === 'stroke' ? strokeDataSchema.parse(t.data_json) : null;
  const [swatches] = useState(() => colors.map(([name, label]) => ({ label, value: token(name) })));
  function change(fields: { color: string } | { width: number }) {
    if (stroke) run(() => patch(id, t.id, { rev: t.rev, data_json: { ...stroke, ...fields } }));
    else if ('color' in fields) pen.setColor(fields.color);
    else pen.setWidth(fields.width);
  }
  return (
    <div className="brushes">
      {!stroke &&
        tools.map(([tool, label, icon]) => (
          <IconButton
            key={tool}
            label={label}
            icon={icon}
            disabled={t.locked || t.hidden || !pen.show}
            title="請先顯示圖片與標註並解除鎖定"
            aria-pressed={pen.tool === tool}
            onClick={() => pen.setTool(pen.tool === tool ? null : tool)}
          />
        ))}
      <span className="swatches">
        {swatches.map(({ label, value }) => (
          <button
            key={label}
            type="button"
            disabled={t.locked}
            aria-label={label}
            title={label}
            aria-pressed={(stroke?.color ?? pen.color) === value}
            style={{ background: value }}
            onClick={() => change({ color: value })}
          />
        ))}
      </span>
      <span className="weights">
        {[3, 6].map((width) => (
          <button
            key={width}
            type="button"
            disabled={t.locked}
            aria-pressed={(stroke?.width ?? pen.width) === width}
            onClick={() => change({ width })}
          >
            {width === 3 ? '細' : '粗'}
          </button>
        ))}
      </span>
      {stroke ? (
        <IconButton icon={Trash2} className="pen-end danger" label="刪除" onClick={() => run(() => remove(id, t.id))} />
      ) : (
        <IconButton
          icon={pen.show ? Eye : EyeOff}
          className="pen-end"
          label="顯示我的標註"
          aria-pressed={pen.show}
          onClick={() => pen.visibility(!pen.show)}
        />
      )}
    </div>
  );
}
