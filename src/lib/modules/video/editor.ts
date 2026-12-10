import type {
  VideoAudioClip,
  VideoClip,
  VideoImageClip,
  VideoMediaClip,
  VideoTextClip,
  VideoTimelineDocument,
  VideoTrack,
} from './types';

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function findClip(
  timeline: VideoTimelineDocument,
  clipId: string,
): { track: VideoTrack; clip: VideoClip; index: number } | null {
  for (const track of timeline.tracks) {
    const index = track.clips.findIndex((clip) => clip.id === clipId);
    if (index >= 0) return { track, clip: track.clips[index]!, index };
  }
  return null;
}

export function updateClip(
  timeline: VideoTimelineDocument,
  clipId: string,
  update: (clip: VideoClip) => VideoClip,
): VideoTimelineDocument {
  return {
    ...timeline,
    tracks: timeline.tracks.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => (clip.id === clipId ? update(clip) : clip)),
    })),
  };
}

export function removeClip(timeline: VideoTimelineDocument, clipId: string): VideoTimelineDocument {
  return {
    ...timeline,
    tracks: timeline.tracks.map((track) => ({
      ...track,
      clips: track.clips.filter((clip) => clip.id !== clipId),
    })),
  };
}

export function addClip(
  timeline: VideoTimelineDocument,
  trackId: string,
  clip: VideoClip,
): VideoTimelineDocument {
  return {
    ...timeline,
    tracks: timeline.tracks.map((track) =>
      track.id === trackId ? { ...track, clips: [...track.clips, clip] } : track,
    ),
  };
}

export function sceneTrack(timeline: VideoTimelineDocument): VideoTrack | null {
  return timeline.tracks.find((track) => track.kind === 'visual') ?? null;
}

export function sceneClips(
  timeline: VideoTimelineDocument,
): Array<{ clip: VideoImageClip | VideoMediaClip; trackId: string }> {
  const track = sceneTrack(timeline);
  if (!track) return [];
  return track.clips
    .filter(
      (clip): clip is VideoImageClip | VideoMediaClip =>
        clip.type === 'image' || clip.type === 'video',
    )
    .sort((left, right) => left.start - right.start)
    .map((clip) => ({ clip, trackId: track.id }));
}

export function sceneDuration(timeline: VideoTimelineDocument): number {
  const scenes = sceneClips(timeline);
  if (scenes.length === 0) return 0;
  return Math.max(...scenes.map(({ clip }) => clip.start + clip.duration));
}

export function reflowSceneTrack(timeline: VideoTimelineDocument): VideoTimelineDocument {
  const track = sceneTrack(timeline);
  if (!track) return timeline;
  let cursor = 0;
  const clips = [...track.clips]
    .filter((clip) => clip.type === 'image' || clip.type === 'video')
    .sort((left, right) => left.start - right.start)
    .map((clip) => {
      const shifted = { ...clip, start: cursor };
      cursor += clip.duration;
      return shifted;
    });
  return {
    ...timeline,
    tracks: timeline.tracks.map((entry) => (entry.id === track.id ? { ...entry, clips } : entry)),
  };
}

export function moveScene(
  timeline: VideoTimelineDocument,
  clipId: string,
  direction: -1 | 1,
): VideoTimelineDocument {
  const track = sceneTrack(timeline);
  if (!track) return timeline;
  const scenes = track.clips
    .filter((clip) => clip.type === 'image' || clip.type === 'video')
    .sort((left, right) => left.start - right.start);
  const index = scenes.findIndex((clip) => clip.id === clipId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= scenes.length) return timeline;
  const reordered = [...scenes];
  const [item] = reordered.splice(index, 1);
  if (!item) return timeline;
  reordered.splice(target, 0, item);
  let cursor = 0;
  const repositioned = reordered.map((clip) => {
    const shifted = { ...clip, start: cursor };
    cursor += clip.duration;
    return shifted;
  });
  return {
    ...timeline,
    tracks: timeline.tracks.map((entry) =>
      entry.id === track.id ? { ...entry, clips: repositioned } : entry,
    ),
  };
}

export function sceneTitle(clip: VideoImageClip | VideoMediaClip): string {
  return clip.scene.title.trim() || (clip.type === 'video' ? 'Video scene' : 'Untitled scene');
}

const BASE_SCENE = {
  transition: { kind: 'fade' as const, duration: 0.4 },
  fit: 'cover' as const,
  radius: 0,
  opacity: 1,
  motion: { preset: 'ken_burns' as const, inDuration: 0.6, outDuration: 0.6 },
};

export function makeImageClip(input: {
  assetId: string | null;
  start: number;
  duration: number;
  title?: string;
  description?: string;
}): VideoImageClip {
  return {
    id: makeId(),
    type: 'image',
    assetId: input.assetId,
    start: input.start,
    duration: input.duration,
    ...BASE_SCENE,
    scene: {
      title: input.title ?? '',
      description: input.description ?? '',
      notes: '',
    },
  };
}

export function makeVideoClip(input: {
  assetId: string;
  start: number;
  duration: number;
  trimStart?: number;
  title?: string;
}): VideoMediaClip {
  return {
    id: makeId(),
    type: 'video',
    assetId: input.assetId,
    start: input.start,
    duration: input.duration,
    trimStart: input.trimStart ?? 0,
    ...BASE_SCENE,
    motion: { preset: 'none', inDuration: 0, outDuration: 0 },
    scene: { title: input.title ?? '', description: '', notes: '' },
  };
}

export function makeTextClip(input: {
  text: string;
  start: number;
  duration: number;
  position?: VideoTextClip['position'];
  fontSize?: number;
}): VideoTextClip {
  return {
    id: makeId(),
    type: 'text',
    text: input.text,
    start: input.start,
    duration: input.duration,
    transition: { kind: 'cut', duration: 0 },
    fontFamily: 'orbitron',
    fontSize: input.fontSize ?? 64,
    fontWeight: 600,
    color: '#f1f2f4',
    backgroundColor: null,
    align: 'center',
    position: input.position ?? 'lower',
    lineHeight: 1.1,
    motion: { preset: 'fade', inDuration: 0.4, outDuration: 0.4 },
  };
}

export function makeAudioClip(input: {
  assetId: string;
  start: number;
  duration: number;
  trimStart?: number;
}): VideoAudioClip {
  return {
    id: makeId(),
    type: 'audio',
    assetId: input.assetId,
    start: input.start,
    duration: input.duration,
    trimStart: input.trimStart ?? 0,
    volume: 0.8,
    fadeIn: 0.3,
    fadeOut: 0.5,
    muted: false,
    transition: { kind: 'cut', duration: 0 },
  };
}
