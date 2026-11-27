import { readFile } from 'node:fs/promises';
import { relative } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { BRIDGE_PATH, HOST, HTML_PORT } from '@sakkan/shared';
import { canvasOrigins, loopbackHosts } from '../http/origins.js';
import { fail } from '../works/paths.js';
import type { Catalog } from '../works/catalog.js';
import { bridgeScript } from './bridge.js';
import { pageFile, injectBridge } from './files.js';
import { contentPolicy } from './policy.js';
import type { DebugLog } from '../debug-log.js';
import { debugHttp } from '../http/debug-http.js';

export function createSandbox(
  works: Catalog,
  { dev = false, port = HTML_PORT, log }: { dev?: boolean; port?: number; log?: DebugLog } = {},
) {
  const app = Fastify({ forceCloseConnections: true });
  if (log) debugHttp(app, log);
  const origins = canvasOrigins(dev);
  const policy = contentPolicy(origins);
  const bridge = bridgeScript(origins);
  void app.register(fastifyStatic, { serve: false, cacheControl: false, index: false });
  app.addHook('onRequest', async (req, reply) => {
    reply.header('Content-Security-Policy', policy);
    reply.header('X-Content-Type-Options', 'nosniff');
    const bound = app.server.address();
    const hosts = loopbackHosts(bound && typeof bound === 'object' ? bound.port : port);
    if (!hosts.includes(req.headers.host ?? '')) fail(403, '不允許此 Host');
  });
  app.get(BRIDGE_PATH, (_req, reply) =>
    reply.header('Cache-Control', 'no-cache').type('application/javascript; charset=utf-8').send(bridge),
  );
  app.get<{ Params: { work_id: string; version_id: string; '*': string } }>(
    '/p/:work_id/:version_id/*',
    async (req, reply) => {
      const { work_id, version_id, '*': asset } = req.params;
      const { root, path, domains } = works.readKnown(work_id, (h) => pageFile(h, version_id, asset));
      if (domains.length) reply.header('Content-Security-Policy', contentPolicy(origins, domains));
      if (/\.html?$/i.test(path)) {
        const html = await readFile(path, 'utf8');
        return reply.header('Cache-Control', 'no-cache').type('text/html; charset=utf-8').send(injectBridge(html));
      }
      return reply.header('Cache-Control', 'max-age=31536000, immutable').sendFile(relative(root, path), root);
    },
  );
  return app;
}

export function listenSandbox(app: FastifyInstance, port = HTML_PORT) {
  return app.listen({ host: HOST, port });
}
