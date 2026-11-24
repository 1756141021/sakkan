import type { BridgeMessage } from '@parallel/shared';

// This function is served as plain JavaScript; keep all its runtime dependencies inside it.
export function bridgeScript(origins: string[]) {
  return `(${installBridge.toString()})(${JSON.stringify(origins)});`;
}

function installBridge(origins: string[]) {
  const target = window.parent;
  let origin: string | undefined;
  if (target !== window) {
    const ancestor = location.ancestorOrigins?.[0];
    const referrer = URL.canParse(document.referrer) ? new URL(document.referrer).origin : undefined;
    const candidate = ancestor ?? referrer;
    if (candidate && origins.includes(candidate)) origin = candidate;
  }
  const bridge = {
    send(data: BridgeMessage) {
      if (origin) target.postMessage(data, origin);
    },
    ready() {
      (window as Window & { __parallelReady?: boolean }).__parallelReady = true;
      bridge.send({ type: 'parallel:ready' });
    },
  };
  if (document.readyState === 'complete') bridge.ready();
  else addEventListener('load', bridge.ready, { once: true });
  if (!origin) return;
  addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') bridge.send({ type: 'parallel:key', key: 'Escape' });
    },
    true,
  );
  addEventListener('message', (event) => {
    if (event.source !== target || event.origin !== origin) return;
    const data = event.data as Partial<BridgeMessage> | null;
    if (data?.type !== 'parallel:capture' || typeof data.id !== 'string') return;
    const id = data.id;
    requestAnimationFrame(() => {
      const threshold = window.innerWidth * window.innerHeight * 0.8;
      let png: string | null = null;
      for (const canvas of document.querySelectorAll('canvas')) {
        const rect = canvas.getBoundingClientRect();
        const w = Math.max(0, Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0));
        const h = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0));
        if (!threshold || w * h < threshold) continue;
        try {
          const url = canvas.toDataURL('image/png');
          if (url.startsWith('data:image/png;base64,')) {
            png = url;
            break;
          }
        } catch {
          // The canvas may contain cross-origin pixels.
        }
      }
      bridge.send({ type: 'parallel:captured', id, png });
    });
  });
}
