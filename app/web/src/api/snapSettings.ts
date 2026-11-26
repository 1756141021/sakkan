import { api } from './client';
import { useSnapSettings, type SnapSettings } from './snapState';
import { toast } from './workspace';

// Each save replaces the entire pair. Serialize changes to different switches so neither is lost.
let pending: Promise<unknown> = Promise.resolve();
export function toggleSnap(field: keyof SnapSettings, notify = false) {
  const save = pending.then(async () => {
    const current = useSnapSettings.getState();
    const { snap } = await api('patchSettings', { body: { snap: { ...current, [field]: !current[field] } } });
    if (notify) toast(`點格吸附：${snap?.grid ? '開' : '關'}`);
    return snap;
  });
  pending = save.catch(() => {});
  return save;
}
