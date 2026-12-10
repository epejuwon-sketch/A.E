'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import type { ResearchMonitorDetail } from '@/lib/modules/research';

function formatDate(value: string | null): string {
  if (!value) return 'Not yet';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function ResearchMonitorDetailView({ initial }: { initial: ResearchMonitorDetail }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function action(kind: 'run' | 'pause' | 'resume' | 'archive') {
    if (busy) return;
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'archive') {
        await api.delete(`/api/research/monitors/${initial.id}`);
        router.push('/research');
        router.refresh();
        return;
      }
      await api.post(`/api/research/monitors/${initial.id}/${kind}`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The monitor action failed.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="ae-page ae-research">
      <div className="ae-page__inner">
        <header className="ae-page-header">
          <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
            <span className="ae-eyebrow">Continuous monitoring</span>
            <Link href="/research" className="ae-button ae-button--sm ae-button--quiet">
              Back to research
            </Link>
          </div>
          <h1 className="ae-title">{initial.title}</h1>
          <p className="ae-lede">{initial.objective}</p>
          <div className="ae-inline">
            <StatusPill
              tone={
                initial.status === 'active'
                  ? 'positive'
                  : initial.status === 'error'
                    ? 'danger'
                    : 'neutral'
              }
            >
              {initial.status}
            </StatusPill>
            <span className="ae-fineprint">
              {initial.cadence} · {initial.discoveryKind.replaceAll('_', ' ')}
            </span>
          </div>
        </header>

        <section className="ae-section" aria-labelledby="monitor-schedule">
          <h2 className="ae-section__title" id="monitor-schedule">
            Schedule and status
          </h2>
          <div className="ae-card">
            <div className="ae-research__meta">
              <span>Last run {formatDate(initial.lastRunAt)}</span>
              <span>Next run {formatDate(initial.nextRunAt)}</span>
              <span>{initial.consecutiveFailures} consecutive failures</span>
            </div>
            {initial.lastChangeSummary ? (
              <p className="ae-fineprint">{initial.lastChangeSummary}</p>
            ) : (
              <p className="ae-fineprint">No run has completed yet. No change is claimed.</p>
            )}
            {error ? (
              <p className="ae-form-error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="ae-inline ae-research__actions">
              <button
                type="button"
                className="ae-button"
                disabled={busy !== null || initial.status === 'archived'}
                onClick={() => void action('run')}
              >
                {busy === 'run' ? 'Checking…' : 'Check now'}
              </button>
              {initial.status === 'paused' ? (
                <button
                  type="button"
                  className="ae-button ae-button--quiet"
                  disabled={busy !== null}
                  onClick={() => void action('resume')}
                >
                  {busy === 'resume' ? 'Resuming…' : 'Resume schedule'}
                </button>
              ) : (
                <button
                  type="button"
                  className="ae-button ae-button--quiet"
                  disabled={busy !== null || initial.status === 'archived'}
                  onClick={() => void action('pause')}
                >
                  {busy === 'pause' ? 'Pausing…' : 'Pause schedule'}
                </button>
              )}
              {initial.lastResearchId ? (
                <Link
                  href={`/research/${initial.lastResearchId}`}
                  className="ae-button ae-button--quiet"
                >
                  Latest report
                </Link>
              ) : null}
              <button
                type="button"
                className="ae-button ae-button--quiet"
                disabled={busy !== null}
                onClick={() => void action('archive')}
              >
                {busy === 'archive' ? 'Archiving…' : 'Archive monitor'}
              </button>
            </div>
          </div>
        </section>

        <section className="ae-section" aria-labelledby="monitor-runs">
          <h2 className="ae-section__title" id="monitor-runs">
            Runs
          </h2>
          {initial.runs.length === 0 ? (
            <div className="ae-card">
              <p className="ae-fineprint">No runs yet.</p>
            </div>
          ) : (
            <ul className="ae-research__list">
              {initial.runs.map((run) => (
                <li key={run.id} className="ae-card ae-research__item">
                  <div className="ae-research__item-head">
                    <strong>{formatDate(run.startedAt)}</strong>
                    <StatusPill
                      tone={
                        run.status === 'completed'
                          ? 'positive'
                          : run.status === 'failed'
                            ? 'danger'
                            : 'warning'
                      }
                    >
                      {run.status}
                    </StatusPill>
                  </div>
                  <div className="ae-research__meta">
                    <span>{run.newSourceCount} new sources</span>
                    <span>{run.updatedSourceCount} changed sources</span>
                    <span>{run.newEvidenceCount} new evidence records</span>
                    <span>{run.newFindingCount} new findings</span>
                  </div>
                  <p className="ae-fineprint">{run.changeSummary}</p>
                  {run.researchId ? (
                    <Link
                      href={`/research/${run.researchId}`}
                      className="ae-button ae-button--sm ae-button--quiet"
                    >
                      Open cited report
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="ae-section" aria-labelledby="monitor-discoveries">
          <h2 className="ae-section__title" id="monitor-discoveries">
            Discovery log
          </h2>
          {initial.discoveries.length === 0 ? (
            <div className="ae-card">
              <p className="ae-fineprint">
                No sources have been recorded. A source appears only after retrieval.
              </p>
            </div>
          ) : (
            <ul className="ae-research__list">
              {initial.discoveries.map((discovery) => (
                <li key={discovery.id} className="ae-card ae-research__item">
                  <div className="ae-research__item-head">
                    <span className="ae-research__item-title">{discovery.title}</span>
                    <StatusPill tone={discovery.isNew ? 'positive' : 'neutral'}>
                      {discovery.changeKind.replaceAll('_', ' ')}
                    </StatusPill>
                  </div>
                  <p className="ae-fineprint">{discovery.summary}</p>
                  <div className="ae-research__meta">
                    {discovery.publisher ? <span>{discovery.publisher}</span> : null}
                    <span>First seen {formatDate(discovery.firstSeenAt)}</span>
                  </div>
                  {discovery.canonicalUrl ? (
                    <a
                      className="ae-fineprint"
                      href={discovery.canonicalUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      Open recorded source
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
