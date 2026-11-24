import { useEffect, useRef, useState } from 'react';
import type Konva from 'konva';
import { Circle, Group, Line } from 'react-konva';
import { token } from '../../ui/components';
import { useImage } from '../layerAssets';
import { Picture, Pill } from './Picture';
import { copyFrame, pngBlob, type MediaModule, type PictureProps } from './frames';
import { original, posterFrame, posterUrl, putPoster } from './assets';
import { mediaKey } from './session';
import { durationLabel, posterTime, videoFrame } from './video';

function VideoPicture({ id, t, session, quality, scale, visible }: PictureProps) {
  const key = mediaKey(t),
    url = original(id, t),
    meta = t.current_version?.media_json;
  const duration = meta && 'duration_sec' in meta ? meta.duration_sec : 0;
  const poster = useImage(posterUrl(id, t, quality));
  const [video] = useState(() => document.createElement('video'));
  const [playing, setPlaying] = useState(false);
  const picture = useRef<Konva.Image>(null);
  const cached = session.frames.get(key);
  const latest = useRef({ t, duration, visible });
  latest.current = { t, duration, visible };
  useEffect(() => {
    let live = true,
      animation = 0,
      callback = 0,
      lastUi = 0,
      interacted = !!cached;
    let pending: number | undefined;
    const canvas = (cached?.image as HTMLCanvasElement | undefined) ?? document.createElement('canvas');
    const pause = () => video.pause();
    const toggle = () => {
      interacted = true;
      if (!video.paused) pause();
      else {
        session.playback.start(pause);
        void video.play().catch(() => session.playback.stop(pause));
      }
    };
    const seek = (time: number) => {
      interacted = true;
      pending = Math.max(0, Math.min(latest.current.duration, time));
      if (video.readyState) video.currentTime = pending;
      else {
        video.preload = 'auto';
        video.load();
      }
      update(pending);
    };
    const update = (time = pending ?? video.currentTime) =>
      session.video(key, {
        duration: latest.current.duration || (Number.isFinite(video.duration) ? video.duration : 0),
        time,
        playing: !video.paused,
        toggle,
        seek,
      });
    const paint = (time: number) => {
      if (!video.videoWidth || video.readyState < 2 || !interacted) return;
      const { context } = videoFrame(video, time);
      session.frames.set(key, { image: copyFrame(video, video.videoWidth, video.videoHeight, canvas), context });
      picture.current?.image(canvas);
      picture.current?.getLayer()?.batchDraw();
      if (performance.now() - lastUi >= 80) {
        lastUi = performance.now();
        update(time);
      }
    };
    const cancel = () => {
      cancelAnimationFrame(animation);
      if (callback) video.cancelVideoFrameCallback?.(callback);
    };
    const loop = () => {
      if (video.paused || !live) return;
      if (video.requestVideoFrameCallback)
        callback = video.requestVideoFrameCallback((_, frame) => {
          paint(frame.mediaTime);
          loop();
        });
      else
        animation = requestAnimationFrame(() => {
          paint(video.currentTime);
          loop();
        });
    };
    const start = () => {
      if (!latest.current.visible) return pause();
      setPlaying(true);
      update();
      cancel();
      loop();
    };
    const stop = () => {
      if (!live || (!video.paused && !video.ended)) return;
      session.playback.stop(pause);
      setPlaying(false);
      cancel();
      update();
    };
    const loaded = () => {
      if (pending !== undefined || cached?.context?.time_sec !== undefined)
        video.currentTime = pending ?? cached!.context!.time_sec!;
      update();
    };
    const sought = () => {
      pending = undefined;
      paint(video.currentTime);
      update();
    };
    video.preload = 'none';
    video.playsInline = true;
    video.addEventListener('playing', start);
    video.addEventListener('pause', stop);
    video.addEventListener('ended', stop);
    video.addEventListener('loadedmetadata', loaded);
    video.addEventListener('seeked', sought);
    video.addEventListener('loadeddata', sought);
    video.src = url;
    update(cached?.context?.time_sec ?? 0);
    return () => {
      live = false;
      cancel();
      video.removeEventListener('playing', start);
      video.removeEventListener('pause', stop);
      video.removeEventListener('ended', stop);
      video.removeEventListener('loadedmetadata', loaded);
      video.removeEventListener('seeked', sought);
      video.removeEventListener('loadeddata', sought);
      pause();
      session.playback.stop(pause);
      session.video(key);
      video.removeAttribute('src');
      video.load();
    };
  }, [key, session, url, video]);
  useEffect(() => {
    if (!visible) video.pause();
  }, [visible, video]);
  useEffect(() => {
    if (!visible || t.current_version?.poster_sha || session.posterWork.has(key)) return;
    session.posterWork.add(key);
    return generatePoster(
      url,
      duration,
      (bytes) => putPoster(id, latest.current.t, bytes),
      () => session.posterWork.delete(key),
    );
  }, [duration, id, key, session, t.current_version?.poster_sha, url, visible]);
  return (
    <>
      <Picture ref={picture} t={t} image={cached?.image ?? poster} />
      {!playing && t.w * scale >= 120 && (
        <>
          <Group x={t.w / 2} y={t.h / 2} scaleX={1 / scale} scaleY={1 / scale}>
            <Circle name="media-play" radius={22} fill={token('glass')} stroke={token('line')} strokeWidth={1} />
            <Line points={[-5, -9, 9, 0, -5, 9]} closed fill={token('white')} listening={false} />
          </Group>
          <Pill x={8 / scale} y={t.h - 26 / scale} scale={scale} text={durationLabel(duration)} />
        </>
      )}
    </>
  );
}

export const videoMedia: MediaModule = {
  Picture: VideoPicture,
  async frame(source) {
    const frame = await posterFrame(source);
    const meta = source.t.current_version?.media_json;
    return (
      frame && {
        ...frame,
        context: frame.context ?? { time_sec: posterTime(meta && 'duration_sec' in meta ? meta.duration_sec : 0) },
      }
    );
  },
};

function generatePoster(
  url: string,
  duration: number,
  upload: (bytes: Uint8Array) => Promise<unknown>,
  retry: () => void,
) {
  const video = document.createElement('video');
  let stopped = false,
    sent = false;
  const cleanup = () => {
    stopped = true;
    video.removeAttribute('src');
    video.load();
    if (!sent) retry();
  };
  video.preload = 'auto';
  video.muted = true;
  video.onloadedmetadata = () => {
    video.currentTime = posterTime(duration || video.duration);
  };
  video.onerror = cleanup;
  const ready = () => {
    if (stopped || sent || !video.videoWidth) return;
    sent = true;
    const canvas = copyFrame(video, video.videoWidth, video.videoHeight);
    void pngBlob(canvas)
      .then(async (blob) => {
        if (!stopped) await upload(new Uint8Array(await blob.arrayBuffer()));
        else retry();
      })
      .catch(retry)
      .finally(cleanup);
  };
  video.onseeked = ready;
  video.onloadeddata = () => {
    if (!video.seeking) ready();
  };
  video.src = url;
  return cleanup;
}
