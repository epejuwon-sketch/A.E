import type { ConversationMessage, ConversationSummary } from '@/lib/modules/conversation';
import type { GenerationUsage } from '@/lib/modules/intelligence';

import { ApiError } from './api';

export type ChatStreamEvent =
  | {
      type: 'start';
      requestId: string;
      userMessage: ConversationMessage | null;
      assistantMessage: ConversationMessage;
      conversation: ConversationSummary;
      model: string;
      memory?: {
        count: number;
        conflictCount: number;
        failed: boolean;
        documents: number;
      };
    }
  | { type: 'delta'; text: string }
  | {
      type: 'done';
      requestId: string;
      assistantMessage: ConversationMessage;
      conversation: ConversationSummary;
      usage: GenerationUsage | null;
      finishReason: string;
      replayed?: boolean;
    }
  | {
      type: 'cancelled';
      requestId: string;
      assistantMessage: ConversationMessage;
      conversation: ConversationSummary;
    }
  | {
      type: 'error';
      requestId: string;
      code: string;
      message: string;
      retryable: boolean;
      assistantMessage: ConversationMessage | null;
      conversation: ConversationSummary | null;
    };

export interface SendMessageOptions {
  conversationId: string;
  content?: string;
  attachmentIds?: string[];
  retryOf?: string;
  clientRequestId?: string;
  signal?: AbortSignal;
  onEvent: (event: ChatStreamEvent) => void;
}

function parseEvent(block: string): ChatStreamEvent | null {
  let event = 'message';
  const data: string[] = [];

  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }

  if (data.length === 0) return null;
  let payload: unknown;
  try {
    payload = JSON.parse(data.join('\n'));
  } catch {
    return null;
  }
  if (typeof payload !== 'object' || payload === null) return null;

  return { type: event, ...(payload as Record<string, unknown>) } as ChatStreamEvent;
}

/** Streams a message and reports each validated SSE event to the caller. */
export async function streamMessage(options: SendMessageOptions): Promise<void> {
  const headers = new Headers({ accept: 'text/event-stream' });
  const body: Record<string, string | string[]> = {};
  if (options.content !== undefined) body.content = options.content;
  if (options.attachmentIds !== undefined) body.attachmentIds = options.attachmentIds;
  if (options.retryOf !== undefined) body.retryOf = options.retryOf;
  if (options.clientRequestId !== undefined) body.clientRequestId = options.clientRequestId;
  headers.set('content-type', 'application/json');

  const response = await fetch(`/api/conversations/${options.conversationId}/messages`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    credentials: 'same-origin',
    cache: 'no-store',
    signal: options.signal,
  });

  if (!response.ok) {
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const errorBody = payload as { error?: { code?: string; message?: string } } | null;
    throw new ApiError(
      response.status,
      errorBody?.error?.code ?? 'request_failed',
      errorBody?.error?.message ?? 'The message could not be sent.',
    );
  }

  if (!response.body) throw new ApiError(502, 'stream_unavailable', 'The reply stream was empty.');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const event = parseEvent(block);
        if (event) options.onEvent(event);
        boundary = buffer.indexOf('\n\n');
      }
    }
    buffer += decoder.decode();
    const finalEvent = parseEvent(buffer.trim());
    if (finalEvent) options.onEvent(finalEvent);
  } finally {
    reader.releaseLock();
  }
}
