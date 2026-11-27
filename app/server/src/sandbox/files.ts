import { lstatSync, realpathSync } from 'node:fs';
import { BRIDGE_PATH, versionSchema } from '@sakkan/shared';
import { filePath, fileRecord } from '../blobs/store.js';
import { decode } from '../db/records.js';
import { directPath, fail, inside } from '../works/paths.js';
import type { WorkHandle } from '../works/catalog.js';

export function pageFile(h: WorkHandle, versionId: string, asset: string) {
  const row = h.db.prepare("SELECT * FROM versions WHERE id=? AND mime='text/html'").get(versionId);
  if (!row) fail(404, '找不到網頁');
  const version = versionSchema.parse(decode(row));
  const file = fileRecord(h, version.blob_sha);
  if (file.mime !== 'text/html' || !file.rel_path.startsWith('pages/')) fail(404, '找不到網頁');
  const segments = asset.split('/');
  // A segment can never be an absolute path, a parent, an alternate stream or a Windows path alias.
  if (segments.some((part) => !part || /[\\:\x00-\x1f]|[. ]$/.test(part))) fail(404, '找不到網頁檔案');
  try {
    const root = realpathSync.native(filePath(h, file));
    const path = segments.reduce(directPath, root);
    const resolved = realpathSync.native(path);
    if (!inside(root, resolved) || !lstatSync(resolved, { throwIfNoEntry: false })?.isFile())
      fail(404, '找不到網頁檔案');
    const media = version.media_json;
    return { root, path: resolved, domains: media && 'csp_domains' in media ? media.csp_domains : [] };
  } catch {
    fail(404, '找不到網頁檔案');
  }
}

// Only look in the preamble, so text such as a comment containing <head> is not mistaken for the element.
export function injectBridge(html: string) {
  const preamble =
    /\s+|<!--[\s\S]*?-->|<\?[^>]*>|<!doctype\s+(?:[^>"']|"[^"]*"|'[^']*')*>|<html(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/iy;
  const head = /<head(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/iy;
  while (preamble.test(html)) head.lastIndex = preamble.lastIndex;
  const preambleEnd = head.lastIndex;
  const end = head.test(html) ? head.lastIndex : preambleEnd;
  return `${html.slice(0, end)}<script src="${BRIDGE_PATH}"></script>${html.slice(end)}`;
}
