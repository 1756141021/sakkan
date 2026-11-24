import { HOST, HTML_PORT } from './constants.js';
export type BridgeMessage =
  | { type: 'parallel:ready' }
  | { type: 'parallel:key'; key: 'Escape' }
  | { type: 'parallel:capture'; id: string }
  | { type: 'parallel:captured'; id: string; png: string | null };
export const BRIDGE_PATH = '/_parallel/bridge.js';
export function sandboxOrigin(hostname: string) {
  return `http://${hostname === HOST ? 'localhost' : HOST}:${HTML_PORT}`;
}
export function pageUrl(origin: string, workId: string, versionId: string) {
  return `${origin}/p/${encodeURIComponent(workId)}/${encodeURIComponent(versionId)}/index.html`;
}
