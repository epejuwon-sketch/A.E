'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

type Action = 'member' | 'admin' | 'signout';

export function SessionControls({
  authenticated,
  devSessionEnabled,
  adminAllowed,
}: {
  authenticated: boolean;
  devSessionEnabled: boolean;
  adminAllowed: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<Action | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const run = async (action: Action) => {
    setBusy(action);
    setMessage(null);
    try {
      const response =
        action === 'signout'
          ? await fetch('/api/session', { method: 'DELETE' })
          : await fetch('/api/session', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ role: action }),
            });

      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setMessage(payload.error?.message ?? 'The request was refused.');
        return;
      }
      router.refresh();
    } catch {
      setMessage('A E could not reach the session service.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="ae-stack">
      <div className="ae-inline">
        {devSessionEnabled ? (
          <>
            <button
              type="button"
              className="ae-button ae-button--sm"
              onClick={() => void run('member')}
              disabled={busy !== null}
            >
              {busy === 'member' ? 'Starting…' : 'Start member session'}
            </button>
            {adminAllowed ? (
              <button
                type="button"
                className="ae-button ae-button--sm"
                onClick={() => void run('admin')}
                disabled={busy !== null}
              >
                {busy === 'admin' ? 'Starting…' : 'Start admin session'}
              </button>
            ) : null}
          </>
        ) : null}
        {authenticated ? (
          <button
            type="button"
            className="ae-button ae-button--sm ae-button--quiet"
            onClick={() => void run('signout')}
            disabled={busy !== null}
          >
            {busy === 'signout' ? 'Signing out…' : 'Sign out'}
          </button>
        ) : null}
      </div>

      {!devSessionEnabled ? (
        <p className="ae-fineprint">
          Session creation is disabled. Set <code>A_E_ALLOW_DEV_SESSION=true</code> in a local
          environment to mint a development session; it is never available in production.
        </p>
      ) : null}

      {message ? (
        <p className="ae-fineprint" role="status" aria-live="polite">
          {message}
        </p>
      ) : null}
    </div>
  );
}
