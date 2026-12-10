'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { providerLabel, providerTone } from '@/components/ui/provider';
import type { ProviderStatus } from '@/lib/modules/intelligence';

interface VerifyResponse {
  status: ProviderStatus;
  latencyMs: number;
  error?: { code: string; message: string; retryable: boolean };
}

export function ProviderVerification({ initialStatus }: { initialStatus: ProviderStatus }) {
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [phase, setPhase] = useState<'idle' | 'verifying'>('idle');
  const [notice, setNotice] = useState<string | null>(null);

  async function verify(): Promise<void> {
    setPhase('verifying');
    setNotice(null);
    try {
      const response = await fetch('/api/intelligence/verify', {
        method: 'POST',
        headers: { accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const payload = (await response.json()) as VerifyResponse & {
        error?: { message?: string };
      };
      if (!response.ok) {
        setNotice(payload.error?.message ?? 'Verification could not be started.');
        return;
      }
      setStatus(payload.status);
      setNotice(
        payload.error?.message ??
          (payload.status.verified
            ? `Verified in ${Math.max(1, Math.round(payload.latencyMs))} ms.`
            : payload.status.detail),
      );
      router.refresh();
    } catch {
      setNotice('A E could not reach the verification endpoint.');
    } finally {
      setPhase('idle');
    }
  }

  const configured = status.state !== 'unconfigured';

  return (
    <div className="ae-verification">
      <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
        <h3 className="ae-card__title">{status.displayName}</h3>
        <StatusPill tone={providerTone(status.state)}>{providerLabel(status.state)}</StatusPill>
      </div>
      <p className="ae-card__body">{status.detail}</p>
      <div className="ae-rows ae-verification__rows">
        <div className="ae-row">
          <span className="ae-row__label">Model</span>
          <span className="ae-row__value ae-row__value--mono">{status.model}</span>
        </div>
        <div className="ae-row">
          <span className="ae-row__label">Last verified</span>
          <span className="ae-row__value">
            {status.lastVerifiedAt
              ? new Intl.DateTimeFormat(undefined, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(status.lastVerifiedAt))
              : 'Never'}
          </span>
        </div>
        <div className="ae-row">
          <span className="ae-row__label">Last failure</span>
          <span className="ae-row__value">
            {status.lastFailure ? status.lastFailure.message : 'None recorded'}
          </span>
        </div>
      </div>
      {status.modalities && status.modalities.length > 0 ? (
        <div className="ae-verification__modalities">
          <h4 className="ae-card__title">Modalities</h4>
          <div className="ae-rows">
            {status.modalities.map((modality) => (
              <div className="ae-row" key={`${modality.modality}-${modality.direction}`}>
                <span className="ae-row__label">
                  {modality.modality} · {modality.direction}
                </span>
                <span className="ae-row__value">
                  {modality.state}
                  {modality.available ? ' · runnable' : ' · not runnable'}
                  {modality.formats.length > 0 ? ` · ${modality.formats.join(', ')}` : ''}
                  {modality.limitations.length > 0 ? ` — ${modality.limitations.join(' ')}` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {notice ? (
        <p className="ae-fineprint" role="status">
          {notice}
        </p>
      ) : null}
      <div className="ae-card__footer">
        <button
          type="button"
          className="ae-button ae-button--sm"
          onClick={() => void verify()}
          disabled={phase === 'verifying' || !configured}
        >
          {phase === 'verifying' ? 'Verifying…' : 'Verify connection'}
        </button>
        <span className="ae-fineprint">
          {configured
            ? 'A live request is sent now; status is never assumed.'
            : 'GEMINI_API_KEY is missing from the server environment.'}
        </span>
      </div>
    </div>
  );
}
