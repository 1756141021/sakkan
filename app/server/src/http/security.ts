import { randomBytes, timingSafeEqual } from 'node:crypto';
import { closeSync, fsyncSync, linkSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import { sandboxOrigin, HOST, API_PORT, type rest, type Endpoint } from '@sakkan/shared';
import { directPath, fail } from '../works/paths.js';
import { canvasOrigins, loopbackHosts } from './origins.js';
import type { DebugLog } from '../debug-log.js';
import { environmentProof, environmentProofEndpoint } from '../agents/hook-client.js';

declare module 'fastify' {
  interface FastifyContextConfig {
    auth?: (typeof rest)[Endpoint]['auth'];
  }
}

const hosts = loopbackHosts(API_PORT);
const cookieName = 'sakkan';
const tokenFile = 'token';
export const loginTicketEndpoint = '/api/login-ticket';
const match = (a: string, b: string) =>
  a.length === b.length && /^[a-f0-9]+$/.test(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));

function readCredential(path: string) {
  const token = readFileSync(path, 'utf8');
  if (!/^[0-9a-f]{32}$/.test(token))
    throw new Error(`本機驗證檔 ${basename(path)} 格式錯誤。請關閉 Sakkan，先備份該檔，再移走原檔並重開以重設。`);
  return token;
}

export function readAgentToken(platform: string) {
  try {
    return readCredential(directPath(platform, tokenFile));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

function credential(platform: string, name: string) {
  const path = directPath(platform, name);
  try {
    return readCredential(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  // Publish a closed, complete file without replacing a credential won by another starter.
  const tmp = directPath(platform, `.${name}.${randomBytes(16).toString('hex')}.tmp`);
  const fd = openSync(tmp, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, randomBytes(16).toString('hex'));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    try {
      linkSync(tmp, path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    return readCredential(directPath(platform, name));
  } finally {
    unlinkSync(tmp);
  }
}
export async function secure(app: FastifyInstance, platform: string, dev: boolean, log?: DebugLog) {
  const token = credential(platform, tokenFile);
  const browser = credential(platform, 'browser-secret');
  if (match(token, browser))
    throw Error('本機驗證檔不能共用。請關閉 Sakkan，先備份 browser-secret，再移走該檔並重開以重設。');
  log?.protect(token, browser);
  let ticket = '';
  const issueTicket = () => {
    ticket = randomBytes(16).toString('hex');
    log?.protect(ticket);
    return `/login?code=${ticket}`;
  };
  const loginPath = issueTicket();
  const origins = canvasOrigins(dev);
  await app.register(cookie);
  app.addHook('onRequest', async (req, reply) => {
    if (!hosts.includes(req.headers.host ?? '')) fail(403, '不允許此 Host');
    if ([sandboxOrigin(HOST), sandboxOrigin('localhost')].includes(req.headers.origin ?? ''))
      fail(403, '不允許此 Origin');
    const path = req.url.split('?')[0];
    if (
      (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) || path.endsWith('/events')) &&
      req.headers.origin !== undefined &&
      !origins.includes(req.headers.origin)
    )
      fail(403, '不允許此 Origin');
    reply.header('X-Content-Type-Options', 'nosniff');
    if (req.routeOptions.config.auth === 'bearer' || path.startsWith('/api/agent/')) {
      const credential = /^Bearer ([a-f0-9]+)$/i.exec(req.headers.authorization ?? '')?.[1];
      if (!match(token, credential ?? '')) fail(401, '需要有效的 agent 驗證');
    } else if (
      path !== '/login' &&
      !(req.method === 'POST' && path === environmentProofEndpoint) &&
      !match(browser, req.cookies[cookieName] ?? '')
    )
      fail(401, '請使用啟動時提供的一次性登入網址');
  });
  app.post(environmentProofEndpoint, { bodyLimit: 256 }, (req, reply) => {
    const nonce = (req.body as { nonce?: unknown } | null)?.nonce;
    if (typeof nonce !== 'string' || !/^[0-9a-f]{64}$/.test(nonce)) fail(400, '環境驗證碼格式錯誤');
    return reply.header('Cache-Control', 'no-store').send({ proof: environmentProof(token, nonce) });
  });
  app.post(loginTicketEndpoint, { config: { auth: 'bearer' } }, (_req, reply) =>
    reply.header('Cache-Control', 'no-store').send({ path: issueTicket() }),
  );
  app.get('/login', (req, reply) => {
    reply.header('Cache-Control', 'no-store').header('Referrer-Policy', 'no-referrer');
    if (match(browser, req.cookies[cookieName] ?? '')) return reply.redirect('/');
    const code = (req.query as { code?: unknown }).code;
    if (!ticket || typeof code !== 'string' || !match(ticket, code)) fail(403, '登入網址已失效');
    ticket = '';
    return reply.setCookie(cookieName, browser, { httpOnly: true, sameSite: 'strict', path: '/' }).redirect('/');
  });
  return { loginPath, agentToken: token };
}
