import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Locator, type Page, type Route } from 'playwright-core';
import { build } from 'vite';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import type { Version } from '@sakkan/shared';
import { agent, session, work, workSummary, version } from '../../shared/tests/fixtures';
import { illustration, uid } from '../src/api/fixtures';
import type { Scene, Tile } from '../src/canvas/geometry';

const root = fileURLToPath(new URL('..', import.meta.url));
const canvasWork = {
  ...work,
  title: '山稜色稿',
  background_json: { kind: 'none', grid: 0.5, pattern: 'dots' } as const,
};
function picture(name: string, x: number, code: number, count: number, width = 1600, height = 1125) {
  const id = uid();
  const versions = Array.from({ length: count }, (_, i): Version => ({
    ...version,
    id: uid(),
    item_id: id,
    num: i + 1,
    blob_sha: (code + i).toString(16).padStart(64, '0'),
    width,
    height,
  }));
  const tile: Tile = {
    id,
    x,
    y: 190,
    w: 190,
    h: 135,
    kind: 'image',
    z: `a${code}`,
    parent_id: null,
    rotation: 0,
    rev: 0,
    hidden: false,
    locked: false,
    owner: 'user',
    new_at: null,
    new_by: null,
    current_version_id: null,
    current_version: null,
    data_json: { name },
  };
  return { tile, versions };
}
const study = picture('日落｜山稜色稿', 108, 10, 3),
  coast = picture('潮汐｜冷色研究', 438, 20, 1),
  portrait = picture('遠山｜直幅構圖', 1010, 30, 2, 720, 1080);
const pictures = [study, coast, portrait];
function atVersion(p: typeof study, num: number): Tile {
  const { id, blob_sha, width, height, poster_sha, media_json, created_by, mime } = p.versions[num - 1];
  return {
    ...p.tile,
    current_version_id: id,
    current_version: { blob_sha, width, height, num, poster_sha, media_json, created_by, mime },
  };
}
let browser: Browser, server: Server, origin: string, page: Page, items: Tile[], uiScale: number;
let requests: string[], originals: string[], errors: string[];
const pngs = new Map<string, { full: Buffer; thumb: Buffer }>();

