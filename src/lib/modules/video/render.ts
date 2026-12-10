import { studioFontCanvas } from '@/lib/modules/studio/fonts';

import {
  activeClipAt,
  clipLocalTime,
  motionTransform,
  textOpacity,
  transitionAlpha,
} from './motion';
import type {
  VideoImageClip,
  VideoMediaClip,
  VideoTextClip,
  VideoTimelineDocument,
  VideoTrack,
} from './types';

export interface TimelineResources {
  images: Map<string, HTMLImageElement>;
  videos: Map<string, HTMLVideoElement>;
}

function attachmentUrl(assetId: string): string {
  return `/api/attachments/${assetId}`;
}

function loadImage(assetId: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('An image layer could not be decoded.'));
    image.src = attachmentUrl(assetId);
  });
}

function loadVideo(assetId: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.onloadeddata = () => resolve(video);
    video.onerror = () => reject(new Error('A video layer could not be decoded.'));
    video.src = attachmentUrl(assetId);
    video.load();
  });
}

export async function loadTimelineResources(
  timeline: VideoTimelineDocument,
): Promise<TimelineResources> {
  const imageIds = new Set<string>();
  const videos = new Map<string, HTMLVideoElement>();
  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      if (clip.type === 'image' && clip.assetId) imageIds.add(clip.assetId);
      if (clip.type === 'video' && !videos.has(clip.id)) {
        videos.set(clip.id, undefined as unknown as HTMLVideoElement);
      }
    }
  }
  const imageEntries = await Promise.all(
    [...imageIds].map(async (assetId) => {
      try {
        return [assetId, await loadImage(assetId)] as const;
      } catch {
        return null;
      }
    }),
  );
  const videoEntries = await Promise.all(
    [...videos.keys()].map(async (clipId) => {
      const clip = timeline.tracks
        .flatMap((track) => track.clips)
        .find((entry) => entry.id === clipId);
      if (!clip || clip.type !== 'video') return null;
      try {
        return [clipId, await loadVideo(clip.assetId)] as const;
      } catch {
        return null;
      }
    }),
  );
  return {
    images: new Map(imageEntries.filter((entry) => entry !== null)),
    videos: new Map(videoEntries.filter((entry) => entry !== null)),
  };
}

