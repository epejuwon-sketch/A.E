'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type { ResearchDetail } from '@/lib/modules/research';

export function ResearchPanel({
  conversationId,
  defaultObjective,
}: {
  conversationId: string;
  defaultObjective: string;
}) {
  const router = useRouter();
  const [objective, setObjective] = useState(defaultObjective);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function startResearch() {
    if (busy || objective.trim().length < 3) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.post<{ research: ResearchDetail }>('/api/research', {
        objective: objective.trim(),
        mode: 'hybrid',
        idempotencyKey: crypto.randomUUID(),
      });
      await api.post(`/api/research/${created.research.id}/start`);
      router.push(`/research/${created.research.id}`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The research could not be started.');
      setBusy(false);
    }
  }

  return (
    <section className="ae-card ae-research-panel" aria-labelledby="conversation-research">
      <div className="ae-research-panel__head">
        <div>
          <h3 className="ae-research-panel__title" id="conversation-research">
            Investigate this conversation
          </h3>
          <p className="ae-fineprint">
            Creates a cited research plan from the last message. Internal knowledge is searched
            independently; external search requires a verified provider.
          </p>
        </div>
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
        >
          {open ? 'Close' : 'Research'}
        </button>
      </div>
      {open ? (
        <div className="ae-research-panel__body">
          <label className="ae-field">
            <span className="ae-field__label">Research objective</span>
            <textarea
              className="ae-input ae-textarea"
              value={objective}
              onChange={(event) => setObjective(event.target.value)}
              rows={3}
              maxLength={2_000}
            />
          </label>
          {error ? (
            <p className="ae-form-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="ae-inline ae-research-panel__actions">
            <button
              type="button"
              className="ae-button ae-button--sm"
              onClick={() => void startResearch()}
              disabled={busy || objective.trim().length < 3}
            >
              {busy ? 'Starting…' : 'Start research'}
            </button>
            <span className="ae-fineprint">Conversation: {conversationId.slice(0, 8)}…</span>
          </div>
        </div>
      ) : null}
    </section>
  );
}
