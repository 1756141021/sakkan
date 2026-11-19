import { useEffect, useMemo, useRef, useState } from 'react';
import Konva from 'konva';
import { Stage, Layer, Group } from 'react-konva';
import { setCapture, useSpace, viewport } from '../api/workspace';
import { captureCover } from './cover';
import { DotGrid } from './DotGrid';
import { useImageDrop } from './useImageDrop';
import { byZ, isShown, visible, type Point, type Scene } from './geometry';
import { press, wheel } from './pointer';
import { TileNode } from './TileNode';
import { Editor } from './Editor';

function dimensions() {
  return { width: window.innerWidth, height: window.innerHeight };
}
export function Canvas({ scene }: { scene: Scene }) {
  const [size, setSize] = useState(dimensions),
    [dragging, setDragging] = useState(false);
  const stage = useRef<Konva.Stage>(null),
    pan = useRef<{ pointer: Point; origin: Point } | null>(null);
  const mouse = useRef<Point>({ x: size.width / 2, y: size.height / 2 });
  const view = useSpace((s) => s.view),
    selected = useSpace((s) => s.selected),
    fading = useSpace((s) => s.fading),
    id = scene.work.id;
  const selectedTile = scene.items.find((t) => t.id === selected);
  const ordered = useMemo(() => {
    const index = new Map(scene.items.map((t) => [t.id, t]));
    return scene.items.filter((t) => t.kind !== 'group' && isShown(t, index)).sort(byZ);
  }, [scene.items]);
  useEffect(() => {
    const resize = () => setSize(dimensions());
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  const drop = useImageDrop(id, mouse);
  useEffect(() => {
    setCapture(() => captureCover(stage.current!));
    return () => setCapture(null);
  }, [id]);
  const endPan = () => {
    pan.current = null;
    setDragging(false);
  };
  return (
    <>
      <div
        className={'surface ' + (fading ? 'fading ' : '') + (dragging ? 'dragging' : '')}
        onPointerMove={(e) => {
          mouse.current = { x: e.clientX, y: e.clientY };
          if (pan.current) {
            const { origin, pointer } = pan.current;
            viewport({
              ...useSpace.getState().view,
              x: origin.x + e.clientX - pointer.x,
              y: origin.y + e.clientY - pointer.y,
            });
          }
        }}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={drop}
      >
        <DotGrid view={view} />
        <Stage
          {...size}
          ref={stage}
          onMouseDown={(e) => press(e, id)}
          onPointerDown={(e) => {
            if (e.evt.button === 0 && e.target === stage.current) {
              pan.current = {
                pointer: { x: e.evt.clientX, y: e.evt.clientY },
                origin: useSpace.getState().view,
              };
              (e.evt.target as Element).setPointerCapture(e.evt.pointerId);
              setDragging(true);
            }
          }}
          onWheel={wheel}
        >
          <Layer>
            <Group x={view.x} y={view.y} scaleX={view.scale} scaleY={view.scale}>
              {ordered
                .filter((t) => visible(t, view, size.width, size.height))
                .map((t) => (
                  <TileNode key={t.id} t={t} id={id} scale={view.scale} selected={t.id === selected} />
                ))}
            </Group>
          </Layer>
        </Stage>
        <span className={'empty-hint ' + (scene.items.length ? 'invisible' : '')}>
          把圖片拖進來，或按右鍵跟 agent 說話
        </span>
      </div>
      {selectedTile && <Editor key={selectedTile.id} scene={scene} t={selectedTile} view={view} size={size} />}
    </>
  );
}
