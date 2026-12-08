'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import type { AuthProviderDescriptor } from '@/lib/identity/auth-providers';
import { ApiError, api } from '@/lib/client/api';

export interface SignInPanelProps {
  providers: AuthProviderDescriptor[];
  devSessionEnabled: boolean;
  devAdminEnabled: boolean;
  title?: string;
  description?: string;
  headingLevel?: 'h1' | 'h2';
}

export function SignInPanel({
  providers,
  devSessionEnabled,
  devAdminEnabled,
  title = 'Sign in to A E',
  description = 'Conversations are private. A session is required to open or create them.',
  headingLevel = 'h1',
}: SignInPanelProps) {
  const router = useRouter();
  const [passphrase, setPassphrase] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const Heading = headingLevel;

  const passphraseProviders = providers.filter(
    (provider) => provider.kind === 'passphrase' && provider.state === 'available',
  );
  const oidc = providers.find((provider) => provider.id === 'oidc');

  async function signInWithPassphrase(event: React.FormEvent) {
    event.preventDefault();
    if (pending || passphrase.trim().length === 0) return;

    setPending(true);
    setError(null);
    try {
      await api.post('/api/auth/login', { passphrase });
      setPassphrase('');
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Sign-in failed.');
    } finally {
      setPending(false);
    }
  }

  async function startDevelopmentSession(role: 'member' | 'admin') {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await api.post('/api/session', { role });
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Session creation failed.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="ae-page">
      <div className="ae-page__inner">
        <div className="ae-auth">
          <span className="ae-eyebrow">Private area</span>
          <Heading className="ae-title">{title}</Heading>
          <p className="ae-lede">{description}</p>

          {passphraseProviders.length > 0 ? (
            <form className="ae-card ae-auth__form" onSubmit={signInWithPassphrase}>
              <label className="ae-field">
                <span className="ae-field__label">Passphrase</span>
                <input
                  className="ae-input"
                  type="password"
                  name="passphrase"
                  autoComplete="current-password"
                  value={passphrase}
                  onChange={(event) => setPassphrase(event.target.value)}
                  disabled={pending}
                  required
                />
              </label>
              <p className="ae-fineprint">
                {passphraseProviders.some((provider) => provider.role === 'admin')
                  ? 'The owner passphrase grants member access. The administrative passphrase grants CARAVAN access.'
                  : 'The owner passphrase grants access to your conversations.'}
              </p>
              {error ? (
                <p className="ae-form-error" role="alert">
                  {error}
                </p>
              ) : null}
              <div className="ae-card__footer">
                <button
                  type="submit"
                  className="ae-button ae-button--primary"
                  disabled={pending || passphrase.trim().length === 0}
                >
                  {pending ? 'Signing in…' : 'Sign in'}
                </button>
              </div>
            </form>
          ) : (
            <div className="ae-card ae-auth__form">
              <p className="ae-card__title">No production sign-in is configured</p>
              <p className="ae-card__body">
                Set <code className="ae-code">A_E_OWNER_PASSPHRASE_HASH</code> (member access) or{' '}
                <code className="ae-code">A_E_ADMIN_PASSPHRASE_HASH</code> (CARAVAN access) on the
                server. Generate a hash with <code className="ae-code">npm run auth:hash</code>. No
                passphrase is stored in this repository.
              </p>
              {error ? (
                <p className="ae-form-error" role="alert">
                  {error}
                </p>
              ) : null}
            </div>
          )}

          {devSessionEnabled ? (
            <div className="ae-card ae-auth__form">
              <p className="ae-card__title">Development session</p>
              <p className="ae-card__body">
                Available only outside production. It is not an authentication provider and must
                never be enabled on a deployed instance.
              </p>
              <div className="ae-card__footer">
                <button
                  type="button"
                  className="ae-button"
                  onClick={() => startDevelopmentSession('member')}
                  disabled={pending}
                >
                  Start development session
                </button>
                {devAdminEnabled ? (
                  <button
                    type="button"
                    className="ae-button ae-button--quiet"
                    onClick={() => startDevelopmentSession('admin')}
                    disabled={pending}
                  >
                    Start administrative session
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {oidc ? (
            <p className="ae-fineprint">
              OpenID Connect: {oidc.state.replace('_', ' ')}. {oidc.detail}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
