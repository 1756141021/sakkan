export class PlaybackLimit {
  private queue: Array<() => void> = [];
  start(pause: () => void, limit = 2) {
    const index = this.queue.indexOf(pause);
    if (index >= 0) this.queue.splice(index, 1);
    if (this.queue.length >= limit) this.queue.shift()?.();
    this.queue.push(pause);
  }
  stop(pause: () => void) {
    this.queue = this.queue.filter((entry) => entry !== pause);
  }
}
export const posterTime = (duration: number) => Math.min(1, duration * 0.1);
export function videoFrame(video: HTMLVideoElement, time = video.currentTime) {
  return { image: video, context: { time_sec: time } };
}
export function durationLabel(seconds: number) {
  const time = Math.floor(seconds);
  return `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`;
}
