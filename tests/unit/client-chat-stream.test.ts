import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/client/api';
import { streamMessage, type ChatStreamEvent } from '@/lib/client/chat-stream';

function streamResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('client chat stream parser', () => {
  it('parses events split across transport chunks', async () => {
    const body = [
      'event: start\ndata: {"requestId":"r1","assistantMessage":{"id":"a1"}}\n\n',
      'event: delta\ndata: {"text":"Hel"}\n\nevent: delta\ndata: {"text":"lo"}\n\n',
      ': keep-alive\n\n',
      'event: done\ndata: {"finishReason":"completed","assistantMessage":{"id":"a1"}}\n\n',
    ];
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          streamResponse([body[0]!, body[1]!.slice(0, 25), body[1]!.slice(25), body[2]!, body[3]!]),
        ),
    );

    const events: ChatStreamEvent[] = [];
    await streamMessage({
      conversationId: 'conversation-1',
      content: 'Hello',
      clientRequestId: 'client-request-1',
      onEvent: (event) => events.push(event),
    });

    expect(events.map((event) => event.type)).toEqual(['start', 'delta', 'delta', 'done']);
    expect(events[1]).toEqual({ type: 'delta', text: 'Hel' });
    expect(events[2]).toEqual({ type: 'delta', text: 'lo' });

    const init = vi.mocked(fetch).mock.calls[0]?.[1];
    expect(JSON.parse(init?.body as string)).toEqual({
      content: 'Hello',
      clientRequestId: 'client-request-1',
    });
  });

  it('surfaces a JSON API error before reading a stream', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { code: 'conflict', message: 'Verify the Gemini connection in Settings.' },
          }),
          { status: 409, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );

    await expect(
      streamMessage({
        conversationId: 'conversation-1',
        content: 'Hello',
        onEvent: () => undefined,
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'conflict',
      message: 'Verify the Gemini connection in Settings.',
    });
  });

  it('ignores malformed event blocks without fabricating output', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          streamResponse([
            'event: delta\ndata: not-json\n\n',
            'event: delta\ndata: {"text":"real"}\n\n',
          ]),
        ),
    );

    const events: ChatStreamEvent[] = [];
    await streamMessage({
      conversationId: 'conversation-1',
      content: 'Hello',
      onEvent: (event) => events.push(event),
    });

    expect(events).toEqual([{ type: 'delta', text: 'real' }]);
  });

  it('reports an empty response body as an explicit failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 200 })));

    await expect(
      streamMessage({
        conversationId: 'conversation-1',
        content: 'Hello',
        onEvent: () => undefined,
      }),
    ).rejects.toBeInstanceOf(ApiError);
  });
});
