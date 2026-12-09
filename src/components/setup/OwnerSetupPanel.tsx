'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { ApiError, api } from '@/lib/client/api';

interface Props {
  ownerExists: boolean;
  enrollmentRequired: boolean;
  bootstrapTokenConfigured: boolean;
  identityConfigured: boolean;
}

export function OwnerSetupPanel({
  ownerExists,
  enrollmentRequired,
  bootstrapTokenConfigured,
  identityConfigured,
}: Props) {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (password !== confirm) {
      setError('The passwords do not match.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      await api.post('/api/setup/owner', {
        token,
        password,
        ...(username.trim() ? { username } : {}),
        ...(email.trim() ? { email } : {}),
        ...(displayName.trim() ? { displayName } : {}),
      });
      router.push('/settings');
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Enrollment failed.');
    } finally {
      setPending(false);
    }
  }

  if (ownerExists && !enrollmentRequired) {
    return (
      <div className="ae-card">
        <h2 className="ae-card__title">Owner enrollment is complete</h2>
        <p className="ae-card__body">
          The owner account is active. Sign in with the registered email or username.
        </p>
        <div className="ae-card__footer">
          <a className="ae-button ae-button--primary" href="/chat">
            Go to sign in
          </a>
        </div>
      </div>
    );
  }

  if (!bootstrapTokenConfigured) {
    return (
      <div className="ae-card">
        <h2 className="ae-card__title">Enrollment is not available</h2>
        <p className="ae-card__body">
          The server has no <code className="ae-code">A_E_OWNER_BOOTSTRAP_TOKEN</code>. Set a
          one-time token of at least 32 characters, restart A E, then return to this page. No
          default password exists.
        </p>
      </div>
    );
  }

  return (
    <form className="ae-card ae-stack" onSubmit={submit}>
      <div>
        <h2 className="ae-card__title">First-owner enrollment</h2>
        <p className="ae-card__body">
          Enter the one-time bootstrap token from the server and choose your own password. The token
          is not stored in this repository, and A E never creates a default password.
        </p>
      </div>
      <label className="ae-field">
        <span className="ae-field__label">Bootstrap token</span>
        <input
          className="ae-input"
          type="password"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          autoComplete="off"
          minLength={32}
          required
        />
      </label>
      <div className="ae-owner__grid">
        <label className="ae-field">
          <span className="ae-field__label">
            Username {identityConfigured ? '(leave blank for server default)' : ''}
          </span>
          <input
            className="ae-input"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoCapitalize="none"
            minLength={2}
            maxLength={80}
          />
        </label>
        <label className="ae-field">
          <span className="ae-field__label">
            Login email {identityConfigured ? '(leave blank for server default)' : ''}
          </span>
          <input
            className="ae-input"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoCapitalize="none"
            maxLength={320}
          />
        </label>
        <label className="ae-field">
          <span className="ae-field__label">Display name</span>
          <input
            className="ae-input"
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            maxLength={120}
          />
        </label>
      </div>
      <div className="ae-owner__grid">
        <label className="ae-field">
          <span className="ae-field__label">Password</span>
          <input
            className="ae-input"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            minLength={10}
            required
          />
        </label>
        <label className="ae-field">
          <span className="ae-field__label">Confirm password</span>
          <input
            className="ae-input"
            type="password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            autoComplete="new-password"
            minLength={10}
            required
          />
        </label>
      </div>
      {error ? (
        <p className="ae-form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="ae-card__footer">
        <button type="submit" className="ae-button ae-button--primary" disabled={pending}>
          {pending ? 'Enrolling…' : 'Enroll owner account'}
        </button>
        <a className="ae-button ae-button--sm ae-button--quiet" href="/chat">
          Back to sign in
        </a>
      </div>
    </form>
  );
}
