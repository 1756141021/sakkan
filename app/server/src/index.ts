import { API_PORT, HOST } from '@sakkan/shared';
import { resolveEnv } from './works/environment.js';
import { createServer } from './http/app.js';
import { createSandbox, listenSandbox } from './sandbox/server.js';
import { launchSnapshotBrowser } from './snapshots/chrome.js';
import { SnapshotQueue } from './snapshots/queue.js';

const dev = process.argv.includes('--dev');
const { app, loginPath, works, recoverQueued } = await createServer(resolveEnv(), { dev });
const sandbox = createSandbox(works, { dev });
let snapshots: SnapshotQueue | undefined;
let closing: Promise<void> | undefined;
function close() {
  return (closing ??= (async () => {
    await snapshots?.close();
    await Promise.all([sandbox.close(), app.close()]);
  })());
}

// The synchronous fallback also handles an explicit normal process.exit().
process.once('exit', () => works.close());
try {
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.once(signal, () => {
      void close().catch((error: unknown) => {
        console.error(error);
        process.exitCode = 1;
      });
    });
  const origin = await listenSandbox(sandbox);
  if (!closing) {
    snapshots = new SnapshotQueue(works, origin, launchSnapshotBrowser);
    snapshots.start();
    await app.listen({ host: HOST, port: API_PORT });
    if (!closing) {
      recoverQueued();
      console.log(`請在本機瀏覽器開啟一次性登入網址：http://${HOST}:${API_PORT}${loginPath}`);
    }
  }
} catch (error) {
  await close();
  throw error;
}
