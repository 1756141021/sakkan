import { titleOf, type Actor, type Item } from '@parallel/shared';
import type { WorkHandle } from '../works/catalog.js';
import { fail } from '../works/paths.js';
import { getItem } from './records.js';
import { operating } from './runtime.js';

function reason(h: WorkHandle, item: Item) {
  if (item.locked) return `妹妹已鎖定「${titleOf(item)}」`;
  if (operating(h, item.id)) return `妹妹正在操作「${titleOf(item)}」`;
}
export function protectedReason(h: WorkHandle, actor: Actor, item: Item, descendants = false): string | undefined {
  if (actor === 'user') return item.locked ? '物件已鎖定，請先解鎖' : undefined;
  let member: Item = item;
  for (;;) {
    const blocked = reason(h, member);
    if (blocked) return blocked;
    if (!member.parent_id) break;
    member = getItem(h.db, h.id, member.parent_id);
  }
  if (descendants && item.kind === 'group') {
    const rows = h.db
      .prepare(
        `WITH RECURSIVE children(id) AS (SELECT id FROM items WHERE parent_id=? AND archived_at IS NULL UNION SELECT i.id FROM items i JOIN children c ON i.parent_id=c.id WHERE i.archived_at IS NULL) SELECT id FROM children`,
      )
      .all(item.id);
    for (const row of rows) {
      const blocked = reason(h, getItem(h.db, h.id, String(row.id)));
      if (blocked) return blocked;
    }
  }
}
export function requireAvailable(h: WorkHandle, actor: Actor, item: Item, descendants = false) {
  const blocked = protectedReason(h, actor, item, descendants);
  if (blocked) fail(423, blocked);
}
