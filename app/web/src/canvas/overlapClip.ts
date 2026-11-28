import { createElement, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type Konva from 'konva';
import { Image as KImage } from 'react-konva';
import { useStore } from 'zustand';
import { bounds, visibleLayers, type ImageLayer } from '@sakkan/shared';
import { opacityOf, resolution, type Tile } from './geometry';
import { imageUrl, loadImage } from './layerAssets';
import { compositeOp, type PaintStack } from './overlapLayers';
import { useMediaSession, type TilePosition } from './media/session';

const canvas = () => document.createElement('canvas');
function allocated(c: HTMLCanvasElement, w: number, h: number) {
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.resetTransform();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, w, h);
  return ctx;
}
const angle = (degrees: number) => (degrees * Math.PI) / 180;
const cap = (w: number, h: number, scale: number) => Math.min(scale, 2048 / Math.max(w, h));
type Texture = { pixels: HTMLCanvasElement | HTMLImageElement; color?: HTMLCanvasElement };
type Input = { key: string; images: { url: string; opacity: number }[]; color: boolean };
async function textures(inputs: Input[]) {
  return new Map(
    await Promise.all(
      inputs.map(async ({ key, images, color }) => {
        const decoded = await Promise.all(images.map((i) => loadImage(i.url)));
        let pixels: Texture['pixels'] = decoded[0];
        if (images.length > 1) {
          const c = canvas(),
            ctx = allocated(c, pixels.width, pixels.height);
          decoded.forEach((img, i) => {
            ctx.globalAlpha = images[i].opacity;
            ctx.drawImage(img, 0, 0, c.width, c.height);
          });
          pixels = c;
        }
        const texture: Texture = { pixels };
        if (color) {
          // Photoshop clips change colour within the base coverage; they never accumulate alpha on soft edges.
          // Unassociate colour ONCE on decode. The per-frame path only performs native canvas draws.
          const plane = canvas(),
            ctx = allocated(plane, pixels.width, pixels.height);
          ctx.drawImage(pixels, 0, 0);
          const rgba = ctx.getImageData(0, 0, plane.width, plane.height);
          for (let i = 3; i < rgba.data.length; i += 4) rgba.data[i] = 255;
          ctx.putImageData(rgba, 0, 0);
          texture.color = plane;
        }
        return [key, texture] as const;
      }),
    ),
  );
}
function drawTile(ctx: CanvasRenderingContext2D, t: TilePosition, img: CanvasImageSource) {
  ctx.save();
  ctx.translate(t.x, t.y);
  ctx.rotate(angle(t.rotation));
  ctx.drawImage(img, 0, 0, t.w, t.h);
  ctx.restore();
}
function render(
  stack: PaintStack,
  images: Map<string, Texture>,
  positions: ReadonlyMap<string, TilePosition>,
  scale: number,
  out: HTMLCanvasElement,
  scratch: HTMLCanvasElement,
) {
  const pos = (t: Tile) => positions.get(t.id) ?? t;
  const units = stack.units.filter((u) => !u.base.hidden && images.has(u.base.id));
  if (!units.length) return;
  const boxes = units.map((u) => bounds(pos(u.base))),
    x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y));
  const w = Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h = Math.max(...boxes.map((b) => b.y + b.h)) - y;
  if (!(w > 0 && h > 0)) return;
  const s = cap(w, h, scale),
    ctx = allocated(out, Math.max(1, Math.ceil(w * s)), Math.max(1, Math.ceil(h * s)));
  ctx.scale(out.width / w, out.height / h);
  ctx.translate(-x, -y);
  for (const { base, clips } of units) {
    const b = pos(base),
      image = images.get(base.id)!;
    let raster: CanvasImageSource = image.pixels;
    if (clips.length && image.color) {
      const k = cap(b.w, b.h, scale),
        c = allocated(scratch, Math.max(1, Math.ceil(b.w * k)), Math.max(1, Math.ceil(b.h * k)));
      c.scale(scratch.width / b.w, scratch.height / b.h);
      c.drawImage(image.color, 0, 0, b.w, b.h);
      c.save();
      c.rotate(-angle(b.rotation));
      c.translate(-b.x, -b.y);
      for (const t of clips) {
        const tex = images.get(t.id);
        if (t.hidden || !tex) continue;
        c.globalAlpha = opacityOf(t);
        c.globalCompositeOperation = compositeOp(t);
        drawTile(c, pos(t), tex.pixels);
      }
      c.restore();
      c.globalCompositeOperation = 'destination-in';
      c.drawImage(image.pixels, 0, 0, b.w, b.h);
      raster = scratch;
    }
    ctx.globalAlpha = opacityOf(base);
    ctx.globalCompositeOperation =
      stack.group?.blend_mode && stack.group.blend_mode !== 'pass through' ? compositeOp(base) : 'source-over';
    drawTile(ctx, b, raster);
  }
  return { x, y, width: w, height: h };
}
/** Render at the original z position. Hit rectangles, selections and handles stay at each tile's true transform. */
export function StackPicture({
  work,
  stack,
  scale,
  stacks,
  tiles,
}: {
  work: string;
  stack: PaintStack;
  scale: number;
  stacks: Map<string, ImageLayer[]>;
  tiles: Tile[];
}) {
  const session = useMediaSession()!,
    positions = useStore(session.state, (s) => s.positions);
  const inputs = stack.units.flatMap(({ base, clips }) =>
    [base, ...clips].flatMap((t) => {
      const sha = t.current_version?.poster_sha ?? t.current_version?.blob_sha;
      if (!sha || t.hidden) return [];
      const quality = resolution(Math.max(t.w, t.h), scale, devicePixelRatio, false);
      return [
        {
          key: t.id,
          color: t === base && !!clips.length,
          images: [
            { url: imageUrl(work, sha, quality), opacity: 1 },
            ...visibleLayers(stacks.get(t.id) ?? []).map((l) => ({
              url: imageUrl(work, l.blob_sha, quality),
              opacity: l.opacity,
            })),
          ],
        },
      ];
    }),
  );
  const signature = JSON.stringify(inputs),
    [loaded, setLoaded] = useState<{ signature: string; map: Map<string, Texture> } | null>(null);
  useEffect(() => {
    let live = true;
    void textures(JSON.parse(signature))
      .then((map) => {
        if (live) setLoaded({ signature, map });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [signature]);
  const [out] = useState(canvas),
    [scratch] = useState(canvas),
    image = useRef<Konva.Image>(null);
  const arranged = useMemo(() => new Map(tiles.map((t) => [t.id, t])), [tiles]);
  useLayoutEffect(() => {
    if (!image.current) return;
    const live = new Map<string, TilePosition>();
    for (const { base, clips } of stack.units)
      for (const t of [base, ...clips]) live.set(t.id, positions.get(t.id) ?? arranged.get(t.id) ?? t);
    const rect =
      loaded?.signature === signature && render(stack, loaded.map, live, scale * devicePixelRatio, out, scratch);
    image.current.visible(!!rect);
    if (rect) image.current.setAttrs({ ...rect, image: out });
    image.current.getLayer()?.batchDraw();
  }, [stack, signature, positions, arranged, scale, out, scratch, loaded]);
  const blend = stack.group?.blend_mode;
  return createElement(KImage, {
    ref: image,
    image: out,
    listening: false,
    opacity: stack.group?.opacity ?? 1,
    globalCompositeOperation:
      blend && blend !== 'pass through'
        ? blend === 'normal'
          ? 'source-over'
          : blend
        : compositeOp(stack.units[0].base),
  });
}
