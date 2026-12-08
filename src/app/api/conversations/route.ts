import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getConversationRepository } from '@/lib/modules/conversation';
import { toPublicError } from '@/lib/platform/errors';
import {
  assertSameOrigin,
  noStoreJson,
  readOptionalJsonBody,
  requestId,
} from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';

const createSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
});

export async function GET(request: Request) {
  const id = requestId(request);

  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const limitParam = url.searchParams.get('limit');
    const cursor = url.searchParams.get('cursor');
    const savedOnly = url.searchParams.get('saved') === 'true';

    const page = await getConversationRepository().list(session.subject, {
      limit: limitParam ? Number(limitParam) : undefined,
      cursor,
      savedOnly,
    });

    return noStoreJson({ ...page, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('conversations.list_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);

  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readOptionalJsonBody(request, createSchema);
    const conversation = await getConversationRepository().create(session.subject, payload ?? {});

    logger.info('conversation.created', {
      requestId: id,
      conversationId: conversation.id,
      role: session.role,
    });

    return noStoreJson({ conversation, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('conversations.create_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
