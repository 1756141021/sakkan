import {
  ArrowDown,
  ArrowUp,
  Brush,
  Circle,
  Copy,
  Crop,
  Eye,
  EyeOff,
  Lock,
  MoveUpRight,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import { IconButton } from '../ui/components';
import { remove, run } from '../api/workspace';
import type { Scene, Tile } from './geometry';
import { duplicate, step, update } from './actions';
export function EditorTools({ scene, t }: { scene: Scene; t: Tile }) {
  return (
    <div className="tools">
      <IconButton
        icon={ArrowUp}
        label="上移一層"
        disabled={t.locked}
        title="已鎖定"
        onClick={() => run(() => step(scene, t, 1))}
      />
      <IconButton
        icon={ArrowDown}
        label="下移一層"
        disabled={t.locked}
        title="已鎖定"
        onClick={() => run(() => step(scene, t, -1))}
      />
      <IconButton
        icon={t.hidden ? EyeOff : Eye}
        label={t.hidden ? '顯示' : '隱藏'}
        onClick={() => run(() => update(scene, t, { hidden: !t.hidden }))}
      />
      <IconButton
        icon={t.locked ? Lock : Unlock}
        label={t.locked ? '解除鎖定' : '鎖定'}
        onClick={() => run(() => update(scene, t, { locked: !t.locked }))}
      />
      <IconButton icon={Crop} label="裁切" disabled />
      <IconButton icon={Copy} label="複製" onClick={() => run(() => duplicate(scene, t))} />
      <IconButton
        icon={Trash2}
        className="danger"
        label="刪除"
        onClick={() => run(() => remove(scene.work.id, t.id))}
      />
    </div>
  );
}
export function Brushes() {
  return (
    <div className="brushes">
      {(
        [
          ['自由畫', Brush],
          ['圈', Circle],
          ['箭頭', MoveUpRight],
          ['文字', Type],
        ] as const
      ).map(([label, icon]) => (
        <IconButton key={label} label={label} icon={icon} disabled />
      ))}
      <span className="swatches" title="下一階段">
        {['yellow', 'red', 'white'].map((c) => (
          <button key={c} disabled aria-label="筆色" style={{ background: `var(--${c})` }} />
        ))}
      </span>
      <span title="下一階段" className="weights">
        <button disabled>細</button>
        <button disabled>粗</button>
      </span>
    </div>
  );
}
