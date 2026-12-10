import { renderTimelineFrame, syncVideoPlayback, type TimelineResources } from './render';
import type { VideoExportFormat, VideoTimelineDocument } from './types';

export interface VideoExportCapability {
  format: VideoExportFormat;
  mimeType: string;
  label: string;
}

export interface VideoBrowserCapabilities {
  previewReady: boolean;
  recorder: boolean;
  captureStream: boolean;
  audioContext: boolean;
  formats: VideoExportCapability[];
  detail: string;
}

const WEBM_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9',
  'video/webm',
];

const MP4_CANDIDATES = [
  'video/mp4;codecs=vp9,opus',
  'video/mp4;codecs=av01.0.05M.08,opus',
  'video/mp4;codecs=vp9',
  'video/mp4;codecs=av01.0.05M.08',
];

export function detectVideoCapabilities(): VideoBrowserCapabilities {
  if (typeof window === 'undefined') {
    return {
      previewReady: false,
      recorder: false,
      captureStream: false,
      audioContext: false,
      formats: [],
      detail: 'Browser video capabilities are detected only in the browser.',
    };
  }
  const recorder = typeof window.MediaRecorder !== 'undefined';
  const captureStream =
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function';
  const AudioContextConstructor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const audioContext = typeof AudioContextConstructor === 'function';
  const formats: VideoExportCapability[] = [];
  if (recorder) {
    for (const mimeType of WEBM_CANDIDATES) {
      if (MediaRecorder.isTypeSupported(mimeType)) {
        formats.push({ format: 'webm', mimeType, label: 'WebM (VP8/VP9)' });
        break;
      }
    }
    for (const mimeType of MP4_CANDIDATES) {
      if (MediaRecorder.isTypeSupported(mimeType)) {
        formats.push({
          format: 'mp4',
          mimeType,
          label: 'MP4 (browser codec)',
        });
        break;
      }
    }
  }
  return {
    previewReady: true,
    recorder,
    captureStream,
    audioContext,
    formats,
    detail:
      formats.length > 0
        ? 'This browser reported concrete MediaRecorder encoders. Export still runs locally and must finish while the page remains open.'
        : recorder
          ? 'This browser has MediaRecorder but did not report a supported concrete video encoder, so video export is unavailable here.'
          : 'This browser does not expose MediaRecorder, so video export is unavailable here. Preview remains available.',
  };
}

interface AudioSource {
  buffer: AudioBuffer;
  trackVolume: number;
  clipId: string;
  start: number;
  duration: number;
  trimStart: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  muted: boolean;
}

async function loadAudioSources(
  timeline: VideoTimelineDocument,
  context: AudioContext,
): Promise<AudioSource[]> {
  const clips = timeline.tracks
    .filter((track) => track.kind === 'audio' && !track.muted)
    .flatMap((track) =>
      track.clips
        .filter((clip) => clip.type === 'audio')
        .map((clip) => ({ clip, trackVolume: track.volume })),
    );
  const sources: AudioSource[] = [];
  for (const { clip, trackVolume } of clips) {
    if (clip.type !== 'audio' || clip.muted) continue;
    const response = await fetch(`/api/attachments/${clip.assetId}`);
    if (!response.ok) throw new Error('An audio clip could not be loaded for export.');
    const bytes = await response.arrayBuffer();
    let buffer: AudioBuffer;
    try {
      buffer = await context.decodeAudioData(bytes.slice(0));
    } catch {
      throw new Error('An audio clip could not be decoded by this browser.');
    }
    sources.push({
      buffer,
      trackVolume,
      clipId: clip.id,
      start: clip.start,
      duration: clip.duration,
      trimStart: clip.trimStart,
      volume: clip.volume,
      fadeIn: clip.fadeIn,
      fadeOut: clip.fadeOut,
      muted: clip.muted,
    });
  }
  return sources;
}

export interface RecordTimelineOptions {
  timeline: VideoTimelineDocument;
  resources: TimelineResources;
  mimeType: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  videoBitsPerSecond?: number;
  audioBitsPerSecond?: number;
  signal?: AbortSignal;
  onProgress?: (progress: number) => void;
}

export interface RecordedTimeline {
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
  duration: number;
}

