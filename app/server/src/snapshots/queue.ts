import { isMarkdown, pageUrl } from '@sakkan/shared';
import { setPoster } from '../blobs/store.js';
import { setMarkdownHeight } from './markdown-height.js';
import type { Catalog, WorkHandle } from '../works/catalog.js';

export interface SnapshotBrowser {
  capture(
    url: string,
    viewport: { width: number; height: number },
    onMeasure?: (height: number) => void,
  ): Promise<Buffer>;
  close(): Promise<void>;
}
type Job = { work: string; version: string };

export class SnapshotQueue {
  private waiting: Job[] = [];
  private unsubscribe?: () => void;
  private active?: Promise<void>;
  private browser?: SnapshotBrowser;
  private cooling?: Promise<void>;
  private idle?: ReturnType<typeof setTimeout>;
  private stopped = false;

  constructor(
    private readonly works: Catalog,
    private readonly origin: string,
    private readonly launch: () => Promise<SnapshotBrowser | undefined>,
    private readonly log: (message: string) => void = console.warn,
  ) {}

  start() {
    if (this.stopped || this.unsubscribe) return;
    this.unsubscribe = this.works.subscribe((h, event) => {
      if (event.type === 'version.created' && event.payload.mime === 'text/html') this.enqueue(h, event.payload.id);
    });
    for (const h of this.works.workHandles()) {
      for (const row of h.db.prepare("SELECT id FROM versions WHERE mime='text/html' AND poster_sha IS NULL").iterate())
        this.enqueue(h, String(row.id));
    }
  }

  async drain() {
    await this.active;
  }

  async close() {
    this.stop();
    clearTimeout(this.idle);
    await this.closeBrowser();
    await this.drain();
    await this.cooling;
    // A pending launch may have acquired a browser while shutdown waited.
    await this.closeBrowser();
  }

  private stop() {
    this.stopped = true;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.waiting = [];
  }

  private enqueue(h: WorkHandle, version: string) {
    if (this.stopped) return;
    clearTimeout(this.idle);
    this.waiting.push({ work: h.id, version });
    this.active ??= Promise.resolve().then(() => this.run());
  }

  private async run() {
    await this.cooling;
    try {
      for (const job of this.waiting) {
        if (this.stopped) return;
        try {
          await this.capture(job);
        } catch (error) {
          if (!this.stopped && (error as { statusCode?: number })?.statusCode !== 409)
            this.log(`網頁版本 ${job.version} 的預覽圖拍攝失敗：${String(error)}`);
        }
      }
    } finally {
      this.waiting = [];
      this.active = undefined;
      if (this.browser && !this.stopped)
        this.idle = setTimeout(() => {
          this.cooling = this.closeBrowser();
        }, 60_000).unref();
    }
  }

  private async capture({ work, version }: Job) {
    const h = this.works.get(work);
    const row = h.db
      .prepare("SELECT width,height,media_json FROM versions WHERE id=? AND mime='text/html' AND poster_sha IS NULL")
      .get(version);
    if (!row) return;
    this.browser ??= await this.launch();
    if (!this.browser) {
      if (!this.stopped) this.log('找不到可用的 Chrome、Edge 或 SAKKAN_CHROME，已停用網頁預覽圖拍攝');
      this.stop();
      return;
    }
    if (this.stopped) return;
    const url = pageUrl(this.origin, work, version);
    const viewport = {
      width: Math.min(Number(row.width ?? 1280), 2048),
      height: Math.min(Number(row.height ?? 800), 2048),
    };
    const meta = row.media_json ? JSON.parse(String(row.media_json)) : null;
    const bytes =
      isMarkdown(meta) && meta.auto_height
        ? await this.browser.capture(url, viewport, (height) => {
            if (!this.stopped) setMarkdownHeight(h, version, height);
          })
        : await this.browser.capture(url, viewport);
    if (!this.stopped) await setPoster(h, version, bytes);
  }

  private async closeBrowser() {
    const browser = this.browser;
    this.browser = undefined;
    try {
      await browser?.close();
    } catch (error) {
      this.log(`網頁預覽圖瀏覽器關閉失敗：${String(error)}`);
    }
  }
}
