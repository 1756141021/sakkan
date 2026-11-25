import { join } from 'node:path';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import multipart from '@fastify/multipart';
import { DEV_PORT, HOST } from '@sakkan/shared';
import { Catalog } from '../works/catalog.js';
import type { environment } from '../works/environment.js';
import { programRoot } from '../works/paths.js';
import { Thumbnails } from '../blobs/store.js';
import { maxBytes } from '../blobs/download.js';
import { mcpRoute } from '../mcp/route.js';
import { routes } from './routes.js';
import { discussionRoutes } from './discussion-routes.js';
import { AgentRunner } from '../agents/runner.js';
import { adapters } from '../agents/registry.js';
import { terminalRoutes } from './terminal-routes.js';
import { secure } from './security.js';
import { cancelOrphanPermissions } from '../db/permissions-ask.js';

export async function createServer(
  env: ReturnType<typeof environment>,
  options: { dev?: boolean; adapters?: typeof adapters | false; reveal?: (dir: string) => Promise<void> } = {},
) {
  const app = Fastify({ bodyLimit: maxBytes, forceCloseConnections: true });
  const works = new Catalog(env),
    thumbs = new Thumbnails(env.thumbs);
  try {
    for (const h of works.workHandles()) cancelOrphanPermissions(h);
  } catch (error) {
    works.close();
    throw error;
  }
  app.setErrorHandler((error: Error & { statusCode?: number; publicBody?: unknown }, _req, reply) => {
    const code = error.statusCode && error.statusCode >= 400 && error.statusCode < 600 ? error.statusCode : 500;
    reply
      .code(code)
      .type('application/json')
      .send(error.publicBody ?? { reason: code === 500 ? '伺服器處理失敗' : error.message });
  });
  const { loginPath, agentToken } = await secure(app, env.platform, !!options.dev);
  await app.register(multipart, { limits: { fileSize: maxBytes, files: 1, fields: 2, parts: 3 } });
  app.addContentTypeParser(
    /^(?:image\/[\w.+-]+|application\/octet-stream)(?:;|$)/i,
    { parseAs: 'buffer' },
    (_req, bytes, done) => done(null, bytes),
  );
  routes(app, works, thumbs, options.reveal);
  const runner =
    options.adapters === false ? undefined : new AgentRunner(works, options.adapters ?? adapters, agentToken);
  discussionRoutes(app, works, runner);
  if (runner) terminalRoutes(app, works, runner);
  mcpRoute(app, works);
  if (options.dev) app.get('/', (_req, reply) => reply.redirect(`http://${HOST}:${DEV_PORT}/`));
  else await app.register(fastifyStatic, { root: join(programRoot, 'app', 'web', 'dist') });
  app.addHook('onClose', async () => {
    await runner?.close();
    await thumbs.drain();
    works.close();
  });
  return { app, loginPath, works, thumbs, recoverQueued: () => runner?.recover() };
}
