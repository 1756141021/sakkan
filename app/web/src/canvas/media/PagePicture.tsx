import { useState } from 'react';
import { useStore } from 'zustand';
import { Group, Rect, Text, Circle, Ellipse, Line } from 'react-konva';
import { token } from '../../ui/components';
import { useImage } from '../layerAssets';
import { titleOf, type Tile } from '../geometry';
import { mediaKey } from './session';
import { Picture, Pill } from './Picture';
import { posterUrl, posterFrame } from './assets';
import type { MediaModule, PictureProps } from './frames';

function PagePicture({ id, t, quality, scale, session }: PictureProps) {
  const [hover, setHover] = useState(false);
  const key = mediaKey(t);
  const frame = useStore(session.state, (s) => s.pageFrames.get(key));
  const poster = useImage(posterUrl(id, t, quality));
  const image = frame?.image ?? poster;
  return (
    <Group onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      {image ? (
        <>
          <Rect width={t.w} height={t.h} fill="transparent" />
          <Picture t={t} image={image} />
          <Pill
            x={t.w - 8 / scale}
            y={8 / scale}
            scale={scale}
            text={hover ? '雙擊操作' : '網頁'}
            color={token('text-soft')}
            right
          />
        </>
      ) : (
        <Placeholder t={t} scale={scale} />
      )}
    </Group>
  );
}
function Placeholder({ t, scale }: { t: Tile; scale: number }) {
  const text = (value: string, y: number, fontSize: number, fill: string) => (
    <Text
      x={(-t.w * scale) / 2}
      y={y}
      width={t.w * scale}
      text={value}
      align="center"
      wrap="none"
      ellipsis
      fontSize={fontSize}
      fill={fill}
      fontFamily={token('font-family')}
    />
  );
  const soft = token('text-soft');
  return (
    <>
      <Rect
        width={t.w}
        height={t.h}
        cornerRadius={10}
        fill={token('glass')}
        stroke={token('line')}
        strokeWidth={1 / scale}
      />
      {t.h * scale >= 63 && t.w * scale >= 64 && (
        <Group x={t.w / 2} y={t.h / 2} scaleX={1 / scale} scaleY={1 / scale} listening={false}>
          <Circle y={-17} radius={9} stroke={soft} strokeWidth={1.5} />
          <Ellipse y={-17} radiusX={4} radiusY={9} stroke={soft} strokeWidth={1.5} />
          <Line points={[-9, -17, 9, -17]} stroke={soft} strokeWidth={1.5} />
          {text(titleOf(t), 0, 13, token('text'))}
          {text('雙擊開啟', 20, 11, token('text-faint'))}
        </Group>
      )}
    </>
  );
}
export const pageMedia: MediaModule = { Picture: PagePicture, frame: posterFrame };
