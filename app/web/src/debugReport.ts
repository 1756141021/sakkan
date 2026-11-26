import type { RequestOf } from '@sakkan/shared';
import { api } from './api/client';

type Source = RequestOf<'postDebugLog'>['body']['source'];
let enabled = false;

export function setDebugReports(debug: boolean) {
  enabled = debug;
}
function report(source: Source, message: string) {
  if (!enabled || !message) return;
  // Do not use workspace.run: reporting failure must not create another failure capsule.
  void api('postDebugLog', { body: { source, message: message.slice(0, 8192) } }, true).catch(() => {});
}
export function reportFailure(message: string) {
  report('notice', message);
}
export function bindDebugReports(target: EventTarget) {
  const onError = (e: Event) => {
    const { error, message, filename, lineno, colno } = e as ErrorEvent;
    report(
      'error',
      error instanceof Error
        ? error.stack || error.message
        : [message, filename && `${filename}:${lineno}:${colno}`].filter(Boolean).join(' '),
    );
  };
  const onRejection = (e: Event) => {
    const { reason } = e as PromiseRejectionEvent;
    report(
      'unhandledrejection',
      reason instanceof Error
        ? reason.stack || reason.message
        : typeof reason === 'string'
          ? reason
          : 'Promise 被拒絕，未提供錯誤訊息',
    );
  };
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
  };
}