export function disposeTimelineResources(resources: TimelineResources): void {
  for (const video of resources.videos.values()) {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
  resources.videos.clear();
  resources.images.clear();
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const limit = Math.max(0, Math.min(radius, width / 2, height / 2));
  context.beginPath();
  context.moveTo(x + limit, y);
  context.lineTo(x + width - limit, y);
  context.quadraticCurveTo(x + width, y, x + width, y + limit);
  context.lineTo(x + width, y + height - limit);
  context.quadraticCurveTo(x + width, y + height, x + width - limit, y + height);
  context.lineTo(x + limit, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - limit);
  context.lineTo(x, y + limit);
  context.quadraticCurveTo(x, y, x + limit, y);
  context.closePath();
}

function drawBackground(context: CanvasRenderingContext2D, timeline: VideoTimelineDocument): void {
  const { width, height, background } = timeline.canvas;
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  const glow = context.createRadialGradient(
    width * 0.76,
    height * 0.16,
    0,
    width * 0.76,
    height * 0.16,
    Math.max(width, height) * 0.8,
  );
  glow.addColorStop(0, 'rgba(204, 211, 224, 0.13)');
  glow.addColorStop(0.45, 'rgba(96, 103, 116, 0.055)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);
}

function drawMediaFrame(
  context: CanvasRenderingContext2D,
  timeline: VideoTimelineDocument,
  clip: VideoImageClip | VideoMediaClip,
  source: CanvasImageSource & { width?: number; height?: number },
  time: number,
): void {
  const transform = motionTransform(clip.motion, clip, time);
  if (transform.opacity <= 0) return;
  const canvas = timeline.canvas;
  const sourceWidth =
    source instanceof HTMLImageElement
      ? source.naturalWidth
      : source instanceof HTMLVideoElement
        ? source.videoWidth
        : canvas.width;
  const sourceHeight =
    source instanceof HTMLImageElement
      ? source.naturalHeight
      : source instanceof HTMLVideoElement
        ? source.videoHeight
        : canvas.height;
  if (!sourceWidth || !sourceHeight) return;
  const scale =
    clip.fit === 'cover'
      ? Math.max(canvas.width / sourceWidth, canvas.height / sourceHeight)
      : Math.min(canvas.width / sourceWidth, canvas.height / sourceHeight);
  const drawWidth = sourceWidth * scale * transform.scale;
  const drawHeight = sourceHeight * scale * transform.scale;
  context.save();
  context.globalAlpha = transform.opacity * clip.opacity;
  roundedRect(context, 0, 0, canvas.width, canvas.height, clip.radius);
  context.clip();
  context.translate(
    canvas.width / 2 + transform.offsetX * canvas.width,
    canvas.height / 2 + transform.offsetY * canvas.height,
  );
  context.drawImage(source, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
  context.restore();
}

function drawPlaceholder(
  context: CanvasRenderingContext2D,
  timeline: VideoTimelineDocument,
  clip: VideoImageClip,
): void {
  const { width, height } = timeline.canvas;
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#111318');
  gradient.addColorStop(0.55, '#181b21');
  gradient.addColorStop(1, '#0a0b0d');
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
  context.strokeStyle = 'rgba(203, 210, 222, 0.16)';
  context.lineWidth = Math.max(1, width * 0.0015);
  context.strokeRect(width * 0.045, height * 0.045, width * 0.91, height * 0.91);
  const title = clip.scene.title.trim() || 'Untitled scene';
  context.fillStyle = 'rgba(235, 238, 244, 0.9)';
  context.font = `600 ${Math.round(Math.min(width, height) * 0.062)}px ${studioFontCanvas('orbitron')}`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(title.slice(0, 60), width / 2, height / 2);
  if (clip.scene.description.trim()) {
    context.fillStyle = 'rgba(183, 190, 202, 0.76)';
    context.font = `400 ${Math.round(Math.min(width, height) * 0.032)}px ${studioFontCanvas('inter')}`;
    context.fillText(
      clip.scene.description.trim().slice(0, 110),
      width / 2,
      height / 2 + Math.min(width, height) * 0.072,
    );
  }
}

function splitToken(context: CanvasRenderingContext2D, token: string, maxWidth: number): string[] {
  if (context.measureText(token).width <= maxWidth) return [token];
  const pieces: string[] = [];
  let current = '';
  for (const character of token) {
    const candidate = current + character;
    if (current && context.measureText(candidate).width > maxWidth) {
      pieces.push(current);
      current = character;
    } else {
      current = candidate;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

function wrap(context: CanvasRenderingContext2D, value: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of value.split('\n')) {
    if (!paragraph.trim()) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      for (const piece of splitToken(context, word, maxWidth)) {
        const candidate = line ? `${line} ${piece}` : piece;
        if (line && context.measureText(candidate).width > maxWidth) {
          lines.push(line);
          line = piece;
        } else {
          line = candidate;
        }
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function drawText(
  context: CanvasRenderingContext2D,
  timeline: VideoTimelineDocument,
  clip: VideoTextClip,
  time: number,
): void {
  const opacity = textOpacity(clip, time);
  if (opacity <= 0 || !clip.text.trim()) return;
  const { width, height } = timeline.canvas;
  const maxWidth = width * 0.84;
  context.save();
  context.globalAlpha = opacity;
  context.font = `${clip.fontWeight} ${clip.fontSize}px ${studioFontCanvas(clip.fontFamily)}`;
  context.textBaseline = 'top';
  const lines = wrap(context, clip.text, maxWidth);
  const lineHeight = clip.fontSize * clip.lineHeight;
  const blockHeight = Math.max(lineHeight, lines.length * lineHeight);
  const anchorY =
    clip.position === 'upper'
      ? height * 0.13
      : clip.position === 'lower'
        ? height * 0.72
        : height / 2 - blockHeight / 2;
  if (clip.backgroundColor) {
    const padding = clip.fontSize * 0.35;
    context.fillStyle = clip.backgroundColor;
    roundedRect(
      context,
      width / 2 - maxWidth / 2,
      anchorY - padding,
      maxWidth,
      blockHeight + padding * 2,
      clip.fontSize * 0.18,
    );
    context.fill();
  }
  context.fillStyle = clip.color;
  context.textAlign = clip.align;
  const x =
    clip.align === 'left'
      ? width / 2 - maxWidth / 2
      : clip.align === 'right'
        ? width / 2 + maxWidth / 2
        : width / 2;
  let y = anchorY;
  for (const line of lines) {
    context.fillText(line, x, y);
    y += lineHeight;
  }
  context.restore();
}

function drawTrack(
  context: CanvasRenderingContext2D,
  timeline: VideoTimelineDocument,
  track: VideoTrack,
  time: number,
  resources: TimelineResources,
): void {
  if (track.hidden) return;
  const clip = activeClipAt(track, time);
  if (!clip) return;
  if (clip.type === 'image') {
    const image = clip.assetId ? resources.images.get(clip.assetId) : undefined;
    if (image) drawMediaFrame(context, timeline, clip, image, time);
    else drawPlaceholder(context, timeline, clip);
  } else if (clip.type === 'video') {
    const video = resources.videos.get(clip.id);
    if (video && video.readyState >= 2) drawMediaFrame(context, timeline, clip, video, time);
    else {
      const placeholder: VideoImageClip = {
        ...clip,
        type: 'image',
        assetId: clip.assetId,
        scene: clip.scene,
      };
      drawPlaceholder(context, timeline, placeholder);
    }
  } else if (clip.type === 'text') {
    drawText(context, timeline, clip, time);
  }
  if (clip.type !== 'audio') {
    const local = clipLocalTime(clip, time);
    const alpha = transitionAlpha(clip.transition, local);
    if (alpha > 0) {
      context.save();
      context.globalAlpha = alpha;
      context.fillStyle = '#000000';
      context.fillRect(0, 0, timeline.canvas.width, timeline.canvas.height);
      context.restore();
    }
  }
}

export function renderTimelineFrame(
  context: CanvasRenderingContext2D,
  timeline: VideoTimelineDocument,
  time: number,
  resources: TimelineResources,
): void {
  context.clearRect(0, 0, timeline.canvas.width, timeline.canvas.height);
  drawBackground(context, timeline);
  const visual = timeline.tracks.filter((track) => track.kind === 'visual');
  for (const track of [...visual].reverse()) {
    drawTrack(context, timeline, track, time, resources);
  }
  for (const track of timeline.tracks.filter((entry) => entry.kind === 'text')) {
    drawTrack(context, timeline, track, time, resources);
  }
}

export function syncVideoPlayback(
  timeline: VideoTimelineDocument,
  time: number,
  resources: TimelineResources,
  playing: boolean,
): void {
  for (const track of timeline.tracks) {
    if (track.kind !== 'visual') continue;
    for (const clip of track.clips) {
      if (clip.type !== 'video') continue;
      const video = resources.videos.get(clip.id);
      if (!video) continue;
      const active = time + 0.0001 >= clip.start && time < clip.start + clip.duration;
      if (!active) {
        if (!video.paused) video.pause();
        continue;
      }
      const target = clip.trimStart + Math.max(0, time - clip.start);
      if (Math.abs(video.currentTime - target) > 0.25) {
        video.currentTime = Math.min(target, Math.max(0, (video.duration || target) - 0.05));
      }
      if (playing && video.paused) {
        void video.play().catch(() => undefined);
      } else if (!playing && !video.paused) {
        video.pause();
      }
    }
  }
}
