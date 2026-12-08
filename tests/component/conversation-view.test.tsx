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

function providerStatus(overrides: Partial<ProviderStatus> = {}): ProviderStatus {
  return {
    id: 'gemini',
    displayName: 'Gemini',
    state: 'connected',
    verified: true,
    usable: true,
    detail: 'Gemini gemini-test is verified and usable.',
    model: 'gemini-test',
    checkedAt: '2026-12-08T12:00:00.000Z',
    lastVerifiedAt: '2026-12-08T12:00:00.000Z',
    lastFailure: null,
    ...overrides,
  };
}

const connected = providerStatus();

function summary(overrides: Partial<ConversationSummary> = {}): ConversationSummary {
  return {
    id: 'conversation-1',
    title: 'Weekly planning',
    createdAt: '2026-12-08T12:00:00.000Z',
    updatedAt: '2026-12-08T12:05:00.000Z',
    lastMessageAt: '2026-12-08T12:05:00.000Z',
    saved: false,
    messageCount: 2,
    preview: 'Second message',
    ...overrides,
  };
}

function message(overrides: Partial<ConversationMessage> = {}): ConversationMessage {
  return {
    id: 'message-1',
    conversationId: 'conversation-1',
    role: 'user',
    content: 'First message',
    status: 'complete',
    provider: null,
    model: null,
    requestId: null,
    sequence: 1,
    createdAt: '2026-12-08T12:00:00.000Z',
    ...overrides,
  };
}

