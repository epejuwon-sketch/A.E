'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type { AuthProviderDescriptor } from '@/lib/identity/auth-providers';

import { SignInPanel } from './SignInPanel';

export interface SessionControlsProps {
  authenticated: boolean;
  sessionRole: 'member' | 'admin' | null;
  expiresAt: string | null;
  providers: AuthProviderDescriptor[];
  devSessionEnabled: boolean;
  devAdminEnabled: boolean;
}

export function SessionControls({
  authenticated,
  sessionRole,
  expiresAt,
  providers,
  devSessionEnabled,
  devAdminEnabled,
}: SessionControlsProps) {
  const router = useRouter();
  const [pending, setPending] = useState<'logout' | 'revoke-all' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function signOut(all: boolean) {
    if (pending) return;
    setPending(all ? 'revoke-all' : 'logout');
    setError(null);
    try {
      await api.post(all ? '/api/auth/revoke-all' : '/api/auth/logout');
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Sign-out failed.');
    } finally {
      setPending(null);
    }
  }

  if (!authenticated) {
    return (
      <div className="ae-stack">
        <p className="ae-muted">
          No session is active. Sign-in methods are listed below; none of them is claimed until it
          is configured.
        </p>
        <SignInPanel
          providers={providers}
          devSessionEnabled={devSessionEnabled}
          devAdminEnabled={devAdminEnabled}
          title="Session"
          description="A session is required to read or write conversations."
          headingLevel="h2"
        />
      </div>
    );
  }

  return (
    <div className="ae-stack">
      <div className="ae-inline">
        <span className="ae-pill ae-pill--positive">
          <span className="ae-pill__dot" aria-hidden="true" />
          Signed in · {sessionRole}
        </span>
        <span className="ae-fineprint">
          Expires {expiresAt ? new Date(expiresAt).toLocaleString() : '—'}
        </span>
      </div>

      {error ? (
        <p className="ae-form-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="ae-inline">
        <button
          type="button"
          className="ae-button ae-button--sm"
          onClick={() => signOut(false)}
          disabled={pending !== null}
        >
          {pending === 'logout' ? 'Signing out…' : 'Sign out of this device'}
        </button>
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          onClick={() => signOut(true)}
          disabled={pending !== null}
        >
          {pending === 'revoke-all' ? 'Revoking…' : 'Revoke all sessions'}
        </button>
      </div>

      <p className="ae-fineprint">
        Signing out revokes the session record on the server; the signed cookie alone is not enough
        to use it again.
      </p>
    </div>
  );
}
