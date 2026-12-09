'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type { AuthProviderDescriptor } from '@/lib/identity/auth-providers';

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
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [pending, setPending] = useState<'account' | 'passphrase' | 'development' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const Heading = headingLevel;

  const passphraseProviders = providers.filter(
    (provider) => provider.kind === 'passphrase' && provider.state === 'available',
  );
  const oidc = providers.find((provider) => provider.id === 'oidc');

  async function signInWithAccount(event: React.FormEvent) {
    event.preventDefault();
    if (pending || identifier.trim().length === 0 || password.length === 0) return;

    setPending('account');
    setError(null);
    try {
      await api.post('/api/auth/login', { identifier, password });
      setIdentifier('');
      setPassword('');
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Sign-in failed.');
    } finally {
      setPending(null);
    }
  }

  async function signInWithPassphrase(event: React.FormEvent) {
    event.preventDefault();
    if (pending || passphrase.trim().length === 0) return;

    setPending('passphrase');
    setError(null);
    try {
      await api.post('/api/auth/login', { passphrase });
      setPassphrase('');
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Sign-in failed.');
    } finally {
      setPending(null);
    }
  }

  async function startDevelopmentSession(role: 'member' | 'admin') {
    if (pending) return;
    setPending('development');
    setError(null);
    try {
      await api.post('/api/session', { role });
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Session creation failed.');
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="ae-page">
      <div className="ae-page__inner">
        <div className="ae-auth">
          <span className="ae-eyebrow">Private area</span>
          <Heading className="ae-title">{title}</Heading>
          <p className="ae-lede">{description}</p>

          <form className="ae-card ae-auth__form" onSubmit={signInWithAccount}>
            <div>
              <p className="ae-card__title">Owner account</p>
              <p className="ae-card__body">Use the email or username registered to A E.</p>
            </div>
            <label className="ae-field">
              <span className="ae-field__label">Email or username</span>
              <input
                className="ae-input"
                type="text"
                name="identifier"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={identifier}
                onChange={(event) => setIdentifier(event.target.value)}
                disabled={pending !== null}
                required
              />
            </label>
            <div className="ae-field">
              <label className="ae-field__label" htmlFor="ae-signin-password">
                Password
              </label>
              <span className="ae-auth__password">
                <input
                  id="ae-signin-password"
                  className="ae-input"
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={pending !== null}
                  required
                />
                <button
                  type="button"
                  className="ae-auth__reveal"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </span>
            </div>
            <div className="ae-card__footer">
              <button
                type="submit"
                className="ae-button ae-button--primary"
                disabled={
                  pending !== null || identifier.trim().length === 0 || password.length === 0
                }
              >
                {pending === 'account' ? 'Signing in…' : 'Sign in'}
              </button>
              <a className="ae-button ae-button--sm ae-button--quiet" href="/setup">
                First-time setup
              </a>
            </div>
            <p className="ae-fineprint">
              Account recovery delivery is not configured. If you cannot sign in, use the server
              bootstrap credential to enroll again.
            </p>
          </form>

          {error ? (
            <p className="ae-form-error" role="alert">
              {error}
            </p>
          ) : null}

          {passphraseProviders.length > 0 ? (
            <form className="ae-card ae-auth__form" onSubmit={signInWithPassphrase}>
              <div>
                <p className="ae-card__title">Server passphrase</p>
                <p className="ae-card__body">
                  Legacy and recovery access configured on the server. The owner passphrase grants
                  member access; the administrative passphrase grants CARAVAN access.
                </p>
              </div>
              <label className="ae-field">
                <span className="ae-field__label">Passphrase</span>
                <input
                  className="ae-input"
                  type="password"
                  name="passphrase"
                  autoComplete="current-password"
                  value={passphrase}
                  onChange={(event) => setPassphrase(event.target.value)}
                  disabled={pending !== null}
                  required
                />
              </label>
              <div className="ae-card__footer">
                <button
                  type="submit"
                  className="ae-button"
                  disabled={pending !== null || passphrase.trim().length === 0}
                >
                  {pending === 'passphrase' ? 'Signing in…' : 'Sign in with passphrase'}
                </button>
              </div>
            </form>
          ) : (
            <div className="ae-card ae-auth__form">
              <p className="ae-card__title">No server passphrase is configured</p>
              <p className="ae-card__body">
                Set <code className="ae-code">A_E_OWNER_PASSPHRASE_HASH</code> (member access) or{' '}
                <code className="ae-code">A_E_ADMIN_PASSPHRASE_HASH</code> (CARAVAN access) on the
                server. Generate a hash with <code className="ae-code">npm run auth:hash</code>. No
                passphrase is stored in this repository.
              </p>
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
                  disabled={pending !== null}
                >
                  Start development session
                </button>
                {devAdminEnabled ? (
                  <button
                    type="button"
                    className="ae-button ae-button--quiet"
                    onClick={() => startDevelopmentSession('admin')}
                    disabled={pending !== null}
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
