import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HistoryList } from '@/components/history/HistoryList';
import type {
  ConversationPage,
  ConversationSummary,
  RepositoryStatus,
} from '@/lib/modules/conversation';

const refreshMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: refreshMock }),
}));

const status: RepositoryStatus = {
  state: 'ready',
  detail: 'Conversations are stored durably in the local SQLite database.',
  driver: 'sqlite',
};

function conversation(overrides: Partial<ConversationSummary> = {}): ConversationSummary {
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

function page(overrides: Partial<ConversationPage> = {}): ConversationPage {
  return { items: [conversation()], nextCursor: null, ...overrides };
}

function jsonResponse(body: unknown, statusCode = 200): Response {
  return new Response(JSON.stringify(body), {
    status: statusCode,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  refreshMock.mockReset();
});

describe('history list', () => {
  it('links each conversation to its route', () => {
    render(<HistoryList initialPage={page()} status={status} />);

    expect(screen.getByRole('link', { name: 'Weekly planning' })).toHaveAttribute(
      'href',
      '/chat/conversation-1',
    );
    expect(screen.getByText('2 messages')).toBeInTheDocument();
  });

  it('shows an honest empty state', () => {
    render(<HistoryList initialPage={page({ items: [] })} status={status} />);

    expect(screen.getByRole('heading', { name: 'No conversations yet' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Start a conversation' })).toHaveAttribute(
      'href',
      '/chat',
    );
  });

  it('saves a conversation and shows the saved pill', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ conversation: conversation({ saved: true }) }));
    vi.stubGlobal('fetch', fetchMock);

    render(<HistoryList initialPage={page()} status={status} />);

    await userEvent.click(screen.getByRole('button', { name: 'Save conversation' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Unsave conversation' })).toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Unsave conversation' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('renames a conversation inline', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ conversation: conversation({ title: 'Renamed' }) }));
    vi.stubGlobal('fetch', fetchMock);

    render(<HistoryList initialPage={page()} status={status} />);

    await userEvent.click(screen.getByRole('button', { name: 'Rename conversation' }));
    const input = screen.getByLabelText('Conversation title');
    await userEvent.clear(input);
    await userEvent.type(input, 'Renamed');
    await userEvent.click(screen.getByRole('button', { name: 'Save title' }));

    await waitFor(() => expect(screen.getByRole('link', { name: 'Renamed' })).toBeInTheDocument());
  });

  it('deletes a conversation after confirmation', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ deleted: true }));
    vi.stubGlobal('fetch', fetchMock);

    render(<HistoryList initialPage={page()} status={status} />);

    await userEvent.click(screen.getByRole('button', { name: 'Delete conversation' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Weekly planning' })).not.toBeInTheDocument(),
    );
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('DELETE');
    expect(refreshMock).toHaveBeenCalled();
  });

  it('loads older conversations with the cursor', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(
        jsonResponse({
          items: [conversation({ id: 'conversation-2', title: 'Older' })],
          nextCursor: null,
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(<HistoryList initialPage={page({ nextCursor: 'cursor-1' })} status={status} />);

    await userEvent.click(screen.getByRole('button', { name: 'Load older conversations' }));

    await waitFor(() => expect(screen.getByRole('link', { name: 'Older' })).toBeInTheDocument());
    expect(fetchMock.mock.calls[0]?.[0]).toContain('cursor=cursor-1');
  });

  it('restores an item when deletion fails', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: 'internal_error', message: 'Delete failed.' } }, 500),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(<HistoryList initialPage={page()} status={status} />);

    await userEvent.click(screen.getByRole('button', { name: 'Delete conversation' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(screen.getByText('Delete failed.')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Weekly planning' })).toBeInTheDocument();
  });
});
