import { DatabaseSync } from 'node:sqlite';
import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ulid } from 'ulid';
import { DEFAULT_BACKGROUND, type CanvasEvent, type WorkSummary, type Work, agentSchema } from '@parallel/shared';
import { fileRecord, filePath } from '../blobs/store.js';
import { openDb, transaction } from '../db/schema.js';
import { getWork, insert, isBusy, now } from '../db/records.js';
import { dateParts, directPath, environment, fail, safeName } from './paths.js';

type Env = ReturnType<typeof environment>;
export class WorkHandle {
  private connection?: DatabaseSync;
  touched = Date.now();
  pending = 0;
  readonly listeners = new Set<(event: CanvasEvent) => void>();
  constructor(
    readonly root: string,
    public folder: string,
    readonly id: string,
  ) {}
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
  private timer = setInterval(() => {
    for (const h of this.handles.values()) h.expire();
  }, 30_000).unref();
  constructor(readonly env: Env) {}
  close() {
    clearInterval(this.timer);
    for (const h of this.handles.values()) h.close();
  }
  private folder(base: string, previous?: string) {
    let name = base;
    for (let i = 2; name !== previous && existsSync(join(this.env.root, name)); i++) name = `${base}_${i}`;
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
        summary = {
          ...work,
          unread_count: Number(ro.prepare('SELECT COUNT(*) n FROM threads WHERE unread=1').get()?.n),
          busy: isBusy(ro),
          has_cover: existsSync(directPath(dir, 'cover.webp')),
        };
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
        this.handles.set(summary.id, new WorkHandle(this.env.root, folder, summary.id));
      }
      if (!!summary.archived_at === archived) found.push(summary);
    }
    for (const [id, h] of this.handles)
      if (!seen.has(id)) {
        h.close();
        this.handles.delete(id);
      }
    return found.sort((a, b) => (b.opened_at ?? b.created_at).localeCompare(a.opened_at ?? a.created_at));
  }
  get(id: string) {
    if (!this.handles.has(id)) this.list();
    return this.handles.get(id) ?? fail(404, '找不到作品');
  }
  create(title?: string, source?: string) {
    const previous = source ? this.get(source) : undefined;
    const agents = previous?.agents() ?? [];
    const background = previous?.work.background_json ?? DEFAULT_BACKGROUND;
    const file = previous && background.kind === 'image' ? fileRecord(previous, background.sha) : null;
    const stamp = new Date(),
      parts = dateParts(stamp),
      time = stamp.toISOString();
    title ??= parts.title;
    const folder = this.folder(parts.prefix + safeName(title));
    const work: Work = {
      id: ulid(),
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
    const h = new WorkHandle(this.env.root, folder, work.id);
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
    return work;
  }
  rollbackRename(h: WorkHandle, folder: string) {
    h.close();
    renameSync(h.dir, directPath(this.env.root, folder));
    h.folder = folder;
  }
  rename(h: WorkHandle, title: string) {
    if (isBusy(h.db)) fail(409, '有 agent 正在做事，請稍後改名');
    const prefix = dateParts(new Date(h.work.created_at)).prefix;
    const folder = this.folder(
      (h.folder.match(/^\d{4}-\d{2}-\d{2}_\d{4}_/)?.[0] ?? prefix) + safeName(title),
      h.folder,
    );
    if (folder === h.folder) return;
    h.close();
    renameSync(h.dir, directPath(this.env.root, folder));
    h.folder = folder;
  }
}
