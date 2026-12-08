import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getConversationRepository } from '@/lib/modules/conversation';
import { getDefaultProvider } from '@/lib/modules/intelligence';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';

const appendSchema = z.object({
  content: z.string().trim().min(1).max(8000),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Persists a user message. No assistant message is fabricated: until Prompt 03
 * verifies Gemini, the response states that no reply was generated.
 */
export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);

  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: conversationId } = await context.params;
    const payload = await readJsonBody(request, appendSchema);

    const result = await getConversationRepository().appendMessage(
      session.subject,
      conversationId,
      {
        role: 'user',
        content: payload.content,
        status: 'complete',
        requestId: id,
      },
    );
    if (!result) throw new NotFoundError('Conversation not found.');

    const provider = await getDefaultProvider().status();

    logger.info('conversation.message_appended', {
      requestId: id,
      conversationId,
      messageId: result.message.id,
      providerState: provider.state,
    });

    return noStoreJson(
      {
        message: result.message,
        conversation: result.conversation,
        assistant: null,
        assistantNotice:
          'Your message is saved. Gemini is not verified yet, so no assistant reply was generated.',
        provider: { id: provider.id, state: provider.state, verified: provider.verified },
        requestId: id,
      },
      { status: 201 },
    );
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('conversation.message_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);

  try {
    const session = await requireSession();
    const { id: conversationId } = await context.params;
    const afterParam = new URL(request.url).searchParams.get('after');
    const after = afterParam === null ? 0 : Number(afterParam);

    const conversation = await getConversationRepository().get(session.subject, conversationId);
    if (!conversation) throw new NotFoundError('Conversation not found.');

    const messages = conversation.messages.filter((message) => message.sequence > after);
    return noStoreJson({
      messages,
      latestSequence: conversation.messages.at(-1)?.sequence ?? 0,
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('conversation.messages_read_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
