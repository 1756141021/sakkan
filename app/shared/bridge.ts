import { HOST, HTML_PORT } from './constants.js';
export type BridgeMessage =
  | { type: 'sakkan:ready' }
  | { type: 'sakkan:key'; key: 'Escape' }
  | { type: 'sakkan:capture'; id: string }
  | { type: 'sakkan:captured'; id: string; png: string | null };
export const BRIDGE_PATH = '/_sakkan/bridge.js';
export function sandboxOrigin(hostname: string) {
  return `http://${hostname === HOST ? 'localhost' : HOST}:${HTML_PORT}`;
}
export function pageUrl(origin: string, workId: string, versionId: string) {
  return `${origin}/p/${encodeURIComponent(workId)}/${encodeURIComponent(versionId)}/index.html`;
}
