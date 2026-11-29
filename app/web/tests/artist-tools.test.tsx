import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Page, type Browser } from 'playwright-core';
import { build } from 'vite';
import { beforeAll, afterAll, beforeEach, afterEach, expect, it } from 'vitest';
import { rest } from '@sakkan/shared';
import { createServer } from '../../server/src/http/app';
import { newKeys } from '../../server/src/http/security';
import { environment } from '../../server/src/works/environment';

const sharp = createRequire(new URL('../../server/package.json', import.meta.url))(
  'sharp',
) as typeof import('../../server/node_modules/sharp');
const evidence = process.env.SAKKAN_CAPTURE_EVIDENCE === '1' ? 'E:/MAA/1111/.tmp/v5-artist-evidence' : null;
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
let browser: Browser,
  page: Page,
  server: Awaited<ReturnType<typeof createServer>>,
  dir: string,
  origin: string,
  work: string,
  art: Buffer,
  overlay: Buffer;
let files: Map<string, string | Uint8Array>, errors: string[];
type Win = Window & { Konva: typeof import('konva').default };
const btn = (name: string) => page.getByRole('button', { name, exact: true });
const scene = async () => rest.getWork.response.parse(await (await page.request.get(work)).json());
async function tile(id: string) {
  return (await scene()).items.find((t) => t.id === id)!;
}
async function shot(name: string) {
  if (!evidence) return;
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.screenshot({ path: join(evidence, name + '.png') });
}
async function upload(name: string, png: Buffer, x: number, y: number) {
  const res = await page.request.post(work + '/upload', {
    multipart: { kind: 'file', bytes: { name, mimeType: 'image/png', buffer: png }, x: String(x), y: String(y) },
  });
  expect(res.status(), await res.text()).toBe(200);
  return rest.upload.response.parse(await res.json());
}
async function ready(id: string) {
  await page.waitForFunction((id) => {
    const s = (window as Win).Konva?.stages[0];
    return !!s
      ?.findOne('#' + id)
      ?.findOne('Image')
      ?.getAttr('image');
  }, id);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
async function clickTile(id: string, x: number, y: number) {
  await page.waitForFunction(
    (p) =>
      (window as Win).Konva?.stages[0]?.getIntersection({ x: p.x, y: p.y })?.findAncestor('.tile', true)?.id() === p.id,
    { id, x, y },
  );
  await page.mouse.click(x, y);
}
async function selected(id: string) {
  await page.waitForFunction((id) => {
    const s = (window as Win).Konva?.stages[0];
    const tr = s?.findOne('Transformer') as import('konva').default.Transformer | undefined;
    return tr?.nodes()[0]?.findAncestor('.tile', true)?.id() === id;
  }, id);
}
async function drag(x: number, y: number, dx: number, dy: number) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 10 });
  await page.mouse.up();
}
async function pixel(x: number, y: number) {
  return page
    .locator('.konvajs-content canvas')
    .first()
    .evaluate(
      (el, p) => {
        const c = el as HTMLCanvasElement,
          r = c.getBoundingClientRect();
        return [
          ...c
            .getContext('2d')!
            .getImageData(((p.x - r.left) * c.width) / r.width, ((p.y - r.top) * c.height) / r.height, 1, 1).data,
        ];
      },
      { x, y },
    );
}
const alpha = async (x: number, y: number) => (await pixel(x, y))[3];

