import { z } from 'zod';

import { STUDIO_FONT_IDS } from '@/lib/modules/studio/fonts';

import {
  VIDEO_FPS_VALUES,
  VIDEO_MAX_CLIPS,
  VIDEO_MAX_DIMENSION,
  VIDEO_MAX_DURATION,
  VIDEO_MAX_TEXT,
  VIDEO_MAX_TRACKS,
  VIDEO_MAX_TRACK_CLIPS,
  VIDEO_MIN_DIMENSION,
  VIDEO_MIN_DURATION,
} from './presets';

const color = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a six-digit hexadecimal colour.');
const resourceId = z.uuid();
const seconds = z.number().finite().min(VIDEO_MIN_DURATION).max(VIDEO_MAX_DURATION);
const offset = z.number().finite().min(0).max(VIDEO_MAX_DURATION);
const opacity = z.number().finite().min(0).max(1);
const font = z.enum(STUDIO_FONT_IDS);

const motion = z
  .object({
    preset: z.enum(['none', 'fade', 'slide_left', 'slide_up', 'scale_in', 'ken_burns']),
    inDuration: z.number().finite().min(0).max(10),
    outDuration: z.number().finite().min(0).max(10),
  })
  .strict();

const transition = z
  .object({
    kind: z.enum(['cut', 'fade']),
    duration: z.number().finite().min(0).max(5),
  })
  .strict();

const scene = z
  .object({
    title: z.string().trim().max(200),
    description: z.string().trim().max(2_000),
    notes: z.string().trim().max(2_000),
  })
  .strict();

const clipBase = {
  id: resourceId,
  start: offset,
  duration: seconds,
  transition,
};

const imageClip = z
  .object({
    ...clipBase,
    type: z.literal('image'),
    assetId: resourceId.nullable(),
    fit: z.enum(['cover', 'contain']),
    radius: z.number().finite().min(0).max(512),
    opacity,
    motion,
    scene,
  })
  .strict();

const videoClip = z
  .object({
    ...clipBase,
    type: z.literal('video'),
    assetId: resourceId,
    trimStart: z.number().finite().min(0).max(VIDEO_MAX_DURATION),
    fit: z.enum(['cover', 'contain']),
    radius: z.number().finite().min(0).max(512),
    opacity,
    motion,
    scene,
  })
  .strict();

const textClip = z
  .object({
    ...clipBase,
    type: z.literal('text'),
    text: z.string().max(VIDEO_MAX_TEXT),
    fontFamily: font,
    fontSize: z.number().finite().min(8).max(512),
    fontWeight: z.union([z.literal(400), z.literal(500), z.literal(600), z.literal(700)]),
    color,
    backgroundColor: color.nullable(),
    align: z.enum(['left', 'center', 'right']),
    position: z.enum(['center', 'lower', 'upper']),
    lineHeight: z.number().finite().min(0.8).max(3),
    motion,
  })
  .strict();

const audioClip = z
  .object({
    ...clipBase,
    type: z.literal('audio'),
    assetId: resourceId,
    trimStart: z.number().finite().min(0).max(VIDEO_MAX_DURATION),
    volume: opacity,
    fadeIn: z.number().finite().min(0).max(30),
    fadeOut: z.number().finite().min(0).max(30),
    muted: z.boolean(),
  })
  .strict();

export const videoClipSchema = z.discriminatedUnion('type', [
  imageClip,
  videoClip,
  textClip,
  audioClip,
]);

const track = z
  .object({
    id: resourceId,
    name: z.string().trim().min(1).max(120),
    kind: z.enum(['visual', 'text', 'audio']),
    hidden: z.boolean(),
    muted: z.boolean(),
    volume: opacity,
    clips: z.array(videoClipSchema).max(VIDEO_MAX_TRACK_CLIPS),
  })
  .strict();

function expectedTrackKind(
  type: 'image' | 'video' | 'text' | 'audio',
): 'visual' | 'text' | 'audio' {
  if (type === 'audio') return 'audio';
  if (type === 'text') return 'text';
  return 'visual';
}

