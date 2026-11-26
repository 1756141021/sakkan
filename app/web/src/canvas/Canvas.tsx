import { useBackgroundDraft } from '../api/background';
import { LayerPanel } from './LayerPanel';
import { CanvasTiles } from './CanvasTiles';
import { usePresence } from './usePresence';
import { useAgentView } from '../api/agentView';
import { useMemo, useState } from 'react';
import { MediaContext, MediaSession } from './media/session';
import { MediaOverlay } from './media/MediaOverlay';
import Konva from 'konva';
import { Stage, Layer } from 'react-konva';
import { useSpace } from '../api/workspace';
import { DotGrid } from './DotGrid';
import { SnapGuides } from './SnapGuides';
import { useCanvasSnap } from './useCanvasSnap';
import { type Scene, type Tile, type View } from './geometry';
import { PenProvider, usePen } from './pen/settings';
import { arrangeDrawing, type Drawing } from './pen/drawing';
import { usePenGesture } from './pen/usePenGesture';
import { textBox } from './pen/textStyle';
import { naturalSize, screenPoint } from './pen/geometry';
import { useCanvasPointer, wheel } from './pointer';
import { isPanHeld } from './shortcuts';
import { label } from '../input/match';
import { useInputs } from '../input/store';
import { useSurface } from './useSurface';
import { Composer } from '../comments/Composer';
import { ThreadList } from '../comments/ThreadList';
import { useThreadList } from '../comments/useThreadList';
import { Bubbles } from '../comments/Bubbles';
import { PermissionAlert } from '../comments/PermissionAlert';
import type { Size } from '../comments/model';
import '../comments/comments.css';
import '../comments/permissions.css';

// Item movement and transform handles are fixed to the primary button.
Konva.dragButtons = [0];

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
  const tiles = useMemo(() => new Map(drawing.tiles.map((t) => [t.id, t])), [drawing.tiles]);
  return (
    <>
      <Bubbles scene={scene} view={view} size={size} tiles={tiles} />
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
  const panHeld = useInputs(isPanHeld),
    commentBinding = useInputs((s) => s.bindings.comment[0]);
  const { show } = usePen(),
    pen = usePenGesture(id, tile),
    { size, stage } = surface;
  const showNotes = useAgentView((s) => s.hiddenWork !== id),
    [operating, setOperating] = useState<string | null>(null);
  usePresence(id, scene.items, operating, pen.drawingId);
  const [preview, setPreview] = useState<{ id: string; opacity: number } | null>(null);
  const drawing = useMemo(
    () =>
      arrangeDrawing(
        scene.items,
        show,
        scene.agents,
        showNotes,
        preview
          ? scene.layers.map((l) => (l.id === preview.id ? { ...l, opacity: preview.opacity } : l))
          : scene.layers,
      ),
    [scene.items, show, scene.agents, showNotes, scene.layers, preview],
  );
  const snap = useCanvasSnap(drawing.tiles, size);
  const list = useThreadList();
  const [media] = useState(() => new MediaSession());
  const pointer = useCanvasPointer(id, drawing.tiles, surface, list.show, () => media.closePage());
  return (
    <MediaContext.Provider value={media}>
      <div
        className={
          'surface ' +
          (fading ? 'fading ' : '') +
          (panHeld ? 'space-pan ' : '') +
          (surface.dragging ? 'dragging' : !panHeld && pen.active ? 'inking' : '')
        }
        onPointerDownCapture={(e) => {
          // The portaled model picker is outside the canvas DOM but inside its React tree.
          if (!e.currentTarget.contains(e.target as Node)) return;
          pointer.down(e, () => pen.down(e, stage.current));
        }}
        onPointerMove={(e) => {
          if (!pointer.move(e)) pen.move(e);
        }}
        onPointerUp={(e) => {
          pointer.up(e);
          pen.up(e);
        }}
        onLostPointerCapture={(e) => pointer.cancel(e.pointerId)}
        onPointerCancel={(e) => {
          snap.end();
          setOperating(null);
          pointer.cancel(e.pointerId);
          pen.cancel();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={surface.drop}
      >
        <DotGrid view={view} setting={setting} />
        <Stage {...size} ref={stage} onWheel={wheel}>
          <Layer>
            <CanvasTiles
              {...{ id, view, size, drawing, selected, snap }}
              operating={setOperating}
              draft={pen.draft}
              inking={!!pen.active}
            />
          </Layer>
          <SnapGuides marks={snap.marks} view={view} />
        </Stage>
        <MediaOverlay {...{ id, view, selected }} tiles={drawing.tiles} session={media} />
        <span className={'empty-hint ' + (scene.items.length ? 'invisible' : '')}>
          把圖片拖進來{commentBinding && `，或${label(commentBinding)}跟 agent 說話`}
        </span>
      </div>
      {list.at && <ThreadList scene={scene} at={list.at} size={size} choose={list.choose} close={list.close} />}
      <LayerPanel
        scene={scene}
        t={tile}
        layers={selected ? drawing.stacks.get(selected) : undefined}
        size={size}
        preview={setPreview}
      />
      <TextInput pen={pen} t={tile} view={view} />
      <Overlays scene={scene} drawing={drawing} t={tile} view={view} size={size} />
      <PermissionAlert scene={scene} view={view} size={size} />
    </MediaContext.Provider>
  );
}
export function Canvas({ scene }: { scene: Scene }) {
  return (
    <PenProvider id={scene.work.id}>
      <Surface key={scene.work.id} scene={scene} />
    </PenProvider>
  );
}
