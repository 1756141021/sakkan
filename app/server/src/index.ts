import { API_PORT, HOST } from '@parallel/shared';
import { resolveEnv } from './works/paths.js';
import { createServer } from './http/app.js';

const { app, loginPath, works, recoverQueued } = await createServer(resolveEnv(), {
  dev: process.argv.includes('--dev'),
});
// The synchronous fallback also handles an explicit normal process.exit().
process.once('exit', () => works.close());
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    void app.close();
  });
await app.listen({ host: HOST, port: API_PORT });
recoverQueued();
console.log(`請在本機瀏覽器開啟一次性登入網址：http://${HOST}:${API_PORT}${loginPath}`);
