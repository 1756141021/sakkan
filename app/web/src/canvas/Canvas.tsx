import { useBackgroundDraft } from '../api/background';
import { useMemo } from 'react';
import { Stage, Layer, Group } from 'react-konva';
import { useSpace } from '../api/workspace';
import { DotGrid } from './DotGrid';
import { visible, type Scene, type Tile, type View } from './geometry';
import { PenProvider, usePen } from './pen/settings';
import { arrangeDrawing, type Drawing } from './pen/drawing';
import { usePenGesture } from './pen/usePenGesture';
import { textBox } from './pen/textStyle';
import { naturalSize, screenPoint } from './pen/geometry';
import { useContextGesture, wheel } from './pointer';
import { TileNode } from './TileNode';
import { useSurface } from './useSurface';
import { Composer } from '../comments/Composer';
import { ThreadList } from '../comments/ThreadList';
import { useThreadList } from '../comments/useThreadList';
import { Bubble } from '../comments/Bubble';
import type { Size } from '../comments/model';
import '../comments/comments.css';

type Pen = ReturnType<typeof usePenGesture>;
function TextInput({ pen, t, view }: { pen: Pen; t?: Tile; view: View }) {
  if (!pen.label || !t || t.id !== pen.label.tile.id) return null;
  const at = screenPoint(pen.label.point, t, view);
  const size = naturalSize(t),
    sx = (t.w / size.width) * view.scale,
    sy = (t.h / size.height) * view.scale;
  return (
    <input
      key={`${pen.label.point.x}:${pen.label.point.y}`}
      autoFocus
      aria-label="標註文字"
      className="pen-input"
      style={{
        left: at.x,
        top: at.y,
        color: pen.label.color,
        background: pen.label.background ?? 'transparent',
        fontSize: pen.label.fontSize,
        padding: pen.label.background ? `${textBox.y}em ${textBox.x}em` : 0,
        borderRadius: `${textBox.radius}em`,
        transformOrigin: 'top left',
        transform: `rotate(${t.rotation}deg) scale(${sx},${sy})`,
      }}
      onBlur={pen.cancel}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          pen.commitText(e.currentTarget.value);
        }
      }}
    />
  );
}
function Overlays({
  scene,
  drawing,
  t,
  view,
  size,
}: {
  scene: Scene;
  drawing: Drawing;
  t?: Tile;
  view: View;
  size: Size;
}) {
  return (
    <>
      {scene.threads.map((t) => {
        const a = scene.agents.find((a) => a.id === t.agent_id);
        return a && <Bubble key={t.id} thread={t} agent={a} view={view} scene={scene} size={size} />;
      })}
      <Composer scene={scene} drawing={drawing} t={t} view={view} size={size} />
    </>
  );
}
function Surface({ scene }: { scene: Scene }) {
  const setting = useBackgroundDraft((s) =>
    s.draft?.id === scene.work.id ? s.draft.setting : scene.work.background_json,
  );
  const view = useSpace((s) => s.view),
    selected = useSpace((s) => s.selected),
    fading = useSpace((s) => s.fading);
  const id = scene.work.id,
    tile = scene.items.find((t) => t.id === selected),
    surface = useSurface(id);
  const { show } = usePen(),
    pen = usePenGesture(id, tile),
    { size, stage } = surface;
  const drawing = useMemo(() => arrangeDrawing(scene.items, show), [scene.items, show]);
  const gesture = useContextGesture(drawing.tiles),
    list = useThreadList();
  return (
    <>
      <div
        className={
          'surface ' + (fading ? 'fading ' : '') + (surface.dragging ? 'dragging' : pen.active ? 'inking' : '')
        }
        onDoubleClick={(e) => {
          const at = { x: e.clientX, y: e.clientY };
          if (e.button === 0 && stage.current && !stage.current.getIntersection(at)) list.show(at);
        }}
        onPointerDownCapture={(e) => {
          gesture.down(e, stage.current);
          if (!e.isPropagationStopped()) pen.down(e, stage.current);
        }}
        onPointerMove={(e) => {
          if (!gesture.move(e) && !pen.move(e)) surface.move(e);
        }}
        onPointerUp={(e) => {
          gesture.up(e);
          pen.up(e);
          surface.end();
        }}
        onPointerCancel={() => {
          gesture.cancel();
          pen.cancel();
          surface.end();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={surface.drop}
      >
        <DotGrid view={view} setting={setting} />
        <Stage {...size} ref={stage} onPointerDown={surface.down} onWheel={wheel}>
          <Layer>
            <Group x={view.x} y={view.y} scaleX={view.scale} scaleY={view.scale}>
              {drawing.tiles
                .filter((t) => visible(t, view, size.width, size.height))
                .map((t) => (
                  <TileNode
                    key={t.id}
                    t={t}
                    id={id}
                    scale={view.scale}
                    selected={t.id === selected}
                    strokes={drawing.strokes.get(t.id)}
                    draft={t.id === selected && pen.active ? pen.draft : undefined}
                    inking={t.id === selected && pen.active}
                  />
                ))}
            </Group>
          </Layer>
        </Stage>
        <span className={'empty-hint ' + (scene.items.length ? 'invisible' : '')}>
          把圖片拖進來，或按右鍵跟 agent 說話
        </span>
      </div>
      {list.at && <ThreadList scene={scene} at={list.at} size={size} choose={list.choose} close={list.close} />}
      <TextInput pen={pen} t={tile} view={view} />
      <Overlays scene={scene} drawing={drawing} t={tile} view={view} size={size} />
    </>
  );
}
export function Canvas({ scene }: { scene: Scene }) {
  return (
    <PenProvider id={scene.work.id}>
      <Surface scene={scene} />
    </PenProvider>
  );
}
