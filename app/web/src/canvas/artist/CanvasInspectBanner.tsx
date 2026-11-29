import { Contrast, FlipHorizontal2, Pipette, RotateCcw, Search } from 'lucide-react';
import { IconButton } from '../../ui/components';
import { toggleTool, useArtistTools } from './useArtistTools';
import { useCanvasInspect } from './useCanvasInspect';

export function ArtistButtons() {
  const { grayscale, flipX, toggleGrayscale, toggleFlipX } = useCanvasInspect();
  const kind = useArtistTools((s) => s.tool?.kind);
  return (
    <div className="glass artist-buttons" aria-label="畫布工具" role="group">
      <IconButton icon={Contrast} label="黑白明度檢查" aria-pressed={grayscale} onClick={toggleGrayscale} />
      <IconButton icon={FlipHorizontal2} label="水平鏡像翻轉" aria-pressed={flipX} onClick={toggleFlipX} />
      <IconButton
        icon={Pipette}
        label="吸色滴管"
        aria-pressed={kind === 'eye'}
        onClick={() => toggleTool({ kind: 'eye' })}
      />
      <IconButton
        icon={Search}
        label="搜尋畫布"
        title="搜尋畫布（Ctrl+K）"
        onClick={() => toggleTool({ kind: 'search' })}
      />
    </div>
  );
}
export function CanvasInspectBanner() {
  const { grayscale, flipX, reset } = useCanvasInspect();
  if (!grayscale && !flipX) return null;
  return (
    <div role="status" aria-label="構圖檢查狀態" className="glass artist-inspect artist-float">
      <Contrast size={14} />
      <span>{[grayscale && '黑白明度檢查', flipX && '水平鏡像翻轉'].filter(Boolean).join(' · ')}中</span>
      <button onClick={reset}>
        <RotateCcw size={13} />
        恢復
      </button>
    </div>
  );
}
