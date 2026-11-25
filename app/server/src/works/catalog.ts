import { DatabaseSync } from 'node:sqlite';
import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ulid } from 'ulid';
import { DEFAULT_BACKGROUND, type CanvasEvent, type WorkSummary, type Work, agentSchema } from '@parallel/shared';
import { fileRecord, filePath } from '../blobs/store.js';
import { openDb, transaction } from '../db/schema.js';
import { agentBusy } from '../db/runtime.js';
import { getWork, insert, isBusy, now } from '../db/records.js';
import { directPath, diskName, environment, fail } from './paths.js';

type Env = ReturnType<typeof environment>;
type WorkListener = (h: WorkHandle, event: CanvasEvent) => void;
type SummaryFlags = Pick<WorkSummary, 'unread_count' | 'busy' | 'asking'>;
function flags(db: DatabaseSync, active: boolean, readOnly = false): SummaryFlags {
  // Read-only catalog scans must also accept older work folders that have not yet been opened.
  const hasPermissions = !readOnly || db.prepare("SELECT 1 FROM sqlite_schema WHERE name='permission_requests'").get();
  return {
    unread_count: Number(db.prepare('SELECT COUNT(*) n FROM threads WHERE unread=1').get()?.n),
    busy: isBusy(db) || active,
    asking: !!hasPermissions && !!db.prepare("SELECT 1 FROM permission_requests WHERE status='pending' LIMIT 1").get(),
  };
}
function summarize(work: Work, dir: string, summary: SummaryFlags): WorkSummary {
  return { ...work, ...summary, has_cover: existsSync(directPath(dir, 'cover.webp')) };
}
const summaryEvents = new Set<CanvasEvent['type']>([
  'session.updated',
  'agent.status',
  'thread.updated',
  'permission.created',
  'permission.updated',
]);
export class WorkHandle {
  private connection?: DatabaseSync;
  touched = Date.now();
  pending = 0;
  readonly listeners = new Set<(event: CanvasEvent) => void>();
  private readonly observers = new Set<(event: CanvasEvent) => void>();
  constructor(
    readonly root: string,
    readonly folder: string,
    readonly id: string,
    private readonly publish?: WorkListener,
  ) {}
  observe(listener: (event: CanvasEvent) => void) {
    this.observers.add(listener);
    return () => this.observers.delete(listener);
  }
  emit(event: CanvasEvent) {
    for (const listener of this.observers) listener(event);
    this.publish?.(this, event);
    for (const send of this.listeners) send(event);
  }
  get dir() {
    return directPath(this.root, this.folder);
  }
  get db() {
    this.touched = Date.now();
    return (this.connection ??= openDb(directPath(this.dir, 'work.db')));
  }
  get work() {
    return getWork(this.db, this.folder);
  }
  agents() {
    return this.db
      .prepare('SELECT * FROM agents')
      .all()
      .map((row) => agentSchema.parse({ ...row, work_id: this.id }));
  }
  expire() {
    if (
      this.connection &&
      !this.pending &&
      !this.listeners.size &&
      Date.now() - this.touched >= 300_000 &&
      !isBusy(this.connection)
    )
      this.close();
  }
  close() {
    const db = this.connection;
    if (!db) return;
    try {
      db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
    } finally {
      db.close();
      this.connection = undefined;
    }
  }
}
export class Catalog {
  private readonly handles = new Map<string, WorkHandle>();
  private readonly listeners = new Set<WorkListener>();
  private readonly summaryListeners = new Set<(summary: WorkSummary) => void>();
  private readonly summaryFlags = new Map<string, SummaryFlags>();
  private summaryTimers = new Map<string, NodeJS.Timeout>();
  private timer = setInterval(() => {
    for (const h of this.handles.values()) h.expire();
  }, 30_000).unref();
  constructor(readonly env: Env) {}
  close() {
    clearInterval(this.timer);
    this.listeners.clear();
    this.summaryListeners.clear();
    for (const timer of this.summaryTimers.values()) clearTimeout(timer);
    this.summaryTimers.clear();
    for (const h of this.handles.values()) h.close();
  }
  subscribe(listener: WorkListener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  subscribeSummaries(listener: (summary: WorkSummary) => void) {
    this.summaryListeners.add(listener);
    return () => {
      this.summaryListeners.delete(listener);
    };
  }
  workHandles() {
    this.list();
    return this.handles.values();
  }
  private handle(folder: string, id: string) {
    return new WorkHandle(this.env.root, folder, id, (h, event) => {
      for (const listener of this.listeners) listener(h, event);
      if (summaryEvents.has(event.type)) this.scheduleSummary(h);
    });
  }
  private scheduleSummary(h: WorkHandle) {
    const before = this.summaryFlags.get(h.id);
    const next = flags(h.db, agentBusy(h));
    if (before?.busy === next.busy && before.unread_count === next.unread_count && before.asking === next.asking)
      return;
    this.summaryFlags.set(h.id, next);
    if (!this.summaryListeners.size || this.summaryTimers.has(h.id)) return;
    this.summaryTimers.set(
      h.id,
      setTimeout(() => {
        this.summaryTimers.delete(h.id);
        if (!this.summaryListeners.size || this.handles.get(h.id) !== h) return;
        const summary = summarize(h.work, h.dir, this.summaryFlags.get(h.id)!);
        for (const listener of this.summaryListeners) listener(summary);
      }, 200).unref(),
    );
  }
  private folder(created: Date, id: string) {
    const input = { kind: 'work' as const, created, id };
    let name = diskName(input);
    for (let i = 2; existsSync(join(this.env.root, name)); i++) name = diskName(input, i);
    return name;
  }
  list(archived = false) {
    const found: WorkSummary[] = [],
      seen = new Set<string>();
    const folders = readdirSync(this.env.root, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name !== '.parallel')
      .map((e) => e.name)
      .sort();
    // Preserve the identity of already known folders when a copy sorts before its original.
    const known = new Set([...this.handles.values()].map((h) => h.folder));
    folders.sort((a, b) => Number(known.has(b)) - Number(known.has(a)));
    for (const folder of folders) {
      const dir = directPath(this.env.root, folder),
        path = directPath(dir, 'work.db');
      if (!existsSync(path)) continue;
      const ro = new DatabaseSync(path, { readOnly: true });
      let summary: WorkSummary;
      try {
        ro.exec('PRAGMA trusted_schema=OFF');
        const work = getWork(ro, folder);
        summary = summarize(work, dir, flags(ro, false, true));
      } finally {
        ro.close();
      }
      if (seen.has(summary.id)) {
        const db = openDb(path);
        try {
          summary.id = ulid();
          summary.rev++;
          summary.updated_at = now();
          db.prepare('UPDATE works SET id=?,folder=?,rev=?,updated_at=?').run(
            summary.id,
            folder,
            summary.rev,
            summary.updated_at,
          );
        } finally {
          db.close();
        }
      }
      seen.add(summary.id);
      const existing = this.handles.get(summary.id);
      if (!existing || existing.folder !== folder) {
        existing?.close();
        this.handles.set(summary.id, this.handle(folder, summary.id));
      }
      summary.busy ||= agentBusy(this.handles.get(summary.id)!);
      this.summaryFlags.set(summary.id, {
        unread_count: summary.unread_count,
        busy: summary.busy,
        asking: summary.asking,
      });
      if (!!summary.archived_at === archived) found.push(summary);
    }
    for (const [id, h] of this.handles)
      if (!seen.has(id)) {
        h.close();
        this.handles.delete(id);
        this.summaryFlags.delete(id);
        clearTimeout(this.summaryTimers.get(id));
        this.summaryTimers.delete(id);
      }
    return found.sort((a, b) => (b.opened_at ?? b.created_at).localeCompare(a.opened_at ?? a.created_at));
  }
  get(id: string) {
    if (!this.handles.has(id)) this.list();
    return this.handles.get(id) ?? fail(404, '找不到作品');
  }
  create(title = '未命名', source?: string) {
    const previous = source ? this.get(source) : undefined;
    const agents = previous?.agents() ?? [];
    const background = previous?.work.background_json ?? DEFAULT_BACKGROUND;
    const file = previous && background.kind === 'image' ? fileRecord(previous, background.sha) : null;
    const stamp = new Date();
    const time = stamp.toISOString();
    const id = ulid();
    const folder = this.folder(stamp, id);
    const work: Work = {
      id,
      title,
      folder,
      created_at: time,
      updated_at: time,
      opened_at: time,
      archived_at: null,
      rev: 1,
      viewport_json: null,
      background_json: background,
    };
    const h = this.handle(folder, work.id);
    mkdirSync(h.dir);
    try {
      mkdirSync(join(h.dir, 'images'));
      // A deduplicated background may already be stored as a selection screenshot.
      if (file?.rel_path.split(/[\\/]/)[0] === 'selections') mkdirSync(directPath(h.dir, 'selections'));
      transaction(h.db, () => {
        if (file && previous) {
          copyFileSync(filePath(previous, file), filePath(h, file), constants.COPYFILE_EXCL);
          insert(h.db, 'files', file);
        }
        insert(h.db, 'works', work);
        for (const a of agents) insert(h.db, 'agents', { ...a, id: ulid(), created_at: time });
      });
    } catch (error) {
      h.close();
      // The directory was exclusively created by this operation and has never been published.
      rmSync(h.dir, { recursive: true });
      throw error;
    }
    this.handles.set(h.id, h);
    this.summaryFlags.set(h.id, { unread_count: 0, busy: false, asking: false });
    return work;
  }
}
