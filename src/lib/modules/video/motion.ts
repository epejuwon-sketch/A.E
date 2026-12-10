import type {
  VideoClip,
  VideoImageClip,
  VideoMediaClip,
  VideoMotion,
  VideoTextClip,
  VideoTimelineDocument,
  VideoTrack,
} from './types';

const EPSILON = 0.0001;

export function clipEnd(clip: Pick<VideoClip, 'start' | 'duration'>): number {
  return clip.start + clip.duration;
}

export function timelineDuration(timeline: VideoTimelineDocument): number {
  let end = 0;
  for (const track of timeline.tracks) {
    for (const clip of track.clips) end = Math.max(end, clipEnd(clip));
  }
  return Math.round(end * 1_000) / 1_000;
}

export function activeClipAt(track: VideoTrack, time: number): VideoClip | null {
  if (track.hidden && track.kind !== 'audio') return null;
  return (
    track.clips.find((clip) => time + EPSILON >= clip.start && time < clipEnd(clip) - EPSILON) ??
    null
  );
}

export function clipLocalTime(clip: Pick<VideoClip, 'start'>, time: number): number {
  return Math.max(0, time - clip.start);
}

export function mediaSourceTime(
  clip: Pick<VideoClip, 'start' | 'duration'> & { trimStart: number },
  time: number,
): number {
  return Math.max(0, clip.trimStart + Math.max(0, time - clip.start));
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, value));
}

export function fadeProgress(
  localTime: number,
  duration: number,
  inDuration: number,
  outDuration: number,
): number {
  let value = 1;
  if (inDuration > 0 && localTime < inDuration) value = localTime / inDuration;
  if (outDuration > 0 && localTime > duration - outDuration) {
    value = Math.min(value, (duration - localTime) / outDuration);
  }
  return clamp(value);
}

export interface ClipTransform {
  opacity: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

export function motionTransform(
  motion: VideoMotion,
  clip: Pick<VideoMediaClip | VideoImageClip, 'start' | 'duration'>,
  time: number,
): ClipTransform {
  const local = Math.max(0, Math.min(clip.duration, time - clip.start));
  const progress = clip.duration > 0 ? local / clip.duration : 0;
  const opacity = fadeProgress(local, clip.duration, motion.inDuration, motion.outDuration);
  const inProgress = motion.inDuration > 0 ? clamp(local / motion.inDuration) : local > 0 ? 1 : 0;
  const outProgress =
    motion.outDuration > 0
      ? clamp((clip.duration - local) / motion.outDuration)
      : local > 0
        ? 1
        : 0;
  const eased = 1 - Math.pow(1 - Math.min(inProgress, outProgress), 3);
  switch (motion.preset) {
    case 'fade':
      return { opacity, scale: 1, offsetX: 0, offsetY: 0 };
    case 'slide_left':
      return {
        opacity,
        scale: 1,
        offsetX: (1 - eased) * 0.14,
        offsetY: 0,
      };
    case 'slide_up':
      return {
        opacity,
        scale: 1,
        offsetX: 0,
        offsetY: (1 - eased) * 0.12,
      };
    case 'scale_in':
      return {
        opacity,
        scale: 0.94 + eased * 0.06,
        offsetX: 0,
        offsetY: 0,
      };
    case 'ken_burns':
      return {
        opacity,
        scale: 1 + progress * 0.06,
        offsetX: 0,
        offsetY: 0,
      };
    case 'none':
    default:
      return { opacity: 1, scale: 1, offsetX: 0, offsetY: 0 };
  }
}

export function transitionAlpha(
  transition: { kind: 'cut' | 'fade'; duration: number },
  localTime: number,
): number {
  if (transition.kind !== 'fade' || transition.duration <= 0) return 0;
  if (localTime >= transition.duration) return 0;
  return 1 - clamp(localTime / transition.duration);
}

export function audioGain(
  clip: { duration: number; volume: number; fadeIn: number; fadeOut: number; muted: boolean },
  trackVolume: number,
  time: number,
  clipStart: number,
): number {
  if (clip.muted) return 0;
  const local = Math.max(0, Math.min(clip.duration, time - clipStart));
  let gain = clip.volume * trackVolume;
  if (clip.fadeIn > 0 && local < clip.fadeIn) gain *= local / clip.fadeIn;
  if (clip.fadeOut > 0 && local > clip.duration - clip.fadeOut) {
    gain *= (clip.duration - local) / clip.fadeOut;
  }
  return clamp(gain);
}

export function textOpacity(
  clip: Pick<VideoTextClip, 'start' | 'duration' | 'motion'>,
  time: number,
): number {
  const local = Math.max(0, Math.min(clip.duration, time - clip.start));
  return fadeProgress(local, clip.duration, clip.motion.inDuration, clip.motion.outDuration);
}
