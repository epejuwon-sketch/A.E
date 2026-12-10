import { z } from 'zod';

import type { RegisteredJobType } from './types';

const resourceId = z.string().trim().min(1).max(128);

const narrationGenerateSchema = z
  .object({
    projectId: resourceId,
    scriptId: resourceId,
    voice: z.string().trim().min(1).max(80),
    language: z.string().trim().max(24).optional(),
  })
  .strict();

export const VIDEO_JOB_TYPES: readonly RegisteredJobType[] = [
  {
    id: 'video.narration.generate',
    name: 'Generate narration audio',
    description:
      'Sends an accepted narration script to the configured Gemini TTS model, validates the returned WAV container and stores the audio with project provenance.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['video.narration.generate'],
    defaultTimeoutMs: 180_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: ['video.narration_generation'],
    payloadSchema: narrationGenerateSchema,
  },
];
