import { EnvironmentProofError, verifiedPost } from './agents/hook-client.js';
import { API_PORT, HOST, HTML_PORT } from '@sakkan/shared';
import { createServer } from './http/app.js';
import { loginTicketEndpoint, readAgentToken } from './http/security.js';
import { openBrowser as defaultOpenBrowser } from './platform/open-browser.js';
import { createSandbox, listenSandbox } from './sandbox/server.js';
import { launchSnapshotBrowser } from './snapshots/chrome.js';
import { SnapshotQueue } from './snapshots/queue.js';
import { DebugLog, debugError } from './debug-log.js';
import { environment, resolveEnv, resolveEnvDir } from './works/environment.js';
import { directPath } from './works/paths.js';
import { settingsName, worksName } from './works/storage-migration.js';

const originFor = (port: number) => `http://${HOST}:${port}`;
const errorCode = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;

async function requestTicket(port: number, token: string): Promise<unknown> {
  const { status, value } = await verifiedPost(originFor(port), token, loginTicketEndpoint, {
    timeoutMs: 3000,
    responseLimit: 4096,
  });
  if (status !== 200) throw new Error(`登入網址請求失敗（${status}）`);
  return (value as { path?: unknown } | null)?.path;
}

type StartupResult = { code: 0; close?: () => Promise<void> } | { code: 1; close?: never };

function occupied(port: number): StartupResult {
  console.error(`${port} 已被別的程式使用，請先關掉它`);
  return { code: 1 };
}

export async function startup(
  args = process.argv.slice(2),
  { apiPort = API_PORT, htmlPort = HTML_PORT, requestLoginPath = requestTicket, openBrowser = defaultOpenBrowser } = {},
): Promise<StartupResult> {
  const dev = args.includes('--dev');
  const debug = args.includes('--debug');
  const open = args.includes('--open');
  const envDir = resolveEnvDir(args);
  async function openLoginPage(url: string) {
    try {
      await openBrowser(url);
    } catch (error) {
      if (debug) debugError(error, '無法開啟預設瀏覽器');
      else console.warn(`無法開啟預設瀏覽器，請手動開啟登入網址：${url}`);
    }
  }
  const token = open ? readAgentToken(directPath(directPath(envDir, worksName), settingsName)) : undefined;
  if (token !== undefined) {
    let path: unknown;
    try {
      path = await requestLoginPath(apiPort, token);
      if (typeof path !== 'string' || !/^\/login\?code=[0-9a-f]{32}$/.test(path)) return occupied(apiPort);
    } catch (error) {
      if (error instanceof EnvironmentProofError) {
        console.error(`${apiPort}：${error.message}`);
        return { code: 1 };
      }
      if (errorCode(error) !== 'ECONNREFUSED') return occupied(apiPort);
    }
    if (typeof path === 'string') {
      if (debug) {
        console.error('Sakkan 已經開著。要用除錯模式，請先關掉原本的 Sakkan 視窗再點一次。');
        return { code: 1 };
      }
      await openLoginPage(`${originFor(apiPort)}${path}`);
      return { code: 0 };
    }
  }
  const env = open ? environment(envDir) : resolveEnv(args);
  const openPage = open ? openLoginPage : undefined;
  if (!debug) return startServer(env, dev, apiPort, htmlPort, openPage);

  const log = new DebugLog(env.platform);
  const fatal = (error: Error, origin: string) => {
    // In debug mode use only the redacted output. Node's default fatal report would print the raw error again.
    log.run(() => debugError(error, `未接住的錯誤 ${origin}`));
    process.stdout.write('', () => process.exit(1));
  };
  const stopLog = () => {
    process.off('uncaughtException', fatal);
    log.close();
  };
  process.on('uncaughtException', fatal);
  return log.run(async () => {
    try {
      const result = await startServer(env, dev, apiPort, htmlPort, openPage, log, stopLog);
      if (!result.close) stopLog();
      return result;
    } catch (error) {
      debugError(error, 'Sakkan 啟動失敗');
      stopLog();
      return { code: 1 };
    }
  });
}

async function startServer(
  env: ReturnType<typeof environment>,
  dev: boolean,
  apiPort: number,
  htmlPort: number,
  openLoginPage?: (url: string) => Promise<void>,
  log?: DebugLog,
  stopLog?: () => void,
): Promise<StartupResult> {
  const { app, loginPath, works, recoverOrphanPermissions, recoverQueued } = await createServer(env, {
    dev,
    ...(log && { debug: log }),
  });
  const sandbox = createSandbox(works, { dev, port: htmlPort, ...(log && { log }) });
  const signals = ['SIGINT', 'SIGTERM'] as const;
  let snapshots: SnapshotQueue | undefined;
  let closing: Promise<void> | undefined;
  function close() {
    return (closing ??= (async () => {
      for (const signal of signals) process.off(signal, onSignal);
      try {
        await snapshots?.close();
      } finally {
        await Promise.all([sandbox.close(), app.close()]);
        process.off('exit', closeWorks);
      }
    })());
  }
  function closeWorks() {
    works.close();
  }
  function onSignal() {
    void close()
      .catch((error: unknown) => {
        if (log) log.run(() => debugError(error, 'Sakkan 關閉失敗'));
        else console.error(error);
        process.exitCode = 1;
      })
      .finally(stopLog);
  }

  // The synchronous fallback also handles an explicit normal process.exit().
  process.once('exit', closeWorks);
  for (const signal of signals) process.once(signal, onSignal);
  let binding: number | undefined = htmlPort;
  let url: string | undefined;
  try {
    const origin = await listenSandbox(sandbox, htmlPort);
    binding = undefined;
    if (!closing) {
      snapshots = new SnapshotQueue(
        works,
        origin,
        launchSnapshotBrowser,
        log ? (message) => log.emit('錯誤', message) : undefined,
      );
      snapshots.start();
      binding = apiPort;
      const apiOrigin = await app.listen({ host: HOST, port: apiPort });
      binding = undefined;
      if (!closing) {
        // Both loopback listeners are ours. Recover synchronously before servicing any API answers.
        recoverOrphanPermissions();
        recoverQueued();
        url = `${apiOrigin}${loginPath}`;
        console.log(`請在本機瀏覽器開啟一次性登入網址：${url}`);
      }
    }
  } catch (error) {
    await close();
    if (openLoginPage && binding !== undefined && errorCode(error) === 'EADDRINUSE') return occupied(binding);
    throw error;
  }
  if (url) await openLoginPage?.(url);
  return { code: 0, close: stopLog ? () => close().finally(stopLog) : close };
}
