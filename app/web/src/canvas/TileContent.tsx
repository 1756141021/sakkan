import type { ReactNode } from 'react';
import { Image as KImage, Text } from 'react-konva';
import { imageUrl, useImage, type Quality } from './layerAssets';
import { visibleLayers, type Agent, type ImageLayer, type StrokeData } from '@parallel/shared';
import { titleOf, type Tile } from './geometry';
import { AgentNote } from './AgentNote';
import { Strokes } from './pen/Strokes';
import type { Stroke } from './pen/drawing';
function Overlay({ url, img, t, opacity }: { url: string; img?: HTMLImageElement; t: Tile; opacity: number }) {
  const preview = useImage(img ? '' : url);
  return (
    <KImage listening={false} image={img ?? preview} width={t.w} height={t.h} cornerRadius={10} opacity={opacity} />
  );
}
export function TileContent({
  t,
  picture,
  id,
  layers,
  captureLayers,
  quality,
  strokes,
  draft,
  noteAgent,
  font,
  soft,
  captionOffset,
}: {
  t: Tile;
  id: string;
  layers?: ImageLayer[];
  captureLayers?: Map<string, HTMLImageElement>;
  quality: Quality;
  picture: ReactNode;
  strokes?: Stroke[];
  draft?: StrokeData;
  noteAgent?: Agent;
  font: string;
  soft: string;
  captionOffset: number;
}) {
  const v = t.current_version;
  return (
    <>
      {picture}
      {layers &&
        visibleLayers(layers).map((l) => (
          <Overlay
            key={l.id}
            t={t}
            opacity={l.opacity}
            url={imageUrl(id, l.blob_sha, quality)}
            img={captureLayers?.get(l.id)}
          />
        ))}
      {strokes?.length || draft ? <Strokes t={t} strokes={strokes} draft={draft} font={font} /> : null}
      {noteAgent ? (
        <AgentNote t={t} agent={noteAgent} />
      ) : (
        <>
          {t.kind === 'note' && (
            <Text
              listening={false}
              text={String(t.data_json.text ?? '備註')}
              width={t.w}
              height={t.h}
              padding={12}
              fill={soft}
              fontFamily={font}
              fontSize={14}
            />
          )}
          <Text
            name="caption"
            listening={false}
            y={t.h + 8}
            offsetY={-captionOffset}
            text={titleOf(t) + (v ? `  ·  v${v.num}` : '')}
            fontSize={13}
            fontFamily={font}
            fill={soft}
            width={Math.max(t.w, 50)}
            ellipsis
            wrap="none"
          />
        </>
      )}
    </>
  );
}
