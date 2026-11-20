import { useEffect, useState } from 'react';
import type { ImageLayer, THUMB_SIZES } from '@parallel/shared';
import { asset } from '../api/client';
import { byZ } from './geometry';
export function versionLayers(layers: ImageLayer[], version: string | null) {
  return layers.filter((l) => !l.archived_at && l.base_version_id === version).sort(byZ);
}
export type Quality = 'original' | (typeof THUMB_SIZES)[number];
export function imageUrl(id: string, sha: string, size: Quality) {
  return size === 'original' ? asset('getBlob', { id, sha }) : asset('getThumb', { id, sha, size });
}
export async function loadImage(url: string) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}
export function useImage(url: string) {
  const [source, setSource] = useState<{ url: string; img: HTMLImageElement } | null>(null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    loadImage(url)
      .then((img) => {
        if (live) setSource({ url, img });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [url]);
  return source?.url === url ? source.img : undefined;
}
