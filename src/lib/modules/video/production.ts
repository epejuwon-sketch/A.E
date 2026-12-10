import type { MediaAssetSummary } from '@/lib/modules/multimodal';

import type { VideoNarrationScript, VideoProjectDetail, VideoTimelineDocument } from './types';

export interface VideoProductionIssue {
  code: string;
  severity: 'error' | 'warning';
  message: string;
  clipId: string | null;
}

export interface VideoProductionReviewResult {
  ready: boolean;
  errors: VideoProductionIssue[];
  warnings: VideoProductionIssue[];
  sceneCount: number;
  audioClipCount: number;
}

function issue(
  severity: VideoProductionIssue['severity'],
  code: string,
  message: string,
  clipId: string | null = null,
): VideoProductionIssue {
  return { code, severity, message, clipId };
}

const KIND_FOR_CLIP = {
  image: 'image',
  video: 'video',
  audio: 'audio',
} as const;

export function reviewVideoProject(input: {
  timeline: VideoTimelineDocument;
  assets: VideoProjectDetail['assets'];
  narration: VideoNarrationScript[];
  narrationRequired: boolean;
  durationSeconds: number;
}): VideoProductionReviewResult {
  const errors: VideoProductionIssue[] = [];
  const warnings: VideoProductionIssue[] = [];
  const assets = new Map<string, MediaAssetSummary>(
    input.assets.map((entry) => [entry.asset.id, entry.asset]),
  );
  const scenes = input.timeline.tracks
    .filter((track) => track.kind === 'visual')
    .flatMap((track) => track.clips)
    .filter((clip) => clip.type === 'image' || clip.type === 'video');
  let audioClipCount = 0;
  for (const track of input.timeline.tracks) {
    for (const clip of track.clips) {
      if (clip.type === 'text') continue;
      if (clip.type === 'audio') audioClipCount += 1;
      if (!clip.assetId) {
        if (clip.type === 'image') continue;
        errors.push(
          issue('error', 'missing_media', `A ${clip.type} clip has no media asset.`, clip.id),
        );
        continue;
      }
      const asset = assets.get(clip.assetId);
      if (!asset) {
        errors.push(
          issue(
            'error',
            'missing_media',
            `A ${clip.type} clip references media that is not in this project.`,
            clip.id,
          ),
        );
        continue;
      }
      const expected = KIND_FOR_CLIP[clip.type];
      if (asset.kind !== expected) {
        errors.push(
          issue(
            'error',
            'wrong_media_kind',
            `A ${clip.type} clip references a ${asset.kind} asset.`,
            clip.id,
          ),
        );
      }
      const availableDuration = asset.media?.durationSeconds ?? null;
      if (
        availableDuration !== null &&
        clip.type !== 'image' &&
        clip.trimStart + clip.duration > availableDuration + 1
      ) {
        errors.push(
          issue(
            'error',
            'media_too_short',
            `A ${clip.type} clip runs past the declared source duration.`,
            clip.id,
          ),
        );
      }
      if (availableDuration === null && clip.type !== 'image') {
        warnings.push(
          issue(
            'warning',
            'source_duration_unverified',
            `The source duration is unavailable for a ${clip.type} clip. The browser must decode it during export.`,
            clip.id,
          ),
        );
      }
    }
  }
  if (input.durationSeconds <= 0) {
    errors.push(issue('error', 'empty_timeline', 'Add at least one scene before exporting.'));
  }
  if (scenes.length === 0) {
    errors.push(issue('error', 'no_scenes', 'The timeline has no visual scene.'));
  }

  for (const script of input.narration) {
    if (script.status !== 'accepted') continue;
    if (script.sceneClipId && !scenes.some((clip) => clip.id === script.sceneClipId)) {
      warnings.push(
        issue(
          'warning',
          'orphan_narration',
          `Narration “${script.title}” is linked to a scene that is no longer on the timeline.`,
        ),
      );
    }
    const scene = scenes.find((clip) => clip.id === script.sceneClipId);
    if (scene && script.estimatedSeconds > scene.duration + 0.5) {
      warnings.push(
        issue(
          'warning',
          'narration_overrun',
          `Narration “${script.title}” is estimated at ${script.estimatedSeconds.toFixed(1)}s but its scene is ${scene.duration.toFixed(1)}s.`,
          scene.id,
        ),
      );
    }
  }

  if (input.narrationRequired) {
    const accepted = input.narration.some((script) => {
      if (script.status !== 'accepted') return false;
      const body = script.versions[0]?.body.trim() ?? '';
      return body.length > 0 || script.audio.length > 0;
    });
    if (!accepted) {
      errors.push(
        issue(
          'error',
          'narration_required',
          'This project requires an accepted narration script before export.',
        ),
      );
    }
    const narrationAudioIds = new Set(
      input.narration.flatMap((script) => script.audio.map((entry) => entry.attachmentId)),
    );
    const placed = input.timeline.tracks.some((track) =>
      track.clips.some((clip) => clip.type === 'audio' && narrationAudioIds.has(clip.assetId)),
    );
    if (!placed) {
      warnings.push(
        issue(
          'warning',
          'narration_not_placed',
          'No generated or imported narration audio is placed on the timeline.',
        ),
      );
    }
  }

  return {
    ready: errors.length === 0,
    errors,
    warnings,
    sceneCount: scenes.length,
    audioClipCount,
  };
}
