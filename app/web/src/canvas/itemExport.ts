import { api, route } from '../api/client';
import { remove, run, toast } from '../api/workspace';
import { duplicate } from './actions';
import type { Scene, Tile } from './geometry';
import { loadImage } from './layerAssets';
import { original } from './media/assets';
import { decodeFrame } from './media/animated';
import { copyFrame, pngBlob } from './media/frames';
import { mediaTile } from './media/session';
import type { ItemAction } from './shortcuts';

const takeOut = ['download', 'clipboard', 'reveal'] as const;
export function itemActions(t: Tile) {
  const version = t.current_version;
  if (!mediaTile(t) || !version) return [];
  return takeOut.filter((action) =>
    action === 'download' ? version.downloadable !== false : action === 'clipboard' ? t.kind === 'image' : true,
  );
}
export function runItemAction(action: ItemAction, scene: Scene, t: Tile) {
  const params = { id: scene.work.id, item_id: t.id };
  if (action === 'delete') return run(() => remove(params.id, t.id));
  if (action === 'duplicate') {
    if (t.kind !== 'stroke') run(() => duplicate(scene, t));
    return;
  }
  if (!itemActions(t).includes(action)) return;
  if (action === 'download') {
    const link = document.createElement('a');
    link.href = route('downloadItem', params);
    link.download = '';
    link.click();
  } else if (action === 'reveal') run(() => api('revealItem', { params }));
  else
    run(async () => {
      try {
        await copyOriginalImage(original(params.id, t));
        toast('已複製');
      } catch (error) {
        throw new Error(`複製失敗：${error instanceof Error ? error.message : '無法寫入剪貼簿'}`);
      }
    });
}
function animatedPng(data: ArrayBuffer) {
  const chunks = new DataView(data);
  // The animation control chunk must precede the first image data chunk.
  for (let at = 8; at + 12 <= data.byteLength;) {
    const id = chunks.getUint32(at + 4);
    if (id === 0x6163544c) return true; // acTL
    if (id === 0x49444154) return false; // IDAT
    at += 12 + chunks.getUint32(at);
  }
  return false;
}
async function firstPngFrame(data: ArrayBuffer) {
  const decoder = new ImageDecoder({ data, type: 'image/png', preferAnimation: true });
  try {
    await decoder.tracks.ready;
    let canvas!: HTMLCanvasElement;
    await decodeFrame(decoder, 0, (frame) => {
      canvas = copyFrame(frame, frame.displayWidth, frame.displayHeight);
    });
    return await pngBlob(canvas);
  } finally {
    decoder.close();
  }
}
async function originalPng(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw Error(`無法讀取原檔（${response.status}）`);
  const blob = await response.blob();
  if (blob.type === 'image/png') {
    const data = await blob.arrayBuffer();
    if (!animatedPng(data)) return blob;
    if (typeof ImageDecoder !== 'undefined' && (await ImageDecoder.isTypeSupported(blob.type)))
      return firstPngFrame(data);
  }
  const src = URL.createObjectURL(blob);
  try {
    const image = await loadImage(src).catch(() => {
      throw Error('瀏覽器無法解碼原圖');
    });
    // Canvas draws the default frame of animated <img> sources; use the original's intrinsic pixels, not tile size.
    return await pngBlob(copyFrame(image, image.naturalWidth, image.naturalHeight));
  } finally {
    URL.revokeObjectURL(src);
  }
}
export async function copyOriginalImage(url: string) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw Error('瀏覽器不支援寫入圖片剪貼簿');
  const png = originalPng(url);
  void png.catch(() => {});
  try {
    // Call write in the user gesture; browsers may expire activation while the original loads.
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  } catch (error) {
    if (error instanceof Error && error.name === 'NotAllowedError') throw Error('瀏覽器未允許寫入剪貼簿');
    await png; // Surface the conversion failure rather than the generic rejection from Clipboard.write.
    throw error;
  }
}
