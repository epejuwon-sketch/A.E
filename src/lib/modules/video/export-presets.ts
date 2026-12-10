import type { VideoProjectDetail } from './types';

export type VideoExportPresetId =
  'high-landscape' | 'standard-landscape' | 'vertical-short' | 'square' | 'lightweight' | 'custom';

export interface VideoExportPreset {
  id: VideoExportPresetId;
  name: string;
  description: string;
  aspect: 'landscape' | 'portrait' | 'square' | 'any';
  maxWidth: number;
  maxHeight: number;
  maxFps: number;
  videoBitsPerSecond: number;
  audioBitsPerSecond: number;
}

export interface VideoExportOutput {
  width: number;
  height: number;
  fps: number;
  videoBitsPerSecond: number;
  audioBitsPerSecond: number;
}

export interface VideoExportPresetResolution {
  preset: VideoExportPreset;
  supported: boolean;
  reason: string | null;
  output: VideoExportOutput | null;
}

export const VIDEO_EXPORT_PRESETS: readonly VideoExportPreset[] = [
  {
    id: 'high-landscape',
    name: 'High-quality landscape',
    description:
      'Full project canvas at up to 30 fps with the highest configured recording bitrate.',
    aspect: 'landscape',
    maxWidth: 3_840,
    maxHeight: 2_160,
    maxFps: 30,
    videoBitsPerSecond: 8_000_000,
    audioBitsPerSecond: 128_000,
  },
  {
    id: 'standard-landscape',
    name: 'Standard landscape',
    description: 'A 720p-class landscape recording with a moderate bitrate.',
    aspect: 'landscape',
    maxWidth: 1_280,
    maxHeight: 720,
    maxFps: 30,
    videoBitsPerSecond: 4_000_000,
    audioBitsPerSecond: 128_000,
  },
  {
    id: 'vertical-short',
    name: 'Vertical short-form',
    description: 'A 1080p-class portrait recording for short-form video.',
    aspect: 'portrait',
    maxWidth: 1_080,
    maxHeight: 1_920,
    maxFps: 30,
    videoBitsPerSecond: 6_000_000,
    audioBitsPerSecond: 128_000,
  },
  {
    id: 'square',
    name: 'Square video',
    description: 'A square recording at up to 1080 × 1080.',
    aspect: 'square',
    maxWidth: 1_080,
    maxHeight: 1_080,
    maxFps: 30,
    videoBitsPerSecond: 5_000_000,
    audioBitsPerSecond: 128_000,
  },
  {
    id: 'lightweight',
    name: 'Lightweight preview',
    description: 'A smaller 24 fps recording intended for review, not final delivery.',
    aspect: 'any',
    maxWidth: 854,
    maxHeight: 854,
    maxFps: 24,
    videoBitsPerSecond: 1_200_000,
    audioBitsPerSecond: 96_000,
  },
  {
    id: 'custom',
    name: 'Custom export',
    description: 'Choose the format, scale and frame rate manually.',
    aspect: 'any',
    maxWidth: 3_840,
    maxHeight: 3_840,
    maxFps: 60,
    videoBitsPerSecond: 4_000_000,
    audioBitsPerSecond: 128_000,
  },
];

function even(value: number): number {
  return Math.max(128, Math.round(value / 2) * 2);
}

function aspectMatches(preset: VideoExportPreset, width: number, height: number): boolean {
  if (preset.aspect === 'any') return true;
  if (preset.aspect === 'landscape') return width > height;
  if (preset.aspect === 'portrait') return height > width;
  return Math.abs(width - height) <= Math.max(2, Math.round(Math.max(width, height) * 0.02));
}

function scaleToFit(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number,
): { width: number; height: number; scale: number } {
  const scale = Math.min(1, maxWidth / width, maxHeight / height);
  return {
    width: even(width * scale),
    height: even(height * scale),
    scale,
  };
}

export function videoExportPreset(id: string): VideoExportPreset {
  return VIDEO_EXPORT_PRESETS.find((preset) => preset.id === id) ?? VIDEO_EXPORT_PRESETS[5]!;
}

export function resolveVideoExportPreset(
  id: VideoExportPresetId,
  project: Pick<VideoProjectDetail, 'width' | 'height' | 'fps'>,
): VideoExportPresetResolution {
  const preset = videoExportPreset(id);
  if (!aspectMatches(preset, project.width, project.height)) {
    const required =
      preset.aspect === 'landscape'
        ? 'landscape'
        : preset.aspect === 'portrait'
          ? 'portrait'
          : 'square';
    return {
      preset,
      supported: false,
      reason: `This preset needs a ${required} project canvas. The current canvas is ${project.width}×${project.height}.`,
      output: null,
    };
  }
  const resolved = scaleToFit(project.width, project.height, preset.maxWidth, preset.maxHeight);
  const fps = Math.min(project.fps, preset.maxFps);
  return {
    preset,
    supported: true,
    reason: null,
    output: {
      width: resolved.width,
      height: resolved.height,
      fps,
      videoBitsPerSecond: preset.videoBitsPerSecond,
      audioBitsPerSecond: preset.audioBitsPerSecond,
    },
  };
}

/**
 * A defensible size estimate from the bitrates explicitly passed to the
 * browser recorder. It is not a prediction of the final container size.
 */
export function estimateExportBytes(
  durationSeconds: number,
  output: Pick<VideoExportOutput, 'videoBitsPerSecond' | 'audioBitsPerSecond'>,
  includesAudio: boolean,
): number {
  if (durationSeconds <= 0) return 0;
  const bitsPerSecond = output.videoBitsPerSecond + (includesAudio ? output.audioBitsPerSecond : 0);
  return Math.round((bitsPerSecond / 8) * durationSeconds * 1.03);
}

export function formatEstimatedSize(bytes: number): string {
  if (bytes <= 0) return 'unknown';
  if (bytes < 1024 * 1024) return `about ${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `about ${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
