import { ArrowDown, ArrowUp, Copy, Crop, Eye, EyeOff, Lock, Trash2, Unlock } from 'lucide-react';
import { IconButton } from '../ui/components';
import { remove, run } from '../api/workspace';
import type { Scene, Tile } from './geometry';
import { duplicate, step, update } from './actions';
import { FreezeButton } from './media/MediaControls';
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
      <FreezeButton id={scene.work.id} t={t} />
      <IconButton
        icon={Trash2}
        className="danger"
        label="刪除"
        onClick={() => run(() => remove(scene.work.id, t.id))}
      />
    </div>
  );
}