export const videoTimelineSchema = z
  .object({
    version: z.literal(1),
    canvas: z
      .object({
        width: z
          .number()
          .int()
          .min(VIDEO_MIN_DIMENSION)
          .max(VIDEO_MAX_DIMENSION)
          .refine((value) => value % 2 === 0, 'Use an even canvas width.'),
        height: z
          .number()
          .int()
          .min(VIDEO_MIN_DIMENSION)
          .max(VIDEO_MAX_DIMENSION)
          .refine((value) => value % 2 === 0, 'Use an even canvas height.'),
        fps: z.union(VIDEO_FPS_VALUES.map((value) => z.literal(value)) as never),
        background: color,
      })
      .strict(),
    tracks: z.array(track).min(1).max(VIDEO_MAX_TRACKS),
  })
  .strict()
  .superRefine((timeline, context) => {
    const trackIds = new Set<string>();
    const clipIds = new Set<string>();
    let clipCount = 0;
    let end = 0;
    for (const [trackIndex, value] of timeline.tracks.entries()) {
      if (trackIds.has(value.id)) {
        context.addIssue({
          code: 'custom',
          path: ['tracks', trackIndex, 'id'],
          message: 'Every track needs a unique id.',
        });
      }
      trackIds.add(value.id);
      const sorted = [...value.clips].sort((a, b) => a.start - b.start);
      let previousEnd = -1;
      for (const [clipIndex, clip] of sorted.entries()) {
        clipCount += 1;
        if (clipIds.has(clip.id)) {
          context.addIssue({
            code: 'custom',
            path: ['tracks', trackIndex, 'clips', clipIndex, 'id'],
            message: 'Every clip needs a unique id.',
          });
        }
        clipIds.add(clip.id);
        if (expectedTrackKind(clip.type) !== value.kind) {
          context.addIssue({
            code: 'custom',
            path: ['tracks', trackIndex, 'clips', clipIndex, 'type'],
            message: `${clip.type} clips belong on a ${expectedTrackKind(clip.type)} track.`,
          });
        }
        if (clip.start + 0.0001 < previousEnd) {
          context.addIssue({
            code: 'custom',
            path: ['tracks', trackIndex, 'clips', clipIndex, 'start'],
            message: 'Clips on one track cannot overlap.',
          });
        }
        previousEnd = Math.max(previousEnd, clip.start + clip.duration);
        end = Math.max(end, clip.start + clip.duration);
        if (clip.transition.duration > clip.duration + 0.0001) {
          context.addIssue({
            code: 'custom',
            path: ['tracks', trackIndex, 'clips', clipIndex, 'transition', 'duration'],
            message: 'A transition cannot be longer than its clip.',
          });
        }
        if (clip.type !== 'audio') {
          if (clip.motion.inDuration + clip.motion.outDuration > clip.duration + 0.0001) {
            context.addIssue({
              code: 'custom',
              path: ['tracks', trackIndex, 'clips', clipIndex, 'motion'],
              message: 'Motion in and out durations cannot exceed the clip duration.',
            });
          }
        } else if (clip.fadeIn + clip.fadeOut > clip.duration + 0.0001) {
          context.addIssue({
            code: 'custom',
            path: ['tracks', trackIndex, 'clips', clipIndex],
            message: 'Audio fades cannot exceed the clip duration.',
          });
        }
      }
    }
    if (clipCount > VIDEO_MAX_CLIPS) {
      context.addIssue({
        code: 'custom',
        path: ['tracks'],
        message: `A timeline can contain at most ${VIDEO_MAX_CLIPS} clips.`,
      });
    }
    if (end > VIDEO_MAX_DURATION) {
      context.addIssue({
        code: 'custom',
        path: ['tracks'],
        message: `A timeline can run for at most ${VIDEO_MAX_DURATION} seconds.`,
      });
    }
  });

const evenDimension = z
  .number()
  .int()
  .min(VIDEO_MIN_DIMENSION)
  .max(VIDEO_MAX_DIMENSION)
  .refine((value) => value % 2 === 0, 'Use an even dimension.');

const fps = z.union(VIDEO_FPS_VALUES.map((value) => z.literal(value)) as never);

export const videoProjectCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2_000).optional(),
    brief: z.string().trim().max(4_000).optional(),
    templateId: z.string().trim().min(1).max(80).optional(),
    width: evenDimension.optional(),
    height: evenDimension.optional(),
    fps: fps.optional(),
    studioProjectId: resourceId.nullable().optional(),
  })
  .strict();