// Exercise the actual production app, including canvas picking, portals, document shortcuts and the REST client.
// Serve the bundle in memory; do not start a Sakkan server or access a user's files.
beforeAll(async () => {
  const output = await build({
    root,
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    define: { 'import.meta.env.VITE_CANVAS_MOCK': 'undefined' },
    esbuild: { jsx: 'automatic' },
    build: { target: 'es2022', write: false },
  });
  if (!('output' in output)) throw Error('Missing web bundle');
  const files = new Map(output.output.map((f) => ['/' + f.fileName, f.type === 'chunk' ? f.code : f.source]));
  server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://localhost').pathname;
    if (path.endsWith('/events')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(': connected\n\n');
      return;
    }
    const file = files.get(path === '/' ? '/index.html' : path);
    if (!file) return void res.writeHead(404).end();
    res
      .writeHead(200, {
        'Content-Type':
          path === '/'
            ? 'text/html'
            : path.endsWith('.js')
              ? 'text/javascript'
              : path.endsWith('.css')
                ? 'text/css'
                : 'application/octet-stream',
      })
      .end(file);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Missing test port');
  origin = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch(
    process.env.SAKKAN_CHROME ? { executablePath: process.env.SAKKAN_CHROME } : { channel: 'chrome' },
  );
  const paint = await browser.newPage();
  for (const [j, p] of pictures.entries())
    for (const v of p.versions) {
      const result = await paint.evaluate(
        async ({ url, width, height, num }) => {
          const img = new Image();
          img.src = url;
          await img.decode();
          const draw = (w: number, h: number) => {
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d')!;
            if (num === 1) ctx.filter = 'hue-rotate(168deg) saturate(0.72)';
            ctx.drawImage(img, 0, 0, w, h);
            return canvas.toDataURL().split(',')[1];
          };
          return [draw(width, height), draw(192, Math.round((192 * height) / width))];
        },
        { url: illustration(j === 0 ? 2 : j), width: v.width!, height: v.height!, num: v.num },
      );
      pngs.set(v.blob_sha, { full: Buffer.from(result[0], 'base64'), thumb: Buffer.from(result[1], 'base64') });
    }
  await paint.close();
}, 120_000);
async function rest(route: Route) {
  const { pathname: path, search } = new URL(route.request().url());
  const json = (data: unknown) => route.fulfill({ json: data });
  if (path.endsWith('/events')) return route.continue();
  if (path === '/api/works') return json(search ? [] : [{ ...workSummary, title: canvasWork.title, has_cover: false }]);
  if (path === `/api/works/${work.id}` && route.request().method() === 'GET')
    return json({
      work: canvasWork,
      items,
      agents: [agent],
      sessions: [session],
      threads: [],
      layers: [],
      permissions: [],
      seq: 0,
    } satisfies Scene);
  if (path === '/api/folders')
    return json({ source: 'config', agent_dir: 'test-agents', works_dir: 'test-works', can_pick: false });
  if (path === '/api/settings') return json({ new_mark: 'click', ui_scale: uiScale });
  if (path.endsWith('/installed')) return json(['pi']);
  if (path.endsWith('/models')) return json({ models: [] });
  if (path.endsWith('/commands')) return json({ commands: [] });
  if (/\/(health|presence|cover)$/.test(path)) return json({ ok: true });
  const list = pictures.find((p) => path.endsWith(`/items/${p.tile.id}/versions`));
  if (list) {
    requests.push(list.tile.id);
    return json(list.versions);
  }
  const asset = path.match(/\/(blobs|thumbs)\/([a-f0-9]{64})(?:\/\d+)?$/);
  if (asset && pngs.has(asset[2])) {
    if (asset[1] === 'blobs') originals.push(asset[2]);
    return route.fulfill({
      contentType: 'image/png',
      body: pngs.get(asset[2])![asset[1] === 'blobs' ? 'full' : 'thumb'],
    });
  }
  errors.push(`${route.request().method()} ${path}`);
  return route.fulfill({ status: 404, json: { reason: '未定義的測試路徑' } });
}
beforeEach(async () => {
  items = [atVersion(study, 2), atVersion(coast, 1), atVersion(portrait, 2)];
  requests = [];
  errors = [];
  originals = [];
  uiScale = 100;
  page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(6500);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/api/**', rest);
});
afterEach(async () => {
  await page?.close();
  expect(errors).toEqual([]);
});
afterAll(async () => {
  await browser?.close();
  server?.closeAllConnections();
  if (server?.listening) await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
});
async function enter() {
  await page.goto(origin);
  await page.locator('.surface canvas').first().waitFor();
}
const dialog = () => page.getByRole('dialog', { name: '圖片對比' });
const control = (name: string) => dialog().getByRole('button', { name, exact: true });
const side = (letter: string) => dialog().getByRole('combobox', { name: letter + ' 圖' });
const slider = () => dialog().getByRole('slider');
const fit = () => control('適應視窗');
const frame = () => dialog().locator('.compare-frame');
const entry = () => page.getByRole('button', { name: '對比版本' });
const zoom = () => dialog().locator('output').textContent();
async function evidence(name: string) {
  if (!process.env.SAKKAN_COMPARE_EVIDENCE) return;
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.screenshot({ path: join(process.env.SAKKAN_COMPARE_EVIDENCE, name + '.png') });
}
async function rect(el: Locator) {
  return el.evaluate((n) => {
    const { x, y, width, height } = n.getBoundingClientRect();
    return { x, y, width, height };
  });
}
async function ready() {
  await dialog().waitFor();
  expect(await dialog().evaluate((n) => n.matches(':modal') && n.parentElement === document.body)).toBe(true);
  await expect
    .poll(() =>
      frame()
        .locator('img')
        .evaluateAll((imgs) => imgs.filter((n) => (n as HTMLImageElement).naturalWidth).length),
    )
    .toBe(2);
  await expect
    .poll(async () => {
      const r = await rect(frame());
      const vw = await page.evaluate(() => innerWidth);
      return r.width > 0 && r.x >= -1 && r.x + r.width <= vw + 1;
    })
    .toBe(true);
}
async function openStudy() {
  await enter();
  await page.mouse.click(170, 245);
  await entry().click();
  await ready();
}
async function lineAt(x: number) {
  await expect
    .poll(async () => {
      const r = await rect(slider());
      return Math.abs(r.x + r.width / 2 - x);
    })
    .toBeLessThan(1);
}

it('opens v1 against current v2, loads only chosen originals, lazily adds histories and swaps without changing the work', async () => {
  await openStudy();
  expect(await side('A').inputValue()).toBe(study.versions[0].id);
  expect(await side('B').inputValue()).toBe(study.versions[1].id);
  expect(requests).toEqual([study.tile.id]);
  expect(new Set(originals)).toEqual(new Set(study.versions.slice(0, 2).map((v) => v.blob_sha)));
  expect(await fit().getAttribute('aria-pressed')).toBe('true');
  await evidence('01-versions-fit');
  await side('A').selectOption(study.versions[2].id);
  await side('B').selectOption(portrait.versions[1].id);
  await side('B').selectOption(portrait.versions[0].id);
  await ready();
  expect(
    await frame()
      .locator('img')
      .evaluateAll((imgs) =>
        imgs.map((el) => {
          const n = el as HTMLImageElement;
          return [n.naturalWidth, n.naturalHeight, getComputedStyle(n).objectFit];
        }),
      ),
  ).toEqual([
    [1600, 1125, 'contain'],
    [720, 1080, 'contain'],
  ]);
  const before = await rect(frame());
  await control('左右互換').click();
  expect(await side('A').inputValue()).toBe(portrait.versions[0].id);
  expect(await side('B').inputValue()).toBe(study.versions[2].id);
  expect(await rect(frame())).toEqual(before);
  expect(requests).toEqual([study.tile.id, portrait.tile.id]);
  await evidence('02-different-aspects-swapped');
  await page.keyboard.press('Escape');
  await dialog().waitFor({ state: 'detached' });
  expect(await page.locator('.editor .segments [aria-pressed="true"]').textContent()).toBe('v2');
  expect(await entry().evaluate((el) => document.activeElement === el)).toBe(true);
}, 30_000);

it('drags the divider and samples the rendered image rect after actual-size zoom and pan, suspending follow during pan', async () => {
  await openStudy();
  const initial = await rect(frame()),
    y = Math.round(initial.y + initial.height / 2);
  expect(initial.width).toBeLessThan(1600);
  const to = Math.round(initial.x + initial.width * 0.27);
  await page.mouse.move(initial.x + initial.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(to, y, { steps: 5 });
  await page.mouse.up();
  await lineAt(to);
  await page.mouse.move(to + 80, y);
  await lineAt(to);
  await control('100%').click();
  expect(await zoom()).toBe('100%');
  expect((await rect(frame())).width).toBe(1600);
  await control('放大').click();
  expect(await zoom()).toBe('125%');
  await control('縮小').click();
  expect(await zoom()).toBe('100%');
  const follow = dialog().getByRole('switch', { name: '跟隨滑鼠' });
  await follow.click();
  expect(await follow.getAttribute('aria-checked')).toBe('true');
  await page.mouse.move(335, y);
  await lineAt(335);
  const beforePan = await rect(frame()),
    percent = await slider().getAttribute('aria-valuenow');
  await page.mouse.down();
  await page.mouse.move(400, y + 30);
  await page.mouse.move(335, y);
  expect(await rect(frame())).toEqual(beforePan);
  await page.mouse.move(565, y + 58, { steps: 6 });
  await page.mouse.up();
  expect(await slider().getAttribute('aria-valuenow')).toBe(percent);
  const panned = await rect(frame());
  expect(panned.x - beforePan.x).toBeCloseTo(230);
  expect(panned.y - beforePan.y).toBeCloseTo(58);
  await page.mouse.move(702, y);
  await lineAt(702);
  expect(Number(await slider().getAttribute('aria-valuenow'))).toBe(
    Math.round((100 * (702 - panned.x)) / panned.width),
  );
  await evidence('03-follow-100-panned');
  // Wheel zoom keeps both normalized coordinates under the pointer; also exercise both scale limits.
  await page.mouse.wheel(0, -225);
  await expect.poll(async () => (await rect(frame())).width).toBeGreaterThan(panned.width + 100);
  const wheel = await rect(frame());
  expect((702 - wheel.x) / wheel.width).toBeCloseTo((702 - panned.x) / panned.width, 4);
  expect((y - wheel.y) / wheel.height).toBeCloseTo((y - panned.y) / panned.height, 4);
  await page.mouse.wheel(0, -7000);
  await expect.poll(zoom).toBe('800%');
  await page.mouse.wheel(0, 7000);
  await expect.poll(zoom).toBe('25%');
  await fit().click();
  expect(await rect(frame())).toEqual(initial);
  await page.mouse.dblclick(702, y);
  expect(await zoom()).toBe('100%');
  await page.mouse.dblclick(702, y);
  expect(await fit().getAttribute('aria-pressed')).toBe('true');
  await follow.click();
  await slider().focus();
  await page.keyboard.press('Home');
  expect(await slider().getAttribute('aria-valuenow')).toBe('0');
  await page.keyboard.press('End');
  expect(await slider().getAttribute('aria-valuenow')).toBe('100');
}, 30_000);

it('opens from two marquee-selected images sorted by X; Esc leaves both selected', async () => {
  items.reverse();
  await enter();
  await page.keyboard.down('Shift');
  await page.mouse.move(72, 152);
  await page.mouse.down();
  await page.mouse.move(676, 365, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  const toolbar = page.getByRole('toolbar', { name: '同時選好幾個' });
  await toolbar.getByText('已選 2 個').waitFor();
  await evidence('04-marquee-entry');
  await toolbar.getByRole('button', { name: '對比', exact: true }).click();
  await ready();
  expect(await side('A').inputValue()).toBe(study.versions[1].id);
  expect(await side('B').inputValue()).toBe(coast.versions[0].id);
  await page.keyboard.press('Delete');
  await page.keyboard.press('Escape');
  await dialog().waitFor({ state: 'detached' });
  expect(await toolbar.getByText('已選 2 個').isVisible()).toBe(true);
}, 30_000);

it('uses the nearest image for a single-version item, and uses v2 for A when v1 is current', async () => {
  items[0] = atVersion(study, 1);
  await enter();
  await page.mouse.click(480, 245);
  await entry().click();
  await ready();
  expect(await side('A').inputValue()).toBe(coast.versions[0].id);
  expect(await side('B').inputValue()).toBe(study.versions[0].id);
  await control('關閉對比').click();
  await page.keyboard.press('Escape');
  await page.mouse.click(170, 245);
  await entry().click();
  await ready();
  expect(await side('A').inputValue()).toBe(study.versions[1].id);
  expect(await side('B').inputValue()).toBe(study.versions[0].id);
}, 30_000);

it('preserves active drawing tools and an open comment draft across modal clicks and Escape', async () => {
  await enter();
  await page.mouse.click(170, 245);
  const brush = page.getByRole('button', { name: '自由畫' });
  await brush.click();
  await entry().click();
  await control('放大').click();
  await page.keyboard.press('Escape');
  expect(await brush.getAttribute('aria-pressed')).toBe('true');
  await brush.click();
  await page.mouse.click(170, 245, { button: 'right' });
  const draft = page.locator('.composer textarea');
  await draft.fill('保留這則草稿。');
  await entry().click();
  await control('左右互換').click();
  await page.keyboard.press('Escape');
  expect(await draft.isVisible()).toBe(true);
  expect(await draft.inputValue()).toBe('保留這則草稿。');
}, 30_000);

it.each([50, 150])(
  'fits controls at %i%% UI scale without changing 1:1 pixels on a narrow screen',
  async (scale) => {
    uiScale = scale;
    await openStudy();
    await page.setViewportSize({ width: 490, height: 560 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--ui-scale')))
      .toBe(String(scale / 100));
    await expect
      .poll(async () => {
        const image = await rect(frame());
        return image.x >= 0 && image.x + image.width <= 490;
      })
      .toBe(true);
    const bad = await dialog()
      .locator('button,select,output,p')
      .evaluateAll((controls) =>
        controls
          .filter((n) => {
            const r = n.getBoundingClientRect();
            return r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1;
          })
          .map((n) => n.textContent),
      );
    expect(bad).toEqual([]);
    await evidence(`05-ui-${scale}`);
    await control('100%').click();
    expect((await rect(frame())).width).toBe(1600);
  },
  30_000,
);