beforeAll(async () => {
  const out = await build({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    define: { 'import.meta.env.VITE_CANVAS_MOCK': 'undefined' },
    esbuild: { jsx: 'automatic' },
    build: { target: 'es2022', write: false },
  });
  if (!('output' in out)) throw Error('Missing web bundle');
  files = new Map(out.output.map((f) => ['/' + f.fileName, f.type === 'chunk' ? f.code : f.source]));
  browser = await chromium.launch(
    process.env.SAKKAN_CHROME ? { executablePath: process.env.SAKKAN_CHROME } : { channel: 'chrome' },
  );
  // A flat sky region provides a color reference; the asymmetrical silhouette and moon make reflection visible.
  art = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="240"><rect width="360" height="240" fill="#387389"/><circle cx="256" cy="62" r="31" fill="#ffe6bd"/><path fill="#407273" d="M0 150 82 72 145 144 204 103 285 175 360 117V240H0Z"/><path fill="#254451" d="M0 145 58 128 132 177 232 112 317 165 360 151V240H0Z"/><path fill="#153544" d="M0 192Q91 152 166 189T360 181V240H0Z"/><path fill="#a7bdb3" d="M255 175Q160 194 224 205T184 240H135Q217 213 191 204T255 175Z"/></svg>`,
    ),
  )
    .png()
    .toBuffer();
  overlay = await sharp({ create: { width: 200, height: 160, channels: 4, background: '#e6ab67' } })
    .png()
    .toBuffer();
  if (evidence) await mkdir(evidence, { recursive: true });
}, 120_000);
beforeEach(async () => {
  dir = await mkdtemp(join(process.env.SAKKAN_TEST_TMP ?? tmpdir(), 'sakkan-artist-'));
  server = await createServer(environment(dir), { adapters: false, port: 0, keys: newKeys() });
  origin = await server.app.listen({ host: '127.0.0.1', port: 0 });
  page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1.5,
    reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(30_000);
  errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 400) errors.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  await page.route('**/*', (route) => {
    const path = new URL(route.request().url()).pathname,
      content = files.get(path === '/' ? '/index.html' : path);
    return content === undefined
      ? route.continue()
      : route.fulfill({
          body: typeof content === 'string' ? content : Buffer.from(content),
          contentType:
            path === '/'
              ? 'text/html'
              : path.endsWith('.js')
                ? 'text/javascript'
                : path.endsWith('.css')
                  ? 'text/css'
                  : 'application/octet-stream',
        });
  });
  expect((await page.request.get(origin + server.loginPath, { maxRedirects: 0 })).status()).toBe(302);
  const wr = await page.request.post(origin + '/api/works', { data: { title: '山色習作' } });
  work = `${origin}/api/works/${rest.createWork.response.parse(await wr.json()).id}`;
  await page.request.patch(origin + '/api/settings', { data: { snap: { grid: false, guides: false } } });
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.locator('.surface canvas').first().waitFor();
}, 45_000);
afterEach(async () => {
  try {
    await page?.close();
    await server?.app.close();
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
  expect(errors).toEqual([]);
}, 30_000);
afterAll(async () => {
  await browser?.close();
});

it('inspects without changing artwork, and maps reflected clicks, drags, handles, marquee and pointer zoom', async () => {
  const { item: b } = await upload('月下山徑.png', art, 175, 220);
  await ready(b.id);
  await btn('黑白明度檢查').click();
  await btn('水平鏡像翻轉').click();
  const bar = page.getByRole('status', { name: '構圖檢查狀態' });
  await bar.waitFor();
  expect(await page.locator('.artist-artwork').evaluate((el) => getComputedStyle(el).filter)).toBe('grayscale(1)');
  const w = 1280,
    px = w - (b.x + b.w / 2),
    py = b.y + b.h / 2;
  await page.mouse.click(px, py);
  await selected(b.id);
  await drag(px, py, -65, 32);
  await expect.poll(() => tile(b.id)).toMatchObject({ x: b.x + 65, y: b.y + 32 });
  const handle = await page.evaluate(() => {
    const a = (window as Win).Konva.stages[0].findOne('.bottom-right')!.getAbsolutePosition();
    return { x: innerWidth - a.x, y: a.y };
  });
  await drag(handle.x, handle.y, -26, 17);
  await expect.poll(async () => (await tile(b.id)).w).toBeGreaterThan(b.w + 10);
  const moved = await tile(b.id);
  await page.mouse.click(600, 610);
  await page.keyboard.down('Shift');
  try {
    await drag(w - moved.x - moved.w - 18, moved.y - 18, moved.w + 36, moved.h + 36);
  } finally {
    await page.keyboard.up('Shift');
  }
  await selected(b.id);
  await page.mouse.move(px, py);
  await page.mouse.wheel(0, -80);
  await expect.poll(async () => page.locator('.zoom').textContent()).not.toBe('100%');
  await shot('1-inspect-gray-flip');
  await bar.getByRole('button', { name: '恢復' }).click();
  await bar.waitFor({ state: 'detached' });
  expect(await btn('水平鏡像翻轉').getAttribute('aria-pressed')).toBe('false');
  expect(await btn('黑白明度檢查').getAttribute('aria-pressed')).toBe('false');
}, 60_000);

it('soft-erases a layer live, persists after reload, restores, undoes one stroke and toggles the mask', async () => {
  const { item: b } = await upload('夜山底圖.png', art, 160, 260),
    { item: u } = await upload('暖光疊色.png', overlay, 470, 235);
  await ready(b.id);
  await ready(u.id);
  const cx = u.x + u.w * 0.62,
    cy = u.y + u.h * 0.5;
  await clickTile(u.id, cx, cy);
  const row = page.getByRole('treeitem', { name: '暖光疊色.png' });
  await row.click({ button: 'right' });
  await page.getByRole('menuitem', { name: '編輯軟邊遮罩' }).click();
  const bar = page.getByRole('toolbar', { name: '軟邊遮罩工具列' });
  await bar.waitFor();
  await expect.poll(() => alpha(cx, cy)).toBe(255);
  await page.mouse.move(cx - 44, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 40, cy, { steps: 14 });
  await expect.poll(() => alpha(cx, cy)).toBeLessThan(12);
  await page.mouse.up();
  const strokes = async () => ((await tile(u.id)).data_json.soft_mask as { strokes: unknown[] })?.strokes.length;
  await expect.poll(strokes).toBe(1);
  await shot('2-soft-mask');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await ready(b.id);
  await page.waitForFunction(() => !!(window as Win).Konva?.stages[0].findOne('.stack-picture'));
  await expect.poll(() => alpha(cx, cy)).toBeLessThan(12);
  await clickTile(u.id, cx + 50, cy + 35);
  await row.getByRole('button', { name: '遮罩縮圖' }).click();
  await bar.getByRole('button', { name: '還原' }).click();
  await drag(cx - 25, cy, 50, 0);
  await expect.poll(strokes).toBe(2);
  await expect.poll(() => alpha(cx, cy)).toBeGreaterThan(245);
  await page.keyboard.press(`${mod}+z`);
  await expect.poll(strokes).toBe(1);
  await expect.poll(() => alpha(cx, cy)).toBeLessThan(12);
  await page.keyboard.press('Escape');
  await row.click({ button: 'right' });
  await page.getByRole('menuitem', { name: '停用遮罩' }).click();
  await expect.poll(() => alpha(cx, cy)).toBe(255);
  await row.click({ button: 'right' });
  await page.getByRole('menuitem', { name: '啟用遮罩' }).click();
  await expect.poll(() => alpha(cx, cy)).toBeLessThan(12);
}, 60_000);

it('cuts a moved square selection into a new PNG with the exact source pixels, then undoes the card', async () => {
  const { item: b } = await upload('溪谷色稿.png', art, 220, 190);
  await ready(b.id);
  await clickTile(b.id, 310, 270);
  await btn('裁切').click();
  const hud = page.getByRole('toolbar', { name: '裁切工具列' });
  await hud.getByRole('button', { name: '1:1' }).click();
  const box = (await page.locator('.crop-box').boundingBox())!;
  await drag(box.x + box.width / 2, box.y + box.height / 2, 26, 12);
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/crop')),
    hud.getByRole('button', { name: '剪成新圖卡' }).click(),
  ]);
  expect(res.status(), await res.text()).toBe(200);
  const { rect } = rest.cropItem.request.shape.body.parse(res.request().postDataJSON()),
    { item, version } = rest.cropItem.response.parse(await res.json());
  expect(version.width).toBe(version.height);
  expect(version.width).toBe(Math.round(rect.w * 360));
  expect(item.id).not.toBe(b.id);
  expect(rect.x).toBeGreaterThan(0.27);
  const png = await (await page.request.get(work + '/blobs/' + version.blob_sha)).body(),
    pixels = await sharp(png).ensureAlpha().raw().toBuffer(),
    reference = await sharp(art)
      .extract({
        left: Math.round(rect.x * 360),
        top: Math.round(rect.y * 240),
        width: version.width!,
        height: version.height!,
      })
      .ensureAlpha()
      .raw()
      .toBuffer();
  expect(pixels.equals(reference)).toBe(true);
  await selected(item.id);
  await ready(item.id);
  await shot('3-crop-card');
  await page.keyboard.press(`${mod}+z`);
  await expect.poll(async () => (await scene()).items.map((i) => i.id)).toEqual([b.id]);
}, 60_000);

it('samples the exact displayed Hex at fractional DPR, copies it and uploads a selectable, undoable palette', async () => {
  const { item } = await upload('山霧參考.png', art, 220, 180);
  await ready(item.id);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await btn('吸色滴管').click();
  const rgb = await pixel(258, 212),
    hex =
      '#' +
      rgb
        .slice(0, 3)
        .map((n) => n.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
  expect(rgb[3]).toBe(255);
  expect(rgb[2]).toBeGreaterThan(rgb[0] + 35);
  await page.mouse.move(258, 212);
  await expect.poll(() => page.locator('.eye-preview span').textContent()).toBe(hex);
  await page.mouse.click(258, 212);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(hex);
  const tray = page.getByRole('complementary', { name: '吸色色票暫存' });
  await tray.getByText(hex, { exact: false }).first().waitFor();
  await page.mouse.click(220 + 256, 180 + 62);
  const [r] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/upload')),
    tray.getByRole('button', { name: '貼成畫布色票卡' }).click(),
  ]);
  const card = rest.upload.response.parse(await r.json());
  await ready(card.item.id);
  await selected(card.item.id);
  const png = await (await page.request.get(work + '/blobs/' + card.version.blob_sha)).body(),
    strip = await sharp(png).extract({ left: 350, top: 4, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
  expect([...strip]).toEqual(rgb.slice(0, 3));
  await shot('4-eyedropper-palette');
  await page.keyboard.press(`${mod}+z`);
  await expect.poll(async () => (await scene()).items.length).toBe(1);
}, 60_000);

it('searches a distant item by title, flies to its center and selects it', async () => {
  const { item: near } = await upload('山徑草稿.png', art, 150, 180),
    { item: far } = await upload('遠方燈塔 · Opal.png', art, 4100, -1950);
  await ready(near.id);
  await page.keyboard.press(`${mod}+k`);
  const d = page.getByRole('dialog', { name: '搜尋畫布' }),
    input = d.getByPlaceholder('搜尋圖片、分組、備註、對話或 PSD 圖層…');
  await input.fill('OPAL');
  await d.getByRole('option', { name: /遠方燈塔/ }).waitFor();
  await shot('5-spotlight-search');
  await input.press('Enter');
  await d.waitFor({ state: 'detached' });
  await selected(far.id);
  await ready(far.id);
  const p = await page.evaluate((id) => {
    const n = (window as Win).Konva.stages[0].findOne('#' + id)!,
      r = n.findOne('Rect')!;
    return r.getAbsoluteTransform().point({ x: r.width() / 2, y: r.height() / 2 });
  }, far.id);
  expect(p.x).toBeCloseTo(640, 0);
  expect(p.y).toBeCloseTo(400, 0);
  await page.getByText('已定位：遠方燈塔 · Opal.png', { exact: true }).waitFor();
}, 60_000);
