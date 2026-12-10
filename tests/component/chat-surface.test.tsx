import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatSurface } from '@/components/chat/ChatSurface';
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
    state: 'unconfigured',
    verified: false,
    usable: false,
    detail: 'GEMINI_API_KEY is not set.',
    model: 'gemini-3.8-flash',
    checkedAt: '2026-12-08T12:00:00.000Z',
    lastVerifiedAt: null,
    lastFailure: null,
    ...overrides,
  };
}

const unconfigured = providerStatus();
const connected = providerStatus({
  state: 'connected',
  verified: true,
  usable: true,
  detail: 'Gemini gemini-3.8-flash is verified and usable.',
  lastVerifiedAt: '2026-12-08T12:00:00.000Z',
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  pushMock.mockReset();
  refreshMock.mockReset();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('chat surface', () => {
  it('keeps the composer disabled until Gemini is verified', () => {
    render(<ChatSurface provider={unconfigured} storageReady />);

    expect(screen.getByLabelText('Message A E')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Open intelligence settings' })).toHaveAttribute(
      'href',
      '/settings#settings-intelligence',
    );
    expect(screen.queryByRole('group', { name: 'Starting points' })).not.toBeInTheDocument();
    expect(screen.getByText(/Connect and verify Gemini/i)).toBeInTheDocument();
  });

  it('shows starting points when Gemini is usable', () => {
    render(<ChatSurface provider={connected} storageReady />);

    expect(screen.getByLabelText('Message A E')).toBeEnabled();
    expect(
      screen.getByRole('button', { name: 'Plan my week around three priorities.' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/A E replies with Gemini/i)).toBeInTheDocument();
  });

  it('shows whether durable storage is available', () => {
    const { rerender } = render(<ChatSurface provider={connected} storageReady />);
    expect(screen.getByText('Durable history')).toBeInTheDocument();

    rerender(<ChatSurface provider={connected} storageReady={false} />);
    expect(screen.getByText('Storage unavailable')).toBeInTheDocument();
    expect(screen.getByLabelText('Message A E')).toBeDisabled();
  });

  it('creates a conversation and hands the first message to the conversation page', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ conversation: { id: 'conversation-1' } }, 201));
    vi.stubGlobal('fetch', fetchMock);

    render(<ChatSurface provider={connected} storageReady />);

    const input = screen.getByLabelText('Message A E');
    await userEvent.type(input, 'Plan my week');
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }));

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/chat/conversation-1'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/conversations');
    expect(JSON.parse(window.sessionStorage.getItem('ae.chat.pending') ?? '{}')).toEqual({
      conversationId: 'conversation-1',
      content: 'Plan my week',
    });
    expect(input).toHaveValue('');
  });

  it('reports a conversation creation failure without navigating', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { error: { code: 'validation_error', message: 'Conversation rejected.' } },
            422,
          ),
        ),
    );

    render(<ChatSurface provider={connected} storageReady />);
    await userEvent.type(screen.getByLabelText('Message A E'), 'Hello');
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }));

    await waitFor(() => expect(screen.getByText('Conversation rejected.')).toBeInTheDocument());
    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Message A E')).toHaveValue('Hello');
  });
});
