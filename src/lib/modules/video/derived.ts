export interface CapturedVideoFrame {
  blob: Blob;
  width: number;
  height: number;
  timeSeconds: number;
}

export interface FilmstripFrame extends CapturedVideoFrame {
  index: number;
}

const METADATA_TIMEOUT_MS = 15_000;
const SEEK_TIMEOUT_MS = 10_000;

function abortError(): DOMException {
  return new DOMException('Frame extraction cancelled.', 'AbortError');
}

export async function openVideoSource(
  url: string,
  signal?: AbortSignal,
): Promise<HTMLVideoElement> {
  if (typeof document === 'undefined') {
    throw new Error('Video frame extraction is available only in a browser.');
  }
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.crossOrigin = 'anonymous';
  video.src = url;
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('error', onError);
      if (error) reject(error);
      else resolve();
    };
    const onLoaded = () => finish();
    const onError = () =>
      finish(
        new Error(
          'This browser could not decode the source video. No placeholder frame was created.',
        ),
      );
    const onAbort = () => finish(abortError());
    const timer = setTimeout(
      () => finish(new Error('Reading the source video timed out.')),
      METADATA_TIMEOUT_MS,
    );
    signal?.addEventListener('abort', onAbort, { once: true });
    video.addEventListener('loadedmetadata', onLoaded, { once: true });
    video.addEventListener('error', onError, { once: true });
    video.load();
  });
  return video;
}

export function disposeVideoSource(video: HTMLVideoElement | null): void {
  if (!video) return;
  try {
    video.pause();
    video.removeAttribute('src');
    video.load();
  } catch {
    // Disposal is best-effort.
  }
}

export async function seekVideo(
  video: HTMLVideoElement,
  timeSeconds: number,
  signal?: AbortSignal,
): Promise<void> {
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  const target = Math.max(0, Math.min(timeSeconds, Math.max(0, duration - 0.02)));
  if (Math.abs(video.currentTime - target) < 0.01 && video.readyState >= 2) return;
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      if (error) reject(error);
      else resolve();
    };
    const onSeeked = () => finish();
    const onError = () => finish(new Error('The video frame could not be decoded.'));
    const onAbort = () => finish(abortError());
    const timer = setTimeout(
      () => finish(new Error('Seeking to the requested frame timed out.')),
      SEEK_TIMEOUT_MS,
    );
    signal?.addEventListener('abort', onAbort, { once: true });
    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    try {
      video.currentTime = target;
    } catch {
      finish(new Error('This browser rejected the requested video position.'));
    }
  });
}

export async function captureVideoFrame(
  video: HTMLVideoElement,
  timeSeconds: number,
  maxWidth: number,
  signal?: AbortSignal,
): Promise<CapturedVideoFrame> {
  await seekVideo(video, timeSeconds, signal);
  if (signal?.aborted) throw abortError();
  const sourceWidth = video.videoWidth;
  const sourceHeight = video.videoHeight;
  if (sourceWidth < 1 || sourceHeight < 1) {
    throw new Error('The decoded video reported no frame dimensions.');
  }
  const scale = Math.min(1, Math.max(64, maxWidth) / sourceWidth);
  const width = Math.max(2, Math.round((sourceWidth * scale) / 2) * 2);
  const height = Math.max(2, Math.round((sourceHeight * scale) / 2) * 2);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot create a canvas for frame extraction.');
  try {
    context.drawImage(video, 0, 0, width, height);
  } catch {
    throw new Error(
      'The browser refused to read pixels from this video. Check the source permissions and try again.',
    );
  }
  const blob = await new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob(
        (value) => {
          if (value && value.size > 0) resolve(value);
          else reject(new Error('The browser produced an empty frame image.'));
        },
        'image/jpeg',
        0.86,
      );
    } catch {
      reject(new Error('This browser could not encode the extracted frame.'));
    }
  });
  return { blob, width, height, timeSeconds };
}

export function filmstripTimes(durationSeconds: number, count: number): number[] {
  const bounded = Math.max(1, Math.min(16, Math.trunc(count)));
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return [];
  const start = Math.min(0.2, durationSeconds * 0.02);
  const end = Math.max(start, durationSeconds - start);
  if (bounded === 1) return [start];
  return Array.from({ length: bounded }, (_, index) => {
    const ratio = index / (bounded - 1);
    return Math.round((start + (end - start) * ratio) * 10) / 10;
  });
}

export async function extractFilmstrip(
  video: HTMLVideoElement,
  count: number,
  durationSeconds: number,
  maxWidth: number,
  signal?: AbortSignal,
  onProgress?: (completed: number, total: number) => void,
): Promise<FilmstripFrame[]> {
  const times = filmstripTimes(durationSeconds, count);
  const frames: FilmstripFrame[] = [];
  for (const [index, time] of times.entries()) {
    if (signal?.aborted) throw abortError();
    const frame = await captureVideoFrame(video, time, maxWidth, signal);
    frames.push({ ...frame, index });
    onProgress?.(index + 1, times.length);
  }
  return frames;
}