export const videoProjectUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2_000).optional(),
    brief: z.string().trim().max(4_000).optional(),
    studioProjectId: resourceId.nullable().optional(),
    status: z.enum(['active', 'archived']).optional(),
    timeline: videoTimelineSchema.optional(),
    narrationRequired: z.boolean().optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one change.')
  .refine(
    (value) => value.timeline === undefined || value.expectedVersion !== undefined,
    'Saving a timeline requires the version it was based on.',
  );

export const videoAssetLinkSchema = z.object({ attachmentId: resourceId }).strict();

export const videoVersionRestoreSchema = z.object({ version: z.number().int().min(1) }).strict();

export const videoExportRecordSchema = z
  .object({
    attachmentId: resourceId,
    projectVersion: z.number().int().min(1),
    format: z.enum(['webm', 'mp4']),
    width: evenDimension,
    height: evenDimension,
    fps,
    durationSeconds: seconds,
    presetId: z.string().trim().max(80).nullable().optional(),
    videoBitsPerSecond: z.number().int().min(100_000).max(50_000_000).optional(),
    audioBitsPerSecond: z.number().int().min(16_000).max(512_000).optional(),
  })
  .strict();

const narrationStatus = z.enum(['draft', 'accepted', 'archived']);

export const videoNarrationCreateSchema = z
  .object({
    sceneClipId: resourceId.nullable().optional(),
    title: z.string().trim().min(1).max(200),
    body: z.string().trim().max(10_000).default(''),
    source: z.enum(['owner', 'gemini']).default('owner'),
    provider: z.string().trim().max(80).nullable().optional(),
    model: z.string().trim().max(120).nullable().optional(),
  })
  .strict();

export const videoNarrationUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    body: z.string().trim().max(10_000).optional(),
    sceneClipId: resourceId.nullable().optional(),
    status: narrationStatus.optional(),
    source: z.enum(['owner', 'gemini']).optional(),
    provider: z.string().trim().max(80).nullable().optional(),
    model: z.string().trim().max(120).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one change.');

export const videoNarrationImportSchema = z
  .object({
    attachmentId: resourceId,
    scriptId: resourceId.nullable().optional(),
    sceneClipId: resourceId.nullable().optional(),
  })
  .strict();

export const videoNarrationGenerateSchema = z
  .object({
    voice: z.string().trim().min(1).max(80),
    language: z.string().trim().max(24).optional(),
  })
  .strict();

export const videoDerivedCreateSchema = z
  .object({
    sourceAttachmentId: resourceId,
    attachmentId: resourceId,
    kind: z.enum(['thumbnail', 'filmstrip_frame']),
    timeSeconds: z.number().finite().min(0).max(VIDEO_MAX_DURATION),
    frameIndex: z.number().int().min(0).max(15).nullable().optional(),
    width: z.number().int().min(16).max(3_840),
    height: z.number().int().min(16).max(3_840),
    selected: z.boolean().optional(),
  })
  .strict();

export const videoDerivedSelectSchema = z.object({ selected: z.boolean() }).strict();

export const videoAssistSchema = z
  .object({
    mode: z.enum(['outline', 'titles', 'narration', 'narration_plan', 'production']),
    brief: z.string().trim().max(4_000).optional(),
  })
  .strict();

export const videoNarrationPlanSchema = z
  .object({
    scenes: z
      .array(
        z
          .object({
            sceneTitle: z.string().trim().min(1).max(200),
            text: z.string().trim().min(1).max(10_000),
            durationSeconds: z.number().finite().min(0.5).max(600),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();

export const videoProductionReviewSchema = z
  .object({
    summary: z.string().trim().min(1).max(2_000),
    checklist: z.array(z.string().trim().min(1).max(500)).max(20),
    thumbnailMoments: z
      .array(
        z
          .object({
            sceneTitle: z.string().trim().min(1).max(200),
            timeSeconds: z.number().finite().min(0).max(VIDEO_MAX_DURATION),
          })
          .strict(),
      )
      .max(20),
    recommendedPresetId: z.string().trim().max(80).nullable(),
    limitations: z.array(z.string().trim().min(1).max(500)).max(10),
  })
  .strict();

export const videoOutlineSchema = z
  .object({
    scenes: z
      .array(
        z
          .object({
            title: z.string().trim().min(1).max(200),
            description: z.string().trim().max(2_000),
            durationSeconds: z.number().finite().min(1).max(120),
            visualDirection: z.string().trim().max(1_000),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();
