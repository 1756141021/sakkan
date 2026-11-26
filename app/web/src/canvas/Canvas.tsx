import { useBackgroundDraft } from '../api/background';
import { LayerPanel } from './LayerPanel';
import { CanvasTiles } from './CanvasTiles';
import { usePresence } from './usePresence';
import { useAgentView } from '../api/agentView';
import { useMemo, useRef, useState } from 'react';
import { MediaContext, MediaSession } from './media/session';
import { MediaOverlay } from './media/MediaOverlay';
import { Stage, Layer } from 'react-konva';
import { useSpace } from '../api/workspace';
import { DotGrid } from './DotGrid';
import { type Scene, type Tile, type View } from './geometry';
import { PenProvider, usePen } from './pen/settings';
import { arrangeDrawing, type Drawing } from './pen/drawing';
import { usePenGesture } from './pen/usePenGesture';
import { textBox } from './pen/textStyle';
import { naturalSize, screenPoint } from './pen/geometry';
import { useContextGesture, wheel } from './pointer';
import { useSurface } from './useSurface';
import { Composer } from '../comments/Composer';
import { ThreadList } from '../comments/ThreadList';
import { useThreadList } from '../comments/useThreadList';
import { Bubble } from '../comments/Bubble';
import { PermissionAlert } from '../comments/PermissionAlert';
import type { Size } from '../comments/model';
import '../comments/comments.css';
import '../comments/permissions.css';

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
      {scene.threads.map((t) => {
        const a = scene.agents.find((a) => a.id === t.agent_id);
        return a && <Bubble key={t.id} thread={t} agent={a} view={view} scene={scene} size={size} tiles={tiles} />;
      })}
      <Composer scene={scene} drawing={drawing} t={t} view={view} size={size} />
    </>
  );
}
function Surface({ scene, spaceHeld }: { scene: Scene; spaceHeld: boolean }) {
  const setting = useBackgroundDraft((s) =>
    s.draft?.id === scene.work.id ? s.draft.setting : scene.work.background_json,
  );
  const view = useSpace((s) => s.view),
    selected = useSpace((s) => s.selected),
    fading = useSpace((s) => s.fading);
  const id = scene.work.id,
    tile = scene.items.find((t) => t.id === selected),
    surface = useSurface(id, spaceHeld);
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
  const gesture = useContextGesture(drawing.tiles),
    list = useThreadList();
  const [media] = useState(() => new MediaSession());
  const tap = useRef<{ x: number; y: number } | null>(null);
  return (
    <MediaContext.Provider value={media}>
      <div
        className={
          'surface ' +
          (fading ? 'fading ' : '') +
          (spaceHeld ? 'space-pan ' : '') +
          (surface.dragging ? 'dragging' : !spaceHeld && pen.active ? 'inking' : '')
        }
        onDoubleClick={(e) => {
          const at = { x: e.clientX, y: e.clientY };
          if (spaceHeld || (e.target as Element).closest('[data-media-overlay]')) return;
          if (e.button === 0 && stage.current && !stage.current.getIntersection(at)) list.show(at);
        }}
        onPointerDownCapture={(e) => {
          // The portaled model picker is outside the canvas DOM but inside its React tree.
          if (!e.currentTarget.contains(e.target as Node)) return;
          if (surface.capturePan(e, spaceHeld)) return;
          if ((e.target as Element).closest('[data-media-overlay]')) return;
          if (e.button === 0 || e.button === 2) tap.current = { x: e.clientX, y: e.clientY };
          gesture.down(e, stage.current);
          if (!e.isPropagationStopped()) pen.down(e, stage.current);
        }}
        onPointerMove={(e) => {
          if (!surface.move(e) && !gesture.move(e)) pen.move(e);
        }}
        onPointerUpCapture={(e) => {
          const start = tap.current;
          tap.current = null;
          if (start && Math.hypot(start.x - e.clientX, start.y - e.clientY) < 6) media.closePage();
        }}
        onPointerUp={(e) => {
          gesture.up(e);
          pen.up(e);
          surface.end(e.pointerId);
        }}
        onLostPointerCapture={(e) => surface.end(e.pointerId)}
        onPointerCancel={() => {
          tap.current = null;
          setOperating(null);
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
            <CanvasTiles
              {...{ id, view, size, drawing, selected }}
              operating={setOperating}
              draft={pen.draft}
              inking={!!pen.active}
            />
          </Layer>
        </Stage>
        <MediaOverlay {...{ id, view, selected }} tiles={drawing.tiles} session={media} />
        <span className={'empty-hint ' + (scene.items.length ? 'invisible' : '')}>
          把圖片拖進來，或按右鍵跟 agent 說話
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
export function Canvas({ scene, spaceHeld }: { scene: Scene; spaceHeld: boolean }) {
  return (
    <PenProvider id={scene.work.id}>
      <Surface key={scene.work.id} scene={scene} spaceHeld={spaceHeld} />
    </PenProvider>
  );
}