export async function recordTimeline(options: RecordTimelineOptions): Promise<RecordedTimeline> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('This browser does not expose MediaRecorder.');
  }
  const AudioContextConstructor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const canvas = document.createElement('canvas');
  canvas.width = options.width;
  canvas.height = options.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot create a 2D canvas for export.');
  const videoStream = canvas.captureStream(options.fps);
  const audioClipCount = options.timeline.tracks
    .filter((track) => track.kind === 'audio' && !track.muted)
    .flatMap((track) => track.clips)
    .filter((clip) => clip.type === 'audio' && !clip.muted).length;
  if (audioClipCount > 0 && !AudioContextConstructor) {
    for (const track of videoStream.getTracks()) track.stop();
    throw new Error('This browser does not expose Web Audio, so timeline audio cannot be mixed.');
  }
  let audioContext: AudioContext | null = null;
  let scheduled: AudioBufferSourceNode[] = [];
  let destination: MediaStreamAudioDestinationNode | null = null;
  const tracks = [...videoStream.getVideoTracks()];
  if (AudioContextConstructor) {
    audioContext = new AudioContextConstructor();
    if (audioContext.state === 'suspended') await audioContext.resume();
    const sources = await loadAudioSources(options.timeline, audioContext);
    if (sources.length > 0) {
      destination = audioContext.createMediaStreamDestination();
      const base = audioContext.currentTime + 0.05;
      for (const source of sources) {
        const when = base + source.start;
        const end = when + source.duration;
        const gain = audioContext.createGain();
        const level = source.volume * source.trackVolume;
        gain.gain.setValueAtTime(source.fadeIn > 0 ? 0 : level, when);
        if (source.fadeIn > 0) {
          gain.gain.linearRampToValueAtTime(level, when + source.fadeIn);
        }
        if (source.fadeOut > 0) {
          gain.gain.setValueAtTime(level, Math.max(when, end - source.fadeOut));
          gain.gain.linearRampToValueAtTime(0, end);
        }
        gain.connect(destination);
        const node = audioContext.createBufferSource();
        node.buffer = source.buffer;
        node.connect(gain);
        const offset = Math.min(source.trimStart, Math.max(0, source.buffer.duration - 0.05));
        node.start(when, offset, source.duration);
        node.stop(end + 0.05);
        scheduled.push(node);
      }
      tracks.push(...destination.stream.getAudioTracks());
    }
  }
  const stream = new MediaStream(tracks);
  const recorder = new MediaRecorder(stream, {
    mimeType: options.mimeType,
    ...(options.videoBitsPerSecond ? { videoBitsPerSecond: options.videoBitsPerSecond } : {}),
    ...(options.audioBitsPerSecond ? { audioBitsPerSecond: options.audioBitsPerSecond } : {}),
  });
  const chunks: BlobPart[] = [];
  let cancelled = false;
  const stopped = new Promise<RecordedTimeline>((resolve, reject) => {
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onerror = () => reject(new Error('The browser recorder failed during export.'));
    recorder.onstop = () => {
      const mimeType = recorder.mimeType || options.mimeType;
      const blob = new Blob(chunks, { type: mimeType });
      if (cancelled) {
        reject(new DOMException('Recording cancelled.', 'AbortError'));
        return;
      }
      if (blob.size < 512) {
        reject(new Error('The browser recorder produced an empty video. Try another format.'));
        return;
      }
      resolve({
        blob,
        mimeType,
        width: options.width,
        height: options.height,
        duration: options.duration,
      });
    };
  });
  const abort = () => {
    cancelled = true;
    if (recorder.state !== 'inactive') recorder.stop();
  };
  options.signal?.addEventListener('abort', abort, { once: true });
  recorder.start(250);
  const startedAt = performance.now();
  let lastProgress = 0;
  const draw = () => {
    if (cancelled || options.signal?.aborted) {
      if (recorder.state !== 'inactive') recorder.stop();
      return;
    }
    const elapsed = (performance.now() - startedAt) / 1000;
    const time = Math.min(elapsed, options.duration);
    try {
      syncVideoPlayback(options.timeline, time, options.resources, true);
      renderTimelineFrame(context, options.timeline, time, options.resources);
    } catch {
      // A single unready video frame must not abort the whole recording.
    }
    if (elapsed - lastProgress >= 0.25) {
      lastProgress = elapsed;
      options.onProgress?.(Math.min(1, elapsed / options.duration));
    }
    if (elapsed >= options.duration) {
      if (recorder.state !== 'inactive') recorder.stop();
      return;
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
  try {
    return await stopped;
  } finally {
    options.signal?.removeEventListener('abort', abort);
    for (const node of scheduled) {
      try {
        node.stop();
      } catch {
        // The source may have already ended.
      }
    }
    scheduled = [];
    for (const track of stream.getTracks()) track.stop();
    if (audioContext) await audioContext.close().catch(() => undefined);
  }
}
