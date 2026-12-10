import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConversationView } from '@/components/chat/ConversationView';
import type {
  ConversationDetail,
  ConversationMessage,
  ConversationSummary,
} from '@/lib/modules/conversation';
import type { ProviderStatus } from '@/lib/modules/intelligence';

const pushMock = vi.fn();
const refreshMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock }),
}));

const provider: ProviderStatus = {
  id: 'gemini',
  displayName: 'Gemini',
  state: 'connected',
  verified: true,
  usable: true,
  detail: 'Verified',
  model: 'gemini-test',
  checkedAt: '2026-12-08T12:00:00.000Z',
  lastVerifiedAt: '2026-12-08T12:00:00.000Z',
  lastFailure: null,
};

function summary(overrides: Partial<ConversationSummary> = {}): ConversationSummary {
  return {
    id: 'conversation-1',
    title: 'Streaming',
    createdAt: '2026-12-08T12:00:00.000Z',
    updatedAt: '2026-12-08T12:00:00.000Z',
    lastMessageAt: '2026-12-08T12:00:00.000Z',
    saved: false,
    messageCount: 1,
    preview: 'First',
    ...overrides,
  };
}

function userMessage(content = 'First'): ConversationMessage {
  return {
    id: 'user-1',
    conversationId: 'conversation-1',
    role: 'user',
    content,
    status: 'complete',
    provider: null,
    model: null,
    requestId: null,
    sequence: 1,
    createdAt: '2026-12-08T12:00:00.000Z',
  };
}

function detail(overrides: Partial<ConversationDetail> = {}): ConversationDetail {
  return { ...summary(), messages: [userMessage()], ...overrides };
}

function assistant(content: string, status: ConversationMessage['status']): ConversationMessage {
  return {
    id: 'assistant-1',
    conversationId: 'conversation-1',
    role: 'assistant',
    content,
    status,
    provider: 'gemini',
    model: 'gemini-test',
    requestId: 'request-1',
    sequence: 2,
    createdAt: '2026-12-08T12:00:01.000Z',
  };
}

function sse(events: Array<{ type: string; data: unknown }>): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const event of events) {
          controller.enqueue(
            encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`),
          );
        }
        controller.close();
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  );
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  pushMock.mockReset();
  refreshMock.mockReset();
  window.sessionStorage.clear();
});

describe('streamed conversation states', () => {
  it('sends a stashed first message from the new conversation page', async () => {
    window.sessionStorage.setItem(
      'ae.chat.pending',
      JSON.stringify({ conversationId: 'conversation-1', content: 'First' }),
    );
    const fetchMock = vi.fn().mockResolvedValueOnce(
      sse([
        {
          type: 'start',
          data: {
            requestId: 'request-1',
            userMessage: userMessage(),
            assistantMessage: assistant('', 'pending'),
            conversation: summary({ messageCount: 2 }),
            model: 'gemini-test',
          },
        },
        { type: 'delta', data: { text: 'Streamed' } },
        {
          type: 'done',
          data: {
            requestId: 'request-1',
            assistantMessage: assistant('Streamed', 'complete'),
            conversation: summary({ messageCount: 2, preview: 'Streamed' }),
            usage: null,
            finishReason: 'completed',
          },
        },
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<ConversationView conversation={detail({ messages: [] })} provider={provider} />);

    await waitFor(() => expect(screen.getByText('Streamed')).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    const body = JSON.parse(init?.body as string) as Record<string, string>;
    expect(body.content).toBe('First');
    expect(window.sessionStorage.getItem('ae.chat.pending')).toBeNull();
  });

  it('shows a stop control and preserves the stopped state', async () => {
    const encoder = new TextEncoder();
    const fetchMock = vi
      .fn()
      .mockImplementationOnce((_input: RequestInfo | URL, init?: RequestInit) => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                `event: start\ndata: ${JSON.stringify({
                  requestId: 'request-1',
                  userMessage: { ...userMessage('Stop me'), id: 'user-2' },
                  assistantMessage: assistant('', 'pending'),
                  conversation: summary({ messageCount: 2 }),
                  model: 'gemini-test',
                })}\n\n`,
              ),
            );
            controller.enqueue(
              encoder.encode(`event: delta\ndata: ${JSON.stringify({ text: 'Partial' })}\n\n`),
            );
            init?.signal?.addEventListener('abort', () => {
              controller.error(new DOMException('Aborted', 'AbortError'));
            });
          },
        });
        return Promise.resolve(
          new Response(stream, {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          }),
        );
      })
      .mockResolvedValueOnce(
        json({
          messages: [userMessage('Stop me'), assistant('Partial', 'cancelled')],
          latestSequence: 2,
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(<ConversationView conversation={detail()} provider={provider} />);

    await userEvent.type(screen.getByLabelText('Message A E'), 'Stop me');
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Stop generating' })).toBeInTheDocument(),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Stop generating' }));

    await waitFor(() => expect(screen.getByText(/Reply stopped/i)).toBeInTheDocument());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/conversations/conversation-1/messages');
  });

  it('renders raw HTML as text instead of executing it', () => {
    const { container } = render(
      <ConversationView
        conversation={detail({
          messages: [
            userMessage(),
            assistant('**Safe** <script>alert("xss")</script>', 'complete'),
          ],
        })}
        provider={provider}
      />,
    );

    expect(container.querySelector('script')).toBeNull();
    expect(
      within(screen.getByRole('list', { name: 'Messages' })).getByText('Safe'),
    ).toBeInTheDocument();
    expect(screen.queryByText('alert("xss")')).not.toBeInTheDocument();
  });

  it('offers retry after a streamed failure', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      sse([
        {
          type: 'start',
          data: {
            requestId: 'request-1',
            userMessage: { ...userMessage('Retry me'), id: 'user-2' },
            assistantMessage: assistant('', 'pending'),
            conversation: summary({ messageCount: 2 }),
            model: 'gemini-test',
          },
        },
        {
          type: 'error',
          data: {
            requestId: 'request-1',
            code: 'rate_limited',
            message: 'Gemini rate limit reached. Try again shortly.',
            retryable: true,
            assistantMessage: assistant('Partial', 'failed'),
            conversation: summary({ messageCount: 2 }),
          },
        },
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<ConversationView conversation={detail()} provider={provider} />);
    await userEvent.type(screen.getByLabelText('Message A E'), 'Retry me');
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }));

    await waitFor(() =>
      expect(screen.getByText('Gemini rate limit reached. Try again shortly.')).toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