function detail(overrides: Partial<ConversationDetail> = {}): ConversationDetail {
  const base = summary();
  return {
    ...base,
    messages: [
      message(),
      message({
        id: 'message-2',
        role: 'user',
        content: 'Second message',
        sequence: 2,
        createdAt: '2026-12-08T12:05:00.000Z',
      }),
    ],
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function sseResponse(events: Array<{ type: string; data: unknown }>): Response {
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

beforeEach(() => {
  pushMock.mockReset();
  refreshMock.mockReset();
  window.sessionStorage.clear();
  if (!crypto.randomUUID) {
    Object.defineProperty(crypto, 'randomUUID', { value: () => 'request-1' });
  }
});

describe('conversation view', () => {
  it('renders stored messages and assistant Markdown', () => {
    render(
      <ConversationView
        conversation={detail({
          messages: [
            message(),
            message({
              id: 'message-2',
              role: 'assistant',
              content: '**Verified** reply with `code`',
              status: 'complete',
              provider: 'gemini',
              model: 'gemini-test',
              sequence: 2,
            }),
          ],
        })}
        provider={connected}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Weekly planning' })).toBeInTheDocument();
    expect(screen.getByText('First message')).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByText('code')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy reply' })).toBeInTheDocument();
    expect(screen.queryByText(/Gemini is .*\. Assistant replies require/i)).not.toBeInTheDocument();
  });

  it('streams an assistant reply and persists the rendered result', async () => {
    const userMessage = message({
      id: 'message-3',
      content: 'Third message',
      sequence: 3,
      requestId: 'request-1',
    });
    const pendingAssistant = message({
      id: 'assistant-3',
      role: 'assistant',
      content: '',
      status: 'pending',
      provider: 'gemini',
      model: 'gemini-test',
      requestId: 'request-1',
      sequence: 4,
    });
    const completeAssistant = {
      ...pendingAssistant,
      content: '**Hello** from Gemini',
      status: 'complete' as const,
      finishReason: 'completed',
    };
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(
        sseResponse([
          {
            type: 'start',
            data: {
              requestId: 'request-1',
              userMessage,
              assistantMessage: pendingAssistant,
              conversation: summary({ messageCount: 4, preview: 'Third message' }),
              model: 'gemini-test',
            },
          },
          { type: 'delta', data: { text: '**Hello**' } },
          { type: 'delta', data: { text: ' from Gemini' } },
          {
            type: 'done',
            data: {
              requestId: 'request-1',
              assistantMessage: completeAssistant,
              conversation: summary({ messageCount: 4, preview: '**Hello** from Gemini' }),
              usage: { inputTokens: 5, outputTokens: 3, totalTokens: 8, thoughtTokens: null },
              finishReason: 'completed',
            },
          },
        ]),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(<ConversationView conversation={detail()} provider={connected} />);

    await userEvent.type(screen.getByLabelText('Message A E'), 'Third message');
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }));

    await waitFor(() => expect(screen.getByText('Hello')).toBeInTheDocument());
    expect(
      within(screen.getByRole('list', { name: 'Messages' })).getByText(/from Gemini/),
    ).toBeInTheDocument();
    expect(screen.getByText('4 messages')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/conversations/conversation-1/messages');
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as Record<string, string>;
    expect(body.content).toBe('Third message');
    expect(body.clientRequestId).toMatch(/[0-9a-f-]{36}/);
  });

  it('retries a failed reply without duplicating the prompt', async () => {
    const failed = message({
      id: 'assistant-failed',
      role: 'assistant',
      content: 'Partial failure',
      status: 'failed',
      provider: 'gemini',
      model: 'gemini-test',
      sequence: 2,
      finishReason: 'rate_limited',
      errorCode: 'rate_limited',
    });
    const recovered = {
      ...failed,
      id: 'assistant-recovered',
      content: 'Recovered answer',
      status: 'complete' as const,
      finishReason: 'completed',
      errorCode: null,
    };
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(
        sseResponse([
          {
            type: 'start',
            data: {
              requestId: 'request-2',
              userMessage: null,
              assistantMessage: { ...recovered, content: '', status: 'pending' },
              conversation: summary({ messageCount: 3 }),
              model: 'gemini-test',
            },
          },
          { type: 'delta', data: { text: 'Recovered answer' } },
          {
            type: 'done',
            data: {
              requestId: 'request-2',
              assistantMessage: recovered,
              conversation: summary({ messageCount: 3, preview: 'Recovered answer' }),
              usage: null,
              finishReason: 'completed',
            },
          },
        ]),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ConversationView
        conversation={detail({ messages: [message({ content: 'Original prompt' }), failed] })}
        provider={connected}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(screen.getByText('Recovered answer')).toBeInTheDocument());
    expect(screen.getAllByText('Original prompt')).toHaveLength(1);
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as Record<string, string>;
    expect(body.retryOf).toBe('assistant-failed');
    expect(body.content).toBeUndefined();
  });

  it('disables the composer and links to settings when Gemini is unverified', () => {
    render(
      <ConversationView
        conversation={detail()}
        provider={providerStatus({
          state: 'configured_unverified',
          verified: false,
          usable: false,
        })}
      />,
    );

    expect(screen.getByLabelText('Message A E')).toBeDisabled();
    expect(
      screen.getByText(/Assistant replies require a verified connection/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Settings' })).toHaveAttribute(
      'href',
      '/settings#settings-intelligence',
    );
  });

  it('renames a conversation', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ conversation: summary({ title: 'Renamed' }) }));
    vi.stubGlobal('fetch', fetchMock);

    render(<ConversationView conversation={detail()} provider={connected} />);

    await userEvent.click(screen.getByRole('button', { name: 'Rename conversation' }));
    const input = screen.getByLabelText('Conversation title');
    await userEvent.clear(input);
    await userEvent.type(input, 'Renamed');
    await userEvent.click(screen.getByRole('button', { name: 'Save title' }));

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Renamed' })).toBeInTheDocument(),
    );
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as unknown as string)).toEqual({
      title: 'Renamed',
    });
  });

  it('saves a conversation and reflects the pressed state', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ conversation: summary({ saved: true }) }));
    vi.stubGlobal('fetch', fetchMock);

    render(<ConversationView conversation={detail()} provider={connected} />);

    const saveButton = screen.getByRole('button', { name: 'Save conversation' });
    expect(saveButton).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(saveButton);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Unsave conversation' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
  });

  it('deletes only after confirmation', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ deleted: true }));
    vi.stubGlobal('fetch', fetchMock);

    render(<ConversationView conversation={detail()} provider={connected} />);

    await userEvent.click(screen.getByRole('button', { name: 'Delete conversation' }));
    expect(screen.getByRole('alertdialog', { name: 'Delete conversation' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/history'));
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('DELETE');
  });
});
