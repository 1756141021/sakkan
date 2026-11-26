import { useImage } from '../layerAssets';
import { animatedMedia } from './AnimatedPicture';
import { pageMedia } from './PagePicture';
import { svgMedia } from './SvgPicture';
import { videoMedia } from './VideoPicture';
import { rasterFrame, rasterUrl } from './raster';
import { copyFrame, type Frame, type FrameSource, type MediaModule, type PictureProps } from './frames';
import { mediaKey, tileMedia, useMediaSession, type MediaSession } from './session';
import { Picture } from './Picture';

function Raster({ id, t, quality }: PictureProps) {
  const image = useImage(rasterUrl({ id, t, quality }));
  return <Picture t={t} image={image} />;
}
const modules: Record<ReturnType<typeof tileMedia>, MediaModule> = {
  image: { Picture: Raster, frame: rasterFrame },
  svg: svgMedia,
  animated: animatedMedia,
  video: videoMedia,
  html: pageMedia,
  markdown: pageMedia,
};
export async function mediaFrame(source: FrameSource, session?: MediaSession | null): Promise<Frame | undefined> {
  if (!source.t.current_version) return undefined;
  const key = mediaKey(source.t);
  const cached = session?.frames.get(key) ?? session?.state.getState().pageFrames.get(key);
  const image = cached?.image;
  // Keep the captured pixels and context together while other artwork loads.
  const snapshot =
    cached && image instanceof HTMLCanvasElement
      ? { ...cached, image: copyFrame(image, image.width, image.height) }
      : cached;
  return modules[tileMedia(source.t)].frame({ ...source, cached: snapshot });
}
export function MediaPicture({
  captureImage,
  ...props
}: Omit<PictureProps, 'session'> & { captureImage?: CanvasImageSource | null }) {
  const session = useMediaSession();
  if (captureImage !== undefined) return <Picture t={props.t} image={captureImage ?? undefined} />;
  if (!props.t.current_version || !session) return null;
  const Component = modules[tileMedia(props.t)].Picture;
  return <Component key={mediaKey(props.t)} session={session} {...props} />;
}
