import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConversationView } from '@/components/chat/ConversationView';
import type { ConversationDetail, ConversationSummary } from '@/lib/modules/conversation';
import type { ProviderStatus } from '@/lib/modules/intelligence';

const pushMock = vi.fn();
const refreshMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock }),
}));

const provider: ProviderStatus = {
  id: 'gemini',
  displayName: 'Gemini',
  state: 'configured_unverified',
  verified: false,
  detail: 'A key is present but the connection has not been verified.',
  model: 'gemini-2.5-flash',
  checkedAt: '2026-03-01T09:00:00.000Z',
};

function summary(overrides: Partial<ConversationSummary> = {}): ConversationSummary {
  return {
    id: 'conversation-1',
    title: 'Weekly planning',
    createdAt: '2026-03-01T09:00:00.000Z',
    updatedAt: '2026-03-01T09:05:00.000Z',
    lastMessageAt: '2026-03-01T09:05:00.000Z',
    saved: false,
    messageCount: 2,
    preview: 'Second message',
    ...overrides,
  };
}

function detail(overrides: Partial<ConversationDetail> = {}): ConversationDetail {
  const base = summary();
  return {
    ...base,
    messages: [
      {
        id: 'message-1',
        conversationId: base.id,
        role: 'user',
        content: 'First message',
        status: 'complete',
        provider: null,
        model: null,
        requestId: null,
        sequence: 1,
        createdAt: '2026-03-01T09:00:00.000Z',
      },
      {
        id: 'message-2',
        conversationId: base.id,
        role: 'user',
        content: 'Second message',
        status: 'complete',
        provider: null,
        model: null,
        requestId: null,
        sequence: 2,
        createdAt: '2026-03-01T09:05:00.000Z',
      },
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

beforeEach(() => {
  pushMock.mockReset();
  refreshMock.mockReset();
});

describe('conversation view', () => {
  it('renders stored messages and the provider notice', () => {
    render(<ConversationView conversation={detail()} provider={provider} />);

    expect(screen.getByRole('heading', { name: 'Weekly planning' })).toBeInTheDocument();
    expect(screen.getByText('First message')).toBeInTheDocument();
    expect(screen.getByText('Second message')).toBeInTheDocument();
    expect(screen.getByText(/messages are saved; assistant replies arrive/i)).toBeInTheDocument();
  });

  it('appends a message through the API', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            message: {
              id: 'message-3',
              conversationId: 'conversation-1',
              role: 'user',
              content: 'Third message',
              status: 'complete',
              provider: null,
              model: null,
              requestId: 'request-1',
              sequence: 3,
              createdAt: '2026-03-01T09:10:00.000Z',
            },
            conversation: summary({ messageCount: 3, preview: 'Third message' }),
          },
          201,
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(<ConversationView conversation={detail()} provider={provider} />);

    await userEvent.type(screen.getByLabelText('Message A E'), 'Third message');
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }));

    await waitFor(() => expect(screen.getByText('Third message')).toBeInTheDocument());
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/conversations/conversation-1/messages');
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as unknown as string)).toEqual({
      content: 'Third message',
    });
    expect(screen.getByText('3 messages')).toBeInTheDocument();
  });

  it('renames a conversation', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ conversation: summary({ title: 'Renamed' }) }));
    vi.stubGlobal('fetch', fetchMock);

    render(<ConversationView conversation={detail()} provider={provider} />);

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

    render(<ConversationView conversation={detail()} provider={provider} />);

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

    render(<ConversationView conversation={detail()} provider={provider} />);

    await userEvent.click(screen.getByRole('button', { name: 'Delete conversation' }));
    expect(screen.getByRole('alertdialog', { name: 'Delete conversation' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/history'));
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('DELETE');
  });
});
