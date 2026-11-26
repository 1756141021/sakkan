import { rmSync } from 'node:fs';
import { Readable } from 'node:stream';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { rest, multipartMediaFields, isMarkdownFile, markdownMime } from '@sakkan/shared';
import { stageUpload, putFile, type Thumbnails, type MediaSource } from '../blobs/store.js';
import { download } from '../blobs/download.js';
import { maxVideoBytes } from '../blobs/media.js';
import { placeItem } from '../db/canvas.js';
import { fail, localClock, type ImageName } from '../works/paths.js';
import type { Catalog, WorkHandle } from '../works/catalog.js';
async function multipart(req: FastifyRequest, h: WorkHandle) {
  let staged: Awaited<ReturnType<typeof stageUpload>> | undefined;
  const data: Record<string, unknown> = {};
  try {
    for await (const part of req.parts({ limits: { fileSize: maxVideoBytes + 1, files: 1, fields: 3, parts: 5 } })) {
      if (part.type === 'file') {
        if (staged || !['file', 'bytes'].includes(part.fieldname)) fail(400, '上傳欄位無效');
        const markdown = isMarkdownFile(part.filename ?? '', part.mimetype);
        staged = await stageUpload(h, part.file, markdown);
        if (part.file.truncated) fail(413, '媒體太大');
        data.mime = markdown ? markdownMime : part.mimetype;
        data.name = part.filename;
      } else if (['kind', 'source_version_id', 'at_sec'].includes(part.fieldname) && !(part.fieldname in data)) {
        data[part.fieldname] = part.fieldname === 'at_sec' && part.value !== '' ? Number(part.value) : part.value;
      } else fail(400, '上傳欄位無效');
    }
    data.kind ??= 'file';
    if (data.kind === 'clipboard') delete data.name;
    const fields = multipartMediaFields.safeParse(data);
    if (!fields.success || !staged || (!staged.bytes && fields.data.mime !== markdownMime)) fail(400, '上傳欄位無效');
    return {
      body: fields.data,
      source: {
        staged,
        mime: fields.data.mime,
        filename: fields.data.kind === 'file' ? fields.data.name : fields.data.mime === 'text/html' ? 'index.html' : '',
      },
    };
  } catch (e) {
    if (staged) rmSync(staged.path, { force: true });
    throw e;
  }
}
async function readUpload(req: FastifyRequest, h: WorkHandle) {
  if (req.isMultipart()) return multipart(req, h);
  const checked = rest.upload.request.safeParse({ params: { id: h.id }, body: req.body });
  if (!checked.success) fail(400, '上傳欄位無效');
  const body = checked.data.body;
  if (body.kind === 'url') {
    const { name, stream, mime } = await download(body.url);
    return { body, source: { stream, filename: name, mime } };
  }
  return {
    body,
    source: {
      stream: Readable.from([body.bytes]),
      mime: body.mime,
      filename: body.kind === 'file' ? body.name : body.mime === 'text/html' ? 'index.html' : '',
    },
  };
}
export function mediaUpload(app: FastifyInstance, works: Catalog, thumbs: Thumbnails) {
  const contract = rest.upload;
  app.route({
    method: contract.method,
    url: contract.path,
    config: { auth: contract.auth },
    handler: async (req) => {
      const params = rest.upload.request.shape.params.safeParse(req.params);
      if (!params.success || Object.keys(req.query as object).length) fail(400, '請求欄位或格式無效');
      const h = works.get(params.data.id);
      h.pending++;
      try {
        const { body, source } = await readUpload(req, h);
        const filename = source.filename;
        const name: ImageName =
          body.kind === 'clipboard' ? { kind: 'paste', clock: localClock() } : { kind: 'upload', original: filename };
        const { file, meta } = await putFile(h, source satisfies MediaSource, name);
        const result = placeItem(h, 'user', file, {
          x: 0,
          title: name.kind === 'paste' ? `貼上_${name.clock}` : filename,
          sourceUrl: body.kind === 'url' ? body.url : undefined,
          media_json: meta.media_json,
          design: { width: meta.width, height: meta.height },
          source_version_id: 'source_version_id' in body ? body.source_version_id : undefined,
          at_sec: 'at_sec' in body ? body.at_sec : undefined,
        });
        if (meta.mime.startsWith('image/')) thumbs.enqueue(h, file);
        return contract.response.parse(result);
      } finally {
        h.pending--;
      }
    },
  });
}
