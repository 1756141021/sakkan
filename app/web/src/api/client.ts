import {
  eventNames,
  workSummaryEventSchema,
  eventSchema,
  rest,
  type CanvasEvent,
  type Endpoint,
  type RequestOf,
  type ResponseOf,
} from '@sakkan/shared';

import { ApiError } from './apiError';
import { loadInputs, preserveUnknownInputs } from '../input/store';
import { loadSnapSettings } from './snapState';
const mock = import.meta.env.VITE_CANVAS_MOCK === '1' ? await import('./mock') : null;
type Upload = Exclude<RequestOf<'upload'>['body'], { kind: 'url' }>;
type FrameFields = Pick<Upload, 'source_version_id' | 'at_sec'>;
function uploadForm(file: Blob, name: string, kind: Upload['kind'], fields: FrameFields) {
  const form = new FormData();
  form.set('kind', kind);
  if (fields.source_version_id !== undefined) form.set('source_version_id', fields.source_version_id);
  if (fields.at_sec !== undefined) form.set('at_sec', String(fields.at_sec));
  form.set('bytes', file, name);
  return form;
}
export async function uploadFile(id: string, file: File, clipboard: boolean, fields: FrameFields = {}) {
  const kind = clipboard ? 'clipboard' : 'file';
  if (mock) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const body = { ...fields, bytes, mime: file.type };
    return api('upload', {
      params: { id },
      body: clipboard ? { ...body, kind: 'clipboard' } : { ...body, kind: 'file', name: file.name },
    });
  }
  const response = await fetch(route('upload', { id }), {
    method: 'POST',
    body: uploadForm(file, file.name, kind, fields),
  });
  return parseResponse('upload', response);
}
export function route(key: Endpoint, params: Record<string, string | number> = {}) {
  return rest[key].path.replace(/:(\w+)/g, (_, name: string) => encodeURIComponent(params[name]));
}
export function asset(key: 'getThumb' | 'getBlob' | 'getCover', params: Record<string, string | number>) {
  return mock ? mock.asset(key, params) : route(key, params);
}
let settingsRevision = 0;
function applySettings(settings: ResponseOf<'patchSettings'>) {
  loadInputs(settings.inputs);
  loadSnapSettings(settings.snap);
}
export async function api<K extends Endpoint>(key: K, input: RequestOf<K>, keepalive = false): Promise<ResponseOf<K>> {
  const revision = settingsRevision;
  if (key === 'patchSettings') {
    const { body } = input as RequestOf<'patchSettings'>;
    const result = await call(
      'patchSettings',
      { body: body.inputs ? { ...body, inputs: preserveUnknownInputs(body.inputs) } : body },
      keepalive,
    );
    settingsRevision++;
    applySettings(result);
    return result as ResponseOf<K>;
  }
  const result = await call(key, input, keepalive);
  if (key === 'getSettings' && revision === settingsRevision) applySettings(result as ResponseOf<'getSettings'>);
  return result;
}
async function call<K extends Endpoint>(key: K, input: RequestOf<K>, keepalive: boolean): Promise<ResponseOf<K>> {
  const endpoint = rest[key];
  const request = endpoint.request.parse(input);
  if (mock) return endpoint.response.parse(await mock.dispatch(key, request)) as ResponseOf<K>;
  const params = 'params' in request ? request.params : {};
  const query = new URLSearchParams();
  if ('query' in request && request.query) {
    for (const [key, value] of Object.entries(request.query)) {
      if (value !== undefined) query.set(key, String(value));
    }
  }
  let body: BodyInit | undefined;
  const headers: Record<string, string> = {};
  if ('body' in request) {
    const b = request.body;
    if (b instanceof Uint8Array) {
      const type = key === 'putCover' ? 'image/png' : 'application/octet-stream';
      body = new Blob([new Uint8Array(b)], { type });
      headers['Content-Type'] = type;
    } else if (key === 'upload' && 'kind' in b && b.kind !== 'url') {
      const { body: b } = rest.upload.request.parse(request);
      if (b.kind === 'url') throw Error('無效的檔案');
      body = uploadForm(
        new Blob([new Uint8Array(b.bytes)], { type: b.mime }),
        'name' in b ? b.name : 'clipboard.png',
        b.kind,
        b,
      );
    } else {
      body = JSON.stringify(b);
      headers['Content-Type'] = 'application/json';
    }
  }
  const response = await fetch(route(key, params) + (query.size ? `?${query}` : ''), {
    method: endpoint.method,
    headers,
    body,
    keepalive,
  });
  return parseResponse(key, response);
}
async function parseResponse<K extends Endpoint>(key: K, response: Response): Promise<ResponseOf<K>> {
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    const batch =
      response.status === 409 && (key === 'moveItems' || key === 'archiveItems')
        ? rest.moveItems.errors[409].safeParse(detail)
        : null;
    throw new ApiError(
      detail.reason ??
        (response.status === 409 ? '資料已變更，請重新操作' : (detail.message ?? `請求失敗（${response.status}）`)),
      response.status,
      detail.conflict_id,
      batch?.success ? batch.data.latest : undefined,
    );
  }
  return rest[key].response.parse(await response.json()) as ResponseOf<K>;
}
export function workEvents(receive: (event: ResponseOf<'globalEvents'>) => void, refresh: () => void) {
  if (mock) return mock.listenWorks(receive);
  let source: EventSource | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  function connect() {
    source = new EventSource(route('globalEvents'));
    source.addEventListener('work.summary', (message: MessageEvent<string>) => {
      try {
        receive(workSummaryEventSchema.parse(JSON.parse(message.data)));
      } catch {
        refresh();
      }
    });
    // The stream has no replay, including changes made before the first connection opened.
    source.onopen = refresh;
    source.onerror = () => {
      source?.close();
      if (!closed) retry = setTimeout(connect, 1000);
    };
  }
  connect();
  return () => {
    closed = true;
    if (retry) clearTimeout(retry);
    source?.close();
  };
}
export function events(id: string, initial: number, receive: (event: CanvasEvent) => void) {
  if (mock) return mock.listen(id, receive);
  let seq = initial,
    source: EventSource,
    retry: ReturnType<typeof setTimeout>,
    closed = false;
  function connect() {
    source = new EventSource(`${route('events', { id })}?after=${seq}`);
    const handle = (message: MessageEvent<string>) => {
      try {
        const event = eventSchema.parse(JSON.parse(message.data));
        if (event.seq <= seq && event.type !== 'snapshot.reset') return;
        seq = event.seq;
        receive(event);
      } catch {
        receive({ type: 'snapshot.reset', payload: {}, seq });
      }
    };
    eventNames.forEach((name) => source.addEventListener(name, handle));
    source.onerror = () => {
      source.close();
      if (!closed) retry = setTimeout(connect, 1000);
    };
  }
  connect();
  return () => {
    closed = true;
    clearTimeout(retry);
    source.close();
  };
}
