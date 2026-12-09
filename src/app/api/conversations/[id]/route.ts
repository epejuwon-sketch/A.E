import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getAttachmentRepository } from '@/lib/modules/attachments';
import { getConversationRepository } from '@/lib/modules/conversation';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';

const patchSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    saved: z.boolean().optional(),
  })
  .refine((value) => value.title !== undefined || value.saved !== undefined, {
    message: 'Provide a title, a saved flag, or both.',
  });

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);

  try {
    const session = await requireSession();
    const { id: conversationId } = await context.params;
    const conversation = await getConversationRepository().get(session.subject, conversationId);
    if (!conversation) throw new NotFoundError('Conversation not found.');

    return noStoreJson({ conversation, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('conversation.read_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);

  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: conversationId } = await context.params;
    const payload = await readJsonBody(request, patchSchema);
    const repository = getConversationRepository();

    let conversation = await repository.get(session.subject, conversationId);
    if (!conversation) throw new NotFoundError('Conversation not found.');

    if (payload.title !== undefined) {
      conversation = (await repository.rename(session.subject, conversationId, payload.title))
        ? ((await repository.get(session.subject, conversationId)) ?? conversation)
        : conversation;
    }

    if (payload.saved !== undefined) {
      conversation = (await repository.setSaved(session.subject, conversationId, payload.saved))
        ? ((await repository.get(session.subject, conversationId)) ?? conversation)
        : conversation;
    }

    if (!conversation) throw new NotFoundError('Conversation not found.');

    logger.info('conversation.updated', {
      requestId: id,
      conversationId,
      fields: Object.keys(payload),
    });

    return noStoreJson({ conversation, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('conversation.update_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const id = requestId(request);

  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: conversationId } = await context.params;
    const removed = await getConversationRepository().remove(session.subject, conversationId);
    if (!removed) throw new NotFoundError('Conversation not found.');
    const attachments = await getAttachmentRepository().removeForConversation(
      session.subject,
      conversationId,
    );

    logger.info('conversation.deleted', {
      requestId: id,
      conversationId,
      attachments: attachments.attachments,
      cleanupPending: attachments.cleanup.pending,
    });
    return noStoreJson({ deleted: true, conversationId, attachments, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('conversation.delete_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
