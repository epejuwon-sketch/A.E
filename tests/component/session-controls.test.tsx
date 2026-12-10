import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SessionControls } from '@/components/auth/SessionControls';
import type { AuthProviderDescriptor } from '@/lib/identity/auth-providers';

const refreshMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

const providers: AuthProviderDescriptor[] = [
  {
    id: 'owner_passphrase',
    displayName: 'Owner passphrase',
    kind: 'passphrase',
    role: 'member',
    state: 'available',
    detail: 'Configured.',
    productionReady: true,
  },
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  refreshMock.mockReset();
});

describe('session controls', () => {
  it('shows the active role and expiry', () => {
    render(
      <SessionControls
        authenticated
        sessionRole="admin"
        expiresAt="2026-03-08T09:00:00.000Z"
        providers={providers}
        devSessionEnabled={false}
        devAdminEnabled={false}
      />,
    );

    expect(screen.getByText(/Signed in · admin/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out of this device' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Revoke all sessions' })).toBeInTheDocument();
  });

  it('revokes this session through the logout endpoint', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ authenticated: false }));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <SessionControls
        authenticated
        sessionRole="member"
        expiresAt={null}
        providers={providers}
        devSessionEnabled={false}
        devAdminEnabled={false}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Sign out of this device' }));

    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/auth/logout');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('POST');
  });

  it('revokes every session for the subject', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ revoked: 3 }));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <SessionControls
        authenticated
        sessionRole="member"
        expiresAt={null}
        providers={providers}
        devSessionEnabled={false}
        devAdminEnabled={false}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Revoke all sessions' }));

    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/auth/revoke-all');
  });

  it('renders the sign-in panel when no session exists', () => {
    render(
      <SessionControls
        authenticated={false}
        sessionRole={null}
        expiresAt={null}
        providers={providers}
        devSessionEnabled={false}
        devAdminEnabled={false}
      />,
    );

    expect(screen.getByText(/No session is active/)).toBeInTheDocument();
    expect(screen.getByLabelText('Passphrase')).toBeInTheDocument();
  });
});
