import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { revealFolder } from '../platform/reveal-folder.js';
import { readFileSync, existsSync } from 'node:fs';
import { imageBackground, rest, type Endpoint, type CanvasEvent } from '@parallel/shared';
import type { Catalog, WorkHandle } from '../works/catalog.js';
import { dateParts, directPath, fail } from '../works/paths.js';
import { decode, getItem, now, update, versions } from '../db/records.js';
import { latest, mutation, replay } from '../db/events.js';
import { addVersion, archiveItem, createItem, patchItem, undoRedo, uploaded } from '../db/canvas.js';
import { cover, filePath, fileRecord, putFile, Thumbnails } from '../blobs/store.js';
import { download } from '../blobs/download.js';

type Input<K extends Endpoint> = ReturnType<(typeof rest)[K]['request']['parse']>;
function register<K extends Endpoint>(
  app: FastifyInstance,
  name: K,
  handler: (input: Input<K>, reply: FastifyReply) => unknown,
  prepare?: (request: FastifyRequest) => Promise<unknown>,
) {
  const contract = rest[name];
  app.route({
    method: contract.method,
    url: contract.path,
    handler: async (req, reply) => {
      const fields: Record<string, unknown> = {};
      if (Object.keys(req.params as object).length) fields.params = req.params;
      if (Object.keys(req.query as object).length) fields.query = req.query;
      if (prepare) fields.body = await prepare(req);
      else if (req.body !== undefined) fields.body = req.body;
      if (name === 'events' && req.headers['last-event-id'] !== undefined)
        fields.headers = { 'last-event-id': req.headers['last-event-id'] };
      const input = contract.request.safeParse(fields);
      if (!input.success) fail(400, '請求欄位或格式無效');
      const value = await handler(input.data as Input<K>, reply);
      if (reply.sent) return;
      return contract.response.parse(value);
    },
  });
}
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
      `SELECT i.id,i.parent_id,i.kind,i.x,i.y,i.w,i.h,i.rotation,i.z,i.hidden,i.locked,i.owner,i.current_version_id,i.data_json,i.rev,
    CASE WHEN v.id IS NULL THEN NULL ELSE json_object('blob_sha',v.blob_sha,'mime',v.mime,'num',v.num,'width',v.width,'height',v.height) END current_version_json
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
  res.once('close', () => {
    clearInterval(heartbeat);
    h.listeners.delete(send);
    h.touched = Date.now();
  });
  for (const event of events) send(event);
}
export function routes(app: FastifyInstance, works: Catalog, thumbs: Thumbnails, reveal = revealFolder) {
  register(app, 'health', () => ({ ok: true }));
  register(app, 'listWorks', ({ query }) => works.list(query?.archived === '1'));
  register(app, 'createWork', ({ body }) => works.create(body.title, body.copy_settings_from));
  register(app, 'getWork', ({ params }) => snapshot(works.get(params.id)));
  register(app, 'patchWork', ({ params, body }) => {
    const h = works.get(params.id),
      renamed = body.title !== undefined && body.title !== h.work.title;
    if (body.background_json?.kind === 'image') fileRecord(h, body.background_json.sha);
    const before = h.folder;
    if (renamed) works.rename(h, body.title!);
    try {
      return emitWork(h, { ...body, folder: h.folder }, renamed || body.background_json !== undefined);
    } catch (error) {
      if (before !== h.folder) works.rollbackRename(h, before);
      throw error;
    }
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
    const file = await putFile(h, body, '', `背景_${dateParts(new Date()).clock}`, 'background');
    return emitWork(h, { background_json: imageBackground(file.sha) }, true);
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
  register(app, 'createItem', ({ params, body }) => createItem(works.get(params.id), body));
  register(app, 'patchItem', ({ params, body }) => patchItem(works.get(params.id), params.item_id, body));
  for (const name of ['archiveItem', 'restoreItem'] as const)
    register(app, name, ({ params }) => archiveItem(works.get(params.id), params.item_id, name === 'archiveItem'));
  register(
    app,
    'upload',
    async ({ params, body }) => {
      const h = works.get(params.id);
      h.pending++;
      try {
        const file =
          body.kind === 'url'
            ? await download(body.url)
            : { ...body, name: body.kind === 'file' ? body.name : `貼上_${dateParts(new Date()).clock}` };
        const record = await putFile(h, file.bytes, file.mime, file.name);
        thumbs.enqueue(h, record);
        return uploaded(h, record, file.name);
      } finally {
        h.pending--;
      }
    },
    uploadBody,
  );
  register(app, 'createVersion', ({ params, body }) => addVersion(works.get(params.id), params.item_id, body));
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
    register(app, name, ({ params }) => undoRedo(works.get(params.id), name === 'undo'));
  register(app, 'events', ({ params, query, headers }, reply) =>
    stream(works.get(params.id), headers?.['last-event-id'] ?? query?.after, reply),
  );
}
