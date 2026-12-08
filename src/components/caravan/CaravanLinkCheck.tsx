'use client';

import { useState } from 'react';

import { StatusPill, type StatusTone } from '@/components/ui/StatusPill';
import type { CaravanLinkState, CaravanLinkStatus } from '@/lib/modules/caravan';

function toneFor(state: CaravanLinkState): StatusTone {
  if (state === 'connected') return 'positive';
  if (state === 'configured_unverified') return 'warning';
  if (state === 'error') return 'danger';
  return 'neutral';
}

export function CaravanLinkCheck({ initial }: { initial: CaravanLinkStatus }) {
  const [status, setStatus] = useState<CaravanLinkStatus>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/caravan/status', {
        headers: { accept: 'application/json' },
      });
      const payload = (await response.json()) as
        CaravanLinkStatus | { error?: { message?: string } };

      if (!response.ok) {
        setError(
          'error' in payload && payload.error?.message
            ? payload.error.message
            : 'CARAVAN refused the request.',
        );
        return;
      }
      if ('state' in payload) setStatus(payload);
    } catch {
      setError('A E could not reach its own API.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ae-stack">
      <div className="ae-inline">
        <StatusPill tone={toneFor(status.state)}>{status.state.replaceAll('_', ' ')}</StatusPill>
        <button
          type="button"
          className="ae-button ae-button--sm"
          onClick={() => void check()}
          disabled={busy}
        >
          {busy ? 'Checking…' : 'Check link'}
        </button>
      </div>
      <p className="ae-fineprint" role="status" aria-live="polite">
        {error ?? status.detail}
      </p>
    </div>
  );
}
