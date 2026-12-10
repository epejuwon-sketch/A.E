import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SignInPanel } from '@/components/auth/SignInPanel';
import type { AuthProviderDescriptor } from '@/lib/identity/auth-providers';

const refreshMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

function provider(overrides: Partial<AuthProviderDescriptor> = {}): AuthProviderDescriptor {
  return {
    id: 'owner_passphrase',
    displayName: 'Owner passphrase',
    kind: 'passphrase',
    role: 'member',
    state: 'available',
    detail: 'The owner passphrase is configured.',
    productionReady: true,
    ...overrides,
  };
}

const development: AuthProviderDescriptor = provider({
  id: 'development',
  displayName: 'Development session',
  kind: 'development',
  state: 'disabled',
  detail: 'Development sessions are unavailable.',
  productionReady: false,
});

const unconfiguredOwner = provider({ state: 'unconfigured', detail: 'Set the hash.' });

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  refreshMock.mockReset();
});

describe('sign-in panel', () => {
  it('states which server variable enables a passphrase', () => {
    render(
      <SignInPanel
        providers={[unconfiguredOwner, development]}
        devSessionEnabled={false}
        devAdminEnabled={false}
      />,
    );

    expect(screen.getByText('No server passphrase is configured')).toBeInTheDocument();
    expect(screen.getByText('A_E_OWNER_PASSPHRASE_HASH')).toBeInTheDocument();
    expect(screen.queryByLabelText('Passphrase')).not.toBeInTheDocument();
  });

  it('signs in with a passphrase', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ authenticated: true }, 201));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <SignInPanel
        providers={[provider(), development]}
        devSessionEnabled={false}
        devAdminEnabled={false}
      />,
    );

    await userEvent.type(screen.getByLabelText('Passphrase'), 'correct horse battery staple');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with passphrase' }));

    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/auth/login');
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as unknown as string)).toEqual({
      passphrase: 'correct horse battery staple',
    });
  });

  it('signs in with an owner account', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ authenticated: true }, 201));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <SignInPanel
        providers={[provider(), development]}
        devSessionEnabled={false}
        devAdminEnabled={false}
      />,
    );

    await userEvent.type(screen.getByLabelText('Email or username'), 'owner@example.test');
    await userEvent.type(screen.getByLabelText('Password'), 'a long owner password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/auth/login');
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as unknown as string)).toEqual({
      identifier: 'owner@example.test',
      password: 'a long owner password',
    });
  });

  it('reports a rejected passphrase without pretending to sign in', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: 'unauthenticated', message: 'Authentication required.' } },
          401,
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <SignInPanel
        providers={[provider(), development]}
        devSessionEnabled={false}
        devAdminEnabled={false}
      />,
    );

    await userEvent.type(screen.getByLabelText('Passphrase'), 'wrong passphrase');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in with passphrase' }));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Authentication required.'),
    );
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it('offers a development session only when enabled', async () => {
    const fetchMock = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse({ authenticated: true }, 201));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <SignInPanel
        providers={[unconfiguredOwner, { ...development, state: 'available' }]}
        devSessionEnabled
        devAdminEnabled
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Start development session' }));

    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/session');
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as unknown as string)).toEqual({
      role: 'member',
    });
  });
});
