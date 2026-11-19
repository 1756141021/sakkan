import type Konva from 'konva';

// The DOM background and grid are intentionally outside the exported artwork.
export function captureCover(stage: Konva.Stage) {
  const handles = stage.find('Transformer');
  handles.forEach((n) => n.hide());
  try {
    return stage.toDataURL({ pixelRatio: 480 / stage.width(), mimeType: 'image/png' });
  } finally {
    handles.forEach((n) => n.show());
    stage.batchDraw();
  }
}
