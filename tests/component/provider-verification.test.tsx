import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProviderVerification } from '@/components/settings/ProviderVerification';
import type { ProviderStatus } from '@/lib/modules/intelligence';

const refreshMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

function status(overrides: Partial<ProviderStatus> = {}): ProviderStatus {
  return {
    id: 'gemini',
    displayName: 'Gemini',
    state: 'configured_unverified',
    verified: false,
    usable: false,
    detail: 'A key is present but the connection has not been verified.',
    model: 'gemini-3.8-flash',
    checkedAt: '2026-12-08T12:00:00.000Z',
    lastVerifiedAt: null,
    lastFailure: null,
    ...overrides,
  };
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  refreshMock.mockReset();
});

describe('provider verification', () => {
  it('does not offer a verification request without a key', () => {
    render(
      <ProviderVerification
        initialStatus={status({
          state: 'unconfigured',
          detail: 'GEMINI_API_KEY is not set.',
        })}
      />,
    );

    expect(screen.getByRole('button', { name: 'Verify connection' })).toBeDisabled();
    expect(screen.getByText(/GEMINI_API_KEY is missing/i)).toBeInTheDocument();
  });

  it('records a successful live verification', async () => {
    const verified = status({
      state: 'connected',
      verified: true,
      usable: true,
      detail: 'Gemini gemini-3.8-flash is verified and usable.',
      lastVerifiedAt: '2026-12-08T12:00:05.000Z',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(json({ status: verified, latencyMs: 42, requestId: 'r1' })),
    );

    render(<ProviderVerification initialStatus={status()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Verify connection' }));

    await waitFor(() => expect(screen.getByText('Verified')).toBeInTheDocument());
    expect(screen.getByText(/Verified in 42 ms/i)).toBeInTheDocument();
    expect(screen.getByText(/Last verified/i)).toBeInTheDocument();
    expect(refreshMock).toHaveBeenCalled();
  });

  it('shows an honest failure without claiming a connection', async () => {
    const failed = status({
      state: 'authentication_failed',
      detail: 'Gemini rejected the API key.',
      lastFailure: {
        code: 'authentication_failed',
        message: 'Gemini rejected the API key. Check the server credential.',
        retryable: false,
        at: '2026-12-08T12:00:05.000Z',
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        json({
          status: failed,
          latencyMs: 12,
          error: {
            code: 'authentication_failed',
            message: failed.lastFailure!.message,
            retryable: false,
          },
          requestId: 'r1',
        }),
      ),
    );

    render(<ProviderVerification initialStatus={status()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Verify connection' }));

    await waitFor(() => expect(screen.getByText('Authentication failed')).toBeInTheDocument());
    expect(
      screen.getAllByText('Gemini rejected the API key. Check the server credential.').length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText('Verified')).not.toBeInTheDocument();
  });
});
