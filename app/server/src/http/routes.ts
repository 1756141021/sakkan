import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { revealFolder } from '../platform/reveal-folder.js';
import { readFileSync, existsSync } from 'node:fs';
import { imageBackground, rest, type CanvasEvent } from '@parallel/shared';
import type { Catalog, WorkHandle } from '../works/catalog.js';
import { directPath, fail, localClock } from '../works/paths.js';
import { decode, getItem, now, update, versions } from '../db/records.js';
import { latest, mutation, replay } from '../db/events.js';
import { addVersion, archiveItem, createItem, patchItem, placeItem } from '../db/canvas.js';
import { listLayers } from '../db/layer-records.js';
import { changeLayer, composeLayers } from '../db/layers.js';
import { undoRedo, listHistory } from '../db/history.js';
import { putPresence, presenceConnection, markSeen } from '../db/runtime.js';
import { getSettings, saveSettings } from '../works/settings.js';
import { cover, filePath, fileRecord, putFile, Thumbnails } from '../blobs/store.js';
import { download } from '../blobs/download.js';

import { register } from './register.js';
import { discussionRoutes } from './discussion-routes.js';
import { threadSummaries } from '../db/discussion.js';
async function uploadBody(req: FastifyRequest) {
  if (!req.isMultipart()) return req.body;
  const data: Record<string, unknown> = {};
  for await (const part of req.parts()) {
    if (part.type === 'file') {
      if (data.bytes || !['file', 'bytes'].includes(part.fieldname)) fail(400, '需要一張圖片');
      data.bytes = await part.toBuffer();
      data.mime = part.mimetype;
      data.name = part.filename;
    } else if (part.fieldname === 'kind' && !('kind' in data)) data.kind = part.value;
    else fail(400, '上傳欄位無效');
  }
  data.kind ??= 'file';
  if (data.kind === 'clipboard') delete data.name;
  return data;
}
function snapshot(h: WorkHandle) {
  update(h.db, 'works', h.id, { opened_at: now() });
  const items = h.db
    .prepare(
      `SELECT i.id,i.parent_id,i.kind,i.x,i.y,i.w,i.h,i.rotation,i.z,i.hidden,i.locked,i.owner,i.new_by,i.new_at,i.current_version_id,i.data_json,i.rev,
    CASE WHEN v.id IS NULL THEN NULL ELSE json_object('blob_sha',v.blob_sha,'mime',v.mime,'num',v.num,'width',v.width,'height',v.height,'created_by',v.created_by) END current_version_json
    FROM items i LEFT JOIN versions v ON i.current_version_id=v.id WHERE i.archived_at IS NULL ORDER BY i.z,i.id`,
    )
    .all()
    .map((row) => {
      const { current_version_json, ...item } = decode(row);
      return { ...item, current_version: current_version_json };
    });
  return {
    work: h.work,
    agents: h.agents(),
    sessions: h.db.prepare('SELECT * FROM sessions').all(),
    items,
    threads: threadSummaries(h),
    layers: listLayers(h),
    seq: latest(h),
  };
}
function emitWork(h: WorkHandle, fields: Record<string, unknown>, push: boolean) {
  return mutation(h, (notify) => {
    update(h.db, 'works', h.id, { ...fields, updated_at: now(), rev: h.work.rev + 1 });
    const work = h.work;
    if (push) notify({ type: 'work.updated', payload: work });
    return work;
  });
}
function stream(h: WorkHandle, after: number | undefined, reply: FastifyReply) {
  const events = after === undefined ? [] : replay(h, after);
  const res = reply.raw;
  reply.hijack();
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.write(': connected\n\n');
  const send = (event: CanvasEvent) => {
    if (res.destroyed) return;
    if (res.writableLength > 2 * 1024 * 1024) {
      res.destroy();
      return;
    }
    res.write(`id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(rest.events.response.parse(event))}\n\n`);
  };
  const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 15_000).unref();
  h.listeners.add(send);
  presenceConnection(h);
  res.once('close', () => {
    clearInterval(heartbeat);
    h.listeners.delete(send);
    presenceConnection(h);
    h.touched = Date.now();
  });
  for (const event of events) send(event);
}
export function routes(app: FastifyInstance, works: Catalog, thumbs: Thumbnails, reveal = revealFolder) {
  discussionRoutes(app, works);
  register(app, 'getSettings', () => getSettings(works.env.platform));
  register(app, 'patchSettings', ({ body }) => saveSettings(works.env.platform, body));
  register(app, 'putPresence', ({ params, body }) => putPresence(works.get(params.id), body.item_ids));
  register(app, 'markSeen', ({ params, body }) => markSeen(works.get(params.id), body.item_ids));
  register(app, 'listHistory', ({ params, query }) => listHistory(works.get(params.id), query?.before, query?.limit));
  for (const name of ['revert', 'reapply'] as const)
    register(app, name, ({ params }) => undoRedo(works.get(params.id), 'user', name === 'revert', params.history_id));
  register(app, 'health', () => ({ ok: true }));
  register(app, 'listWorks', ({ query }) => works.list(query?.archived === '1'));
  register(app, 'createWork', ({ body }) => works.create(body.title, body.copy_settings_from));
  register(app, 'getWork', ({ params }) => snapshot(works.get(params.id)));
  register(app, 'patchWork', ({ params, body }) => {
    const h = works.get(params.id),
      renamed = body.title !== undefined && body.title !== h.work.title;
    if (body.background_json?.kind === 'image') fileRecord(h, body.background_json.sha);
    return emitWork(h, body, renamed || body.background_json !== undefined);
  });
  for (const name of ['archiveWork', 'restoreWork'] as const)
    register(app, name, ({ params }) => {
      const h = works.get(params.id),
        archive = name === 'archiveWork';
      if (archive === !!h.work.archived_at) fail(409, '作品已處於指定狀態');
      return emitWork(h, { archived_at: archive ? now() : null }, true);
    });
  register(app, 'revealWork', async ({ params }) => {
    await reveal(works.get(params.id).dir);
    return { ok: true };
  });
  register(app, 'putBackground', async ({ params, body }) => {
    const h = works.get(params.id);
    const file = await putFile(h, body, { kind: 'background', clock: localClock() });
    return emitWork(h, { background_json: imageBackground(file.sha, h.work.background_json) }, true);
  });
  register(app, 'putCover', async ({ params, body }) => {
    await cover(works.get(params.id), body);
    return { ok: true };
  });
  register(app, 'getCover', ({ params }, reply) => {
    const path = directPath(works.get(params.id).dir, 'cover.webp');
    if (!existsSync(path)) fail(404, '找不到封面');
    reply.type('image/webp');
    return readFileSync(path);
  });
  canvasRoutes(app, works, thumbs);
}
function canvasRoutes(app: FastifyInstance, works: Catalog, thumbs: Thumbnails) {
  register(app, 'patchLayer', ({ params, body }) => changeLayer(works.get(params.id), params.layer_id, body));
  register(app, 'archiveLayer', ({ params }) =>
    changeLayer(works.get(params.id), params.layer_id, { archived_at: now() }),
  );
  register(app, 'composeLayers', ({ params }) => composeLayers(works.get(params.id), params.item_id));
  register(app, 'createItem', ({ params, body }) => createItem(works.get(params.id), 'user', body));
  register(app, 'patchItem', ({ params, body }) => patchItem(works.get(params.id), 'user', params.item_id, body));
  for (const name of ['archiveItem', 'restoreItem'] as const)
    register(app, name, ({ params }) =>
      archiveItem(works.get(params.id), 'user', params.item_id, name === 'archiveItem'),
    );
  register(
    app,
    'upload',
    async ({ params, body }) => {
      const h = works.get(params.id);
      h.pending++;
      try {
        const file = body.kind === 'url' ? await download(body.url) : body;
        const name =
          'name' in file
            ? { kind: 'upload' as const, original: file.name }
            : { kind: 'paste' as const, clock: localClock() };
        const record = await putFile(h, file.bytes, name);
        thumbs.enqueue(h, record);
        const displayName = name.kind === 'paste' ? `貼上_${name.clock}` : name.original;
        return placeItem(h, 'user', record, {
          x: 0,
          title: displayName,
          sourceUrl: body.kind === 'url' ? body.url : undefined,
        });
      } finally {
        h.pending--;
      }
    },
    uploadBody,
  );
  register(
    app,
    'createVersion',
    ({ params, body }) => addVersion(works.get(params.id), 'user', params.item_id, body).version,
  );
  register(app, 'listVersions', ({ params }) => {
    const h = works.get(params.id);
    getItem(h.db, h.id, params.item_id);
    return versions(h.db, params.item_id);
  });
  register(app, 'getBlob', ({ params }, reply) => {
    const h = works.get(params.id),
      f = fileRecord(h, params.sha);
    reply.type(f.mime);
    return readFileSync(filePath(h, f));
  });
  register(app, 'getThumb', async ({ params }, reply) => {
    const h = works.get(params.id);
    reply.type('image/webp');
    return thumbs.get(h, fileRecord(h, params.sha), params.size);
  });
  for (const name of ['undo', 'redo'] as const)
    register(app, name, ({ params }) => undoRedo(works.get(params.id), 'user', name === 'undo'));
  register(app, 'events', ({ params, query, headers }, reply) =>
    stream(works.get(params.id), headers?.['last-event-id'] ?? query?.after, reply),
  );
}
