import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { PermissionRequest } from '@sakkan/shared';

// Run the application with its in-memory mock; only the Vite asset server listens, on an ephemeral port.
declare global {
  interface Window {
    polishMockStore: typeof import('../src/api/workspace').useSpace;
  }
}
let vite: ViteDevServer, browser: Browser, page: Page, cache: string;
beforeAll(async () => {
  cache = await mkdtemp(join(tmpdir(), 'sakkan-permission-vite-'));
  vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    envDir: false,
    cacheDir: cache,
    define: { 'import.meta.env.VITE_CANVAS_MOCK': JSON.stringify('1') },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    logLevel: 'error',
  });
  await vite.listen();
  const address = vite.httpServer!.address();
  if (!address || typeof address === 'string') throw Error('Missing mock server port');
  const origin = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch({
    headless: true,
    ...(process.env.SAKKAN_CHROME ? { executablePath: process.env.SAKKAN_CHROME } : { channel: 'chrome' }),
  });
  page = await browser.newPage({ viewport: { width: 980, height: 640 }, reducedMotion: 'reduce' });
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.origin === origin && !/^\/(api|mcp)\//.test(url.pathname) ? route.continue() : route.abort();
  });
  await page.goto(`${origin}/?fixture=asking`);
  await page.getByRole('dialog', { name: '權限詢問' }).waitFor();
  await page.addScriptTag({
    type: 'module',
    content: `import {useSpace} from '/src/api/workspace.ts'; window.polishMockStore = useSpace;`,
  });
  await page.waitForFunction(() => !!window.polishMockStore);
}, 90_000);
afterAll(async () => {
  await browser?.close();
  await vite?.close();
  if (cache) await rm(cache, { recursive: true, force: true, maxRetries: 5 });
});

const options: PermissionRequest['options_json'] = [
  { id: 'once', label: '允許一次', role: 'allow' },
  { id: 'session', label: '這個 session 都允許', role: 'always' },
  { id: 'always', label: '永遠允許（會寫進 Codex 設定）', role: 'always' },
  { id: 'deny', label: '拒絕', role: 'deny' },
];
const simple = 'Codex 想用 Sakkan 的 sakkan_info';
it.each([
  { name: '2-options', count: 2, title: simple },
  { name: '3-options', count: 3, title: simple },
  { name: '4-options', count: 4, title: simple },
  { name: 'long-title', count: 4, title: `Codex 想用 Sakkan 的 ${'very_long_tool_name_'.repeat(5)}info` },
])(
  '$name: the 340px card contains every line and keeps deny last',
  async ({ name, count, title }) => {
    const buttons = [...options.slice(0, count - 1), options.at(-1)!];
    const detail =
      name === 'long-title' ? `工具說明：${'long_unbroken_word'.repeat(3)}` : '要使用 Sakkan 的 sakkan_info 工具';
    await page.evaluate(
      ({ name, buttons, title, detail }) => {
        const useSpace = window.polishMockStore;
        const scene = useSpace.getState().scene!;
        const ask = scene.permissions[0];
        const thread = scene.threads.find((row) => row.session_id === ask.session_id)!;
        useSpace.setState({
          scene: {
            ...scene,
            agents: scene.agents.map((a) => (a.id === thread.agent_id ? { ...a, kind: 'codex', name: 'Codex' } : a)),
            permissions: [{ ...ask, id: name, title, detail, options_json: buttons, default_option: 'deny' }],
          },
        });
      },
      { name, buttons, title, detail },
    );
    const card = page.getByRole('dialog', { name: '權限詢問' });
    await card.getByRole('heading', { name: title, exact: true }).waitFor();
    await page.waitForFunction(
      (count) =>
        document.querySelectorAll('.permission-option').length === count &&
        document.activeElement?.textContent === '拒絕',
      count,
    );
    const shown = card.getByRole('button');
    expect(await shown.allTextContents()).toEqual(buttons.map((o) => o.label));
    const geometry = await card.evaluate(async (el) => {
      await document.fonts.ready;
      const heading = el.querySelector('h2')!;
      const range = document.createRange();
      range.selectNodeContents(heading);
      const bounds = heading.getBoundingClientRect();
      const lines = [...range.getClientRects()];
      return {
        width: el.getBoundingClientRect().width,
        overflow: [el, ...el.querySelectorAll<HTMLElement>('*')]
          .filter((node) => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
          .map((node) => node.className),
        buttonRows: new Set([...el.querySelectorAll('button')].map((button) => button.offsetTop)).size,
        titleLines: lines.length,
        titleFits: lines.every(
          (line) => line.left >= bounds.left - 1 && line.right <= bounds.right + 1 && line.bottom <= bounds.bottom + 1,
        ),
      };
    });
    expect(geometry.width).toBe(340);
    expect(geometry.overflow).toEqual([]);
    expect(geometry.titleFits).toBe(true);
    if (count === 4) expect(geometry.buttonRows).toBeGreaterThan(1);
    if (count === 2) expect(geometry.buttonRows).toBe(1);
    if (name === 'long-title') expect(geometry.titleLines).toBeGreaterThan(1);
    if (process.env.SAKKAN_POLISH1_EVIDENCE) {
      await page.screenshot({ path: join(process.env.SAKKAN_POLISH1_EVIDENCE, `${name}.png`) });
      console.log(name, JSON.stringify(geometry));
    }
  },
  15_000,
);
