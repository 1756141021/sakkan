import type { AskRequest } from '@sakkan/shared';
import { cancelPermission, createPermission } from '../db/permissions-ask.js';
import { debugError, debugLog } from '../debug-log.js';
import type { WorkHandle } from '../works/catalog.js';

// One scope per managed turn: no pending callbacks can survive into the next turn.
export class PermissionWait {
  private readonly lifecycle = new AbortController();
  constructor(
    private h: WorkHandle,
    private session: string,
    private subject: string,
  ) {}

  ask(request: AskRequest): Promise<string | null> {
    const signal = request.signal ? AbortSignal.any([request.signal, this.lifecycle.signal]) : this.lifecycle.signal;
    if (signal.aborted) return Promise.resolve(null);
    return new Promise((resolve) => {
      createPermission(this.h, this.session, request, (id) => {
        debugLog('agent', `權限詢問跳出 ${this.subject} request=${id} 類型=${request.kind}`);
        this.watch(id, signal, request, resolve);
      });
    });
  }

  private watch(id: string, signal: AbortSignal, request: AskRequest, resolve: (choice: string | null) => void) {
    const finish = (choice: string | null, status?: 'cancelled' | 'expired') => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      unsubscribe();
      try {
        if (status) cancelPermission(this.h, id, status);
      } catch (error) {
        debugError(error, `未能更新權限詢問 ${this.subject} request=${id}`);
        console.error('未能更新權限詢問，請檢查作品資料庫');
      } finally {
        const label = request.options.find((option) => option.id === choice)?.label;
        debugLog(
          'agent',
          `權限詢問結果 ${this.subject} request=${id} 選擇=${choice ?? status ?? '未選擇'}${label ? `（${label}）` : ''}`,
        );
        resolve(choice);
      }
    };
    const abort = () => finish(null, 'cancelled');
    const { timeout_ms: timeout } = request;
    const timer = timeout === undefined ? undefined : setTimeout(() => finish(null, 'expired'), timeout).unref();
    const unsubscribe = this.h.observe((event) => {
      if (event.type === 'permission.updated' && event.payload.id === id) finish(event.payload.choice);
    });
    signal.addEventListener('abort', abort, { once: true });
  }

  close() {
    this.lifecycle.abort();
  }
}
