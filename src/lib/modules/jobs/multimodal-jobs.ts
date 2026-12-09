import { z } from 'zod';

import type { RegisteredJobType } from './types';

const imageAspect = z.enum(['1:1', '3:4', '4:3', '9:16', '16:9']);
const resourceId = z.string().trim().min(1).max(128);

const imageBase = {
  conversationId: resourceId,
  prompt: z.string().trim().min(1).max(2_000),
  aspectRatio: imageAspect.default('1:1'),
  numberOfImages: z.number().int().min(1).max(4).default(1),
};

const imageGenerateSchema = z.object(imageBase).strict();
const imageEditSchema = z.object({ ...imageBase, sourceAttachmentId: resourceId }).strict();
const audioTranscribeSchema = z.object({ attachmentId: resourceId }).strict();

export const MULTIMODAL_JOB_TYPES: readonly RegisteredJobType[] = [
  {
    id: 'multimodal.image.generate',
    name: 'Generate an image',
    description:
      'Generates real image bytes through the configured provider, stores them as a conversation asset and links the result to the conversation.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['multimodal.image'],
    defaultTimeoutMs: 150_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: ['multimodal.image_generation'],
    payloadSchema: imageGenerateSchema,
  },
  {
    id: 'multimodal.image.edit',
    name: 'Edit an image',
    description:
      'Creates a new image version from an existing conversation image without modifying the original file.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['multimodal.image'],
    defaultTimeoutMs: 150_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: ['multimodal.image_editing'],
    payloadSchema: imageEditSchema,
  },
  {
    id: 'multimodal.audio.transcribe',
    name: 'Transcribe audio',
    description:
      'Transcribes an owner-scoped conversation audio attachment through the existing Gemini provider and stores the transcript on the attachment.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['multimodal.transcription'],
    defaultTimeoutMs: 120_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: ['multimodal.audio_transcription'],
    payloadSchema: audioTranscribeSchema,
  },
];
