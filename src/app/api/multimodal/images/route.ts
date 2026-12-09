import { z } from 'zod';

import { getAttachmentRepository } from '@/lib/modules/attachments';
import { getConversationRepository } from '@/lib/modules/conversation';
import { IMAGE_ASPECT_RATIOS } from '@/lib/modules/intelligence';
import { getJobService } from '@/lib/modules/jobs';
import { getMultimodalService } from '@/lib/modules/multimodal';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

import { multimodalErrorResponse, requireMultimodalOwner } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const imageSchema = z
  .object({
    conversationId: z.string().trim().min(1).max(128),
    prompt: z.string().trim().min(1).max(2_000),
    aspectRatio: z.enum(IMAGE_ASPECT_RATIOS).default('1:1'),
    numberOfImages: z.number().int().min(1).max(4).default(1),
    sourceAttachmentId: z.string().trim().min(1).max(128).optional(),
    clientRequestId: z.uuid().optional(),
  })
  .strict();

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireMultimodalOwner();
    const payload = await readJsonBody(request, imageSchema);
    const conversation = await getConversationRepository().get(
      session.subject,
      payload.conversationId,
    );
    if (!conversation) throw new NotFoundError('Conversation not found.');

    if (payload.sourceAttachmentId) {
      const source = await getAttachmentRepository().get(
        session.subject,
        payload.sourceAttachmentId,
      );
      if (!source || source.conversationId !== payload.conversationId) {
        throw new NotFoundError('The source image was not found in this conversation.');
      }
      if (source.kind !== 'image') throw new ValidationError('Only an image can be edited.');
    }

    const service = getMultimodalService();
    const readiness = await service.status(session.subject);
    if (!readiness.imageGeneration.available) {
      throw new ConflictError(readiness.imageGeneration.detail);
    }
    if (payload.sourceAttachmentId && !readiness.imageGeneration.editModel) {
      throw new ConflictError(
        'Image editing is not configured. Set GEMINI_IMAGE_EDIT_MODEL before editing an image.',
      );
    }

    const jobType = payload.sourceAttachmentId
      ? 'multimodal.image.edit'
      : 'multimodal.image.generate';
    const idempotencyKey = `image:${payload.clientRequestId ?? id}`;
    const { job, deduplicated } = await getJobService().createJob(session.subject, {
      jobType,
      title: payload.sourceAttachmentId
        ? `Edit image: ${payload.prompt.slice(0, 100)}`
        : `Generate image: ${payload.prompt.slice(0, 100)}`,
      description:
        'Owner-requested multimodal image work. Output is persisted only after real bytes arrive.',
      payload: {
        conversationId: payload.conversationId,
        prompt: payload.prompt,
        aspectRatio: payload.aspectRatio,
        numberOfImages: payload.sourceAttachmentId ? 1 : payload.numberOfImages,
        ...(payload.sourceAttachmentId ? { sourceAttachmentId: payload.sourceAttachmentId } : {}),
      },
      conversationId: payload.conversationId,
      idempotencyKey,
      priority: 60,
      notifyOn: 'always',
    });
    logger.info('multimodal.image_job_requested', {
      requestId: id,
      jobId: job.id,
      conversationId: payload.conversationId,
      editing: Boolean(payload.sourceAttachmentId),
      deduplicated,
    });
    return noStoreJson({ job, deduplicated, requestId: id }, { status: 202 });
  } catch (error) {
    return multimodalErrorResponse(error, id, 'multimodal.images');
  }
}
