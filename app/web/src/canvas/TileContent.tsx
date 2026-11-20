import { Image as KImage, Text } from 'react-konva';
import type { Agent, StrokeData } from '@parallel/shared';
import { titleOf, type Tile } from './geometry';
import { AgentNote } from './AgentNote';
import { Strokes } from './pen/Strokes';
import type { Stroke } from './pen/drawing';
export function TileContent({
  t,
  image,
  strokes,
  draft,
  noteAgent,
  font,
  soft,
}: {
  t: Tile;
  image?: HTMLImageElement;
  strokes?: Stroke[];
  draft?: StrokeData;
  noteAgent?: Agent;
  font: string;
  soft: string;
}) {
  const v = t.current_version;
  return (
    <>
      {image && <KImage listening={false} image={image} width={t.w} height={t.h} cornerRadius={10} />}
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
