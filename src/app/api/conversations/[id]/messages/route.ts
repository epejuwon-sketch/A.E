import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getConversationRepository } from '@/lib/modules/conversation';
import {
  assertChatRateLimit,
  getDefaultProvider,
  streamAssistantReply,
} from '@/lib/modules/intelligence';
import { ConflictError, NotFoundError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';
import { encodeSseEvent, sseHeartbeat } from '@/lib/platform/sse';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const sendSchema = z
  .object({
    content: z.string().trim().max(8000).optional(),
    retryOf: z.uuid().optional(),
    clientRequestId: z.uuid().optional(),
    attachmentIds: z.array(z.uuid()).max(8).optional(),
  })
  .refine((value) => Boolean(value.retryOf || value.content || value.attachmentIds?.length), {
    message: 'A message, an attachment, or a failed reply to retry is required.',
    path: ['content'],
  });

interface RouteContext {
  params: Promise<{ id: string }>;
}

function sseHeaders(id: string): Headers {
  const headers = new Headers();
  headers.set('content-type', 'text/event-stream; charset=utf-8');
  headers.set('cache-control', 'no-store, no-cache, must-revalidate');
  headers.set('connection', 'keep-alive');
  headers.set('x-accel-buffering', 'no');
  headers.set('x-request-id', id);
  return headers;
}

/**
 * Streams a genuine Gemini reply. The user message, pending assistant message,
 * streamed deltas and terminal state are all persisted server-side.
 */
export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);

  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: conversationId } = await context.params;
    const payload = await readJsonBody(request, sendSchema);

    const conversation = await getConversationRepository().get(session.subject, conversationId);
    if (!conversation) throw new NotFoundError('Conversation not found.');

    const provider = getDefaultProvider();
    const providerStatus = await provider.status();
    if (!providerStatus.usable) {
      throw new ConflictError(
        providerStatus.state === 'configured_unverified'
          ? 'Verify the Gemini connection in Settings before sending a message.'
          : 'Gemini is not usable right now. Check Settings for the current status.',
      );
    }

    assertChatRateLimit(session.subject);

    const abort = new AbortController();
    let clientClosed = false;
    const onAbort = () => {
      clientClosed = true;
      abort.abort();
    };
    if (request.signal.aborted) onAbort();
    else request.signal.addEventListener('abort', onAbort, { once: true });

    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          if (clientClosed) return;
          try {
            controller.enqueue(encodeSseEvent(event, data));
          } catch {
            clientClosed = true;
          }
        };
        const heartbeat = setInterval(() => {
          if (clientClosed) return;
          try {
            controller.enqueue(sseHeartbeat());
          } catch {
            clientClosed = true;
          }
        }, 15_000);
        heartbeat.unref?.();

        try {
          for await (const event of streamAssistantReply({
            ownerId: session.subject,
            conversationId,
            requestId: id,
            idempotencyKey: payload.clientRequestId ?? id,
            content: payload.content,
            retryOf: payload.retryOf,
            attachmentIds: payload.attachmentIds,
            signal: abort.signal,
            provider,
          })) {
            if (event.type === 'start') {
              logger.info('intelligence.stream_started', {
                requestId: id,
                conversationId,
                messageId: event.assistantMessage.id,
                model: event.model,
              });
              send('start', event);
            } else if (event.type === 'delta') {
              send('delta', { text: event.text });
            } else if (event.type === 'done') {
              logger.info('intelligence.stream_completed', {
                requestId: id,
                conversationId,
                messageId: event.assistantMessage.id,
                finishReason: event.finishReason,
              });
              send('done', event);
            } else if (event.type === 'cancelled') {
              logger.info('intelligence.stream_cancelled', {
                requestId: id,
                conversationId,
                messageId: event.assistantMessage.id,
              });
              send('cancelled', event);
            } else {
              logger.warn('intelligence.stream_failed', {
                requestId: id,
                conversationId,
                code: event.code,
                retryable: event.retryable,
              });
              send('error', event);
            }
          }
        } catch (error) {
          const { status, body: publicBody } = toPublicError(error);
          if (status >= 500) {
            logger.error('intelligence.stream_unhandled', { requestId: id, conversationId, error });
          }
          send('error', {
            requestId: id,
            code: publicBody.error.code,
            message: publicBody.error.message,
            retryable: status >= 500 || status === 429,
            assistantMessage: null,
            conversation: null,
          });
        } finally {
          clearInterval(heartbeat);
          request.signal.removeEventListener('abort', onAbort);
          if (!clientClosed) {
            try {
              controller.close();
            } catch {
              clientClosed = true;
            }
          }
        }
      },
      cancel() {
        clientClosed = true;
        abort.abort();
      },
    });

    return new Response(body, { headers: sseHeaders(id) });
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
