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

const unconfigured: ProviderStatus = {
  id: 'gemini',
  displayName: 'Gemini',
  state: 'unconfigured',
  verified: false,
  detail: 'GEMINI_API_KEY is not set.',
  model: null,
  checkedAt: new Date().toISOString(),
};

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
});

describe('chat surface', () => {
  it('offers a composer and starting points', () => {
    render(<ChatSurface provider={unconfigured} storageReady />);

    expect(screen.getByLabelText('Message A E')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Plan my week around three priorities.' }),
    ).toBeInTheDocument();
  });

  it('states that no assistant reply is generated yet', () => {
    render(<ChatSurface provider={unconfigured} storageReady />);
    expect(screen.getAllByText(/no assistant reply is generated/i).length).toBeGreaterThan(0);
  });

  it('shows whether durable storage is available', () => {
    const { rerender } = render(<ChatSurface provider={unconfigured} storageReady />);
    expect(screen.getByText('Durable history')).toBeInTheDocument();

    rerender(<ChatSurface provider={unconfigured} storageReady={false} />);
    expect(screen.getByText('Storage unavailable')).toBeInTheDocument();
  });

  it('creates a conversation, appends the first message and navigates to it', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ conversation: { id: 'conversation-1' } }, 201))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            message: { id: 'message-1' },
            conversation: { id: 'conversation-1' },
            assistant: null,
          },
          201,
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(<ChatSurface provider={unconfigured} storageReady />);

    const input = screen.getByLabelText('Message A E');
    await userEvent.type(input, 'Plan my week');
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }));

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/chat/conversation-1'));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/conversations');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/conversations/conversation-1/messages');
    expect(JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as unknown as string)).toEqual({
      content: 'Plan my week',
    });
    expect(input).toHaveValue('');
  });

  it('deletes the empty conversation when the first message fails', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ conversation: { id: 'conversation-2' } }, 201))
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: 'validation_error', message: 'Message rejected.' } }, 422),
      )
      .mockResolvedValueOnce(jsonResponse({ deleted: true }));
    vi.stubGlobal('fetch', fetchMock);

    render(<ChatSurface provider={unconfigured} storageReady />);

    await userEvent.type(screen.getByLabelText('Message A E'), 'Hello');
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }));

    await waitFor(() => expect(screen.getByText('Message rejected.')).toBeInTheDocument());
    expect(pushMock).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[2]?.[0]).toBe('/api/conversations/conversation-2');
    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe('DELETE');
    expect(screen.getByLabelText('Message A E')).toHaveValue('Hello');
  });
});
