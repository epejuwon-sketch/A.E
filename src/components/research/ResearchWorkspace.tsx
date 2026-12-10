'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import type {
  ResearchDetail,
  ResearchMonitor,
  ResearchProjectRecord,
  ResearchStatus,
  SearchProviderStatus,
} from '@/lib/modules/research';

function statusTone(status: ResearchStatus): 'neutral' | 'positive' | 'warning' | 'danger' {
  if (status === 'completed') return 'positive';
  if (status === 'needs_review' || status === 'blocked') return 'warning';
  if (status === 'failed') return 'danger';
  return 'neutral';
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function ResearchWorkspace({
  initialItems,
  initialProvider,
  initialMonitors,
}: {
  initialItems: ResearchProjectRecord[];
  initialProvider: SearchProviderStatus;
  initialMonitors: ResearchMonitor[];
}) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [monitors, setMonitors] = useState(initialMonitors);
  const [provider, setProvider] = useState(initialProvider);
  const [monitorObjective, setMonitorObjective] = useState('');
  const [monitorTitle, setMonitorTitle] = useState('');
  const [monitorCadence, setMonitorCadence] = useState<'manual' | 'daily' | 'weekly'>('daily');
  const [monitorBusy, setMonitorBusy] = useState(false);
  const [runningMonitorId, setRunningMonitorId] = useState<string | null>(null);
  const [objective, setObjective] = useState('');
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<'internal' | 'hybrid'>('hybrid');
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function createResearch() {
    if (objective.trim().length < 3 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ research: ResearchDetail }>('/api/research', {
        objective: objective.trim(),
        title: title.trim() || undefined,
        mode,
        idempotencyKey: crypto.randomUUID(),
      });
      router.push(`/research/${result.research.id}`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The research could not be created.');
      setBusy(false);
    }
  }

  async function verifyProvider() {
    setVerifying(true);
    setError(null);
    try {
      const result = await api.post<{ provider: SearchProviderStatus }>(
        '/api/research/providers/verify',
      );
      setProvider(result.provider);
      if (!result.provider.verified) setError(result.provider.detail);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The provider check failed.');
    } finally {
      setVerifying(false);
    }
  }

  async function createMonitor() {
    if (monitorObjective.trim().length < 3 || monitorBusy) return;
    setMonitorBusy(true);
    setError(null);
    try {
      const result = await api.post<{ monitor: ResearchMonitor }>('/api/research/monitors', {
        objective: monitorObjective.trim(),
        title: monitorTitle.trim() || undefined,
        mode,
        schedule: { cadence: monitorCadence },
      });
      setMonitors((current) => [result.monitor, ...current]);
      setMonitorObjective('');
      setMonitorTitle('');
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The monitor could not be created.');
    } finally {
      setMonitorBusy(false);
    }
  }

  async function runMonitor(monitorId: string) {
    if (runningMonitorId) return;
    setRunningMonitorId(monitorId);
    setError(null);
    try {
      const result = await api.post<{ monitor: ResearchMonitor; research: ResearchDetail | null }>(
        `/api/research/monitors/${monitorId}/run`,
      );
      setMonitors((current) =>
        current.map((monitor) => (monitor.id === monitorId ? result.monitor : monitor)),
      );
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The monitor run failed.');
    } finally {
      setRunningMonitorId(null);
    }
  }

  async function refreshList() {
    try {
      const result = await api.get<{ items: ResearchProjectRecord[] }>('/api/research');
      setItems(result.items);
    } catch {
      // The list is read-only; a failed refresh leaves the last known state visible.
    }
  }

  return (
    <div className="ae-page ae-research">
      <div className="ae-page__inner">
        <header className="ae-page-header">
          <div className="ae-inline" style={{ justifyContent: 'space-between' }}>
            <span className="ae-eyebrow">Investigation</span>
            <Link href="/chat" className="ae-button ae-button--sm ae-button--quiet">
              Back to chat
            </Link>
          </div>
          <h1 className="ae-title">Research</h1>
          <p className="ae-lede">
            Turn an objective into questions, gather evidence, compare sources and produce a report
            with citations. Internal knowledge works independently of external search.
          </p>
        </header>

        <section className="ae-section" aria-labelledby="research-new">
          <h2 className="ae-section__title" id="research-new">
            New investigation
          </h2>
          <div className="ae-card">
            <form
              className="ae-research__form"
              onSubmit={(event) => {
                event.preventDefault();
                void createResearch();
              }}
            >
              <label className="ae-field">
                <span className="ae-field__label">Objective</span>
                <textarea
                  className="ae-input ae-textarea"
                  value={objective}
                  onChange={(event) => setObjective(event.target.value)}
                  placeholder="Research the funding landscape for Nigerian technology startups."
                  maxLength={2_000}
                  rows={3}
                  required
                />
              </label>
              <div className="ae-research__form-row">
                <label className="ae-field">
                  <span className="ae-field__label">Title (optional)</span>
                  <input
                    className="ae-input"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder="Derived from the objective when blank"
                    maxLength={200}
                  />
                </label>
                <label className="ae-field">
                  <span className="ae-field__label">Mode</span>
                  <select
                    className="ae-input"
                    value={mode}
                    onChange={(event) => setMode(event.target.value as 'internal' | 'hybrid')}
                  >
                    <option value="hybrid">Internal + external search</option>
                    <option value="internal">Internal knowledge only</option>
                  </select>
                </label>
              </div>
              {error ? (
                <p className="ae-form-error" role="alert">
                  {error}
                </p>
              ) : null}
              <div className="ae-inline ae-research__actions">
                <button type="submit" className="ae-button" disabled={busy}>
                  {busy ? 'Creating…' : 'Create plan'}
                </button>
                <button
                  type="button"
                  className="ae-button ae-button--quiet"
                  onClick={() => void refreshList()}
                >
                  Refresh list
                </button>
              </div>
            </form>
          </div>
        </section>

        <section className="ae-section" aria-labelledby="research-search-provider">
          <h2 className="ae-section__title" id="research-search-provider">
            External search provider
          </h2>
          <div className="ae-card">
            <div className="ae-inline ae-research__provider-head">
              <StatusPill
                tone={provider.available ? 'positive' : provider.configured ? 'warning' : 'neutral'}
              >
                {provider.state.replaceAll('_', ' ')}
              </StatusPill>
              <strong>{provider.displayName}</strong>
            </div>
            <p className="ae-fineprint">{provider.detail}</p>
            {provider.missing.length > 0 ? (
              <p className="ae-fineprint">
                Missing configuration: {provider.missing.join(', ')}. No external search is
                attempted and no source is invented.
              </p>
            ) : null}
            <div className="ae-inline ae-research__actions">
              <button
                type="button"
                className="ae-button ae-button--sm"
                onClick={() => void verifyProvider()}
                disabled={!provider.configured || verifying}
              >
                {verifying ? 'Verifying…' : 'Verify provider'}
              </button>
              <Link
                href="/settings#settings-research"
                className="ae-button ae-button--sm ae-button--quiet"
              >
                Research settings
              </Link>
            </div>
          </div>
        </section>

        <section className="ae-section" aria-labelledby="research-monitors">
          <h2 className="ae-section__title" id="research-monitors">
            Continuous monitoring
          </h2>
          <div className="ae-card">
            <p className="ae-fineprint">
              Monitor a public topic over time. Each run records new and changed sources, keeps the
              evidence trail and reports only what was actually retrieved. A monitor never performs
              external actions.
            </p>
            <form
              className="ae-research__form"
              onSubmit={(event) => {
                event.preventDefault();
                void createMonitor();
              }}
            >
              <label className="ae-field">
                <span className="ae-field__label">What should A E watch?</span>
                <textarea
                  className="ae-input ae-textarea"
                  value={monitorObjective}
                  onChange={(event) => setMonitorObjective(event.target.value)}
                  placeholder="Track announcements about Nigerian startup funding."
                  maxLength={2_000}
                  rows={2}
                  required
                />
              </label>
              <div className="ae-research__form-row">
                <label className="ae-field">
                  <span className="ae-field__label">Name (optional)</span>
                  <input
                    className="ae-input"
                    value={monitorTitle}
                    onChange={(event) => setMonitorTitle(event.target.value)}
                    maxLength={200}
                    placeholder="Derived from the objective when blank"
                  />
                </label>
                <label className="ae-field">
                  <span className="ae-field__label">Cadence</span>
                  <select
                    className="ae-input"
                    value={monitorCadence}
                    onChange={(event) =>
                      setMonitorCadence(event.target.value as 'manual' | 'daily' | 'weekly')
                    }
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="manual">Manual only</option>
                  </select>
                </label>
              </div>
              <div className="ae-inline ae-research__actions">
                <button type="submit" className="ae-button" disabled={monitorBusy}>
                  {monitorBusy ? 'Creating…' : 'Create monitor'}
                </button>
              </div>
            </form>
            {monitors.length > 0 ? (
              <ul className="ae-research__list" style={{ marginTop: '1rem' }}>
                {monitors.map((monitor) => (
                  <li key={monitor.id} className="ae-card ae-research__item">
                    <div className="ae-research__item-head">
                      <Link
                        href={`/research/monitors/${monitor.id}`}
                        className="ae-research__item-title"
                      >
                        {monitor.title}
                      </Link>
                      <StatusPill
                        tone={
                          monitor.status === 'active'
                            ? 'positive'
                            : monitor.status === 'error'
                              ? 'danger'
                              : 'neutral'
                        }
                      >
                        {monitor.status}
                      </StatusPill>
                    </div>
                    <p className="ae-research__item-objective">{monitor.objective}</p>
                    <div className="ae-research__meta">
                      <span>{monitor.cadence}</span>
                      <span>{monitor.discoveryKind.replaceAll('_', ' ')}</span>
                      {monitor.lastRunAt ? (
                        <span>Last run {formatDate(monitor.lastRunAt)}</span>
                      ) : null}
                      {monitor.nextRunAt ? <span>Next {formatDate(monitor.nextRunAt)}</span> : null}
                    </div>
                    {monitor.lastChangeSummary ? (
                      <p className="ae-fineprint">{monitor.lastChangeSummary}</p>
                    ) : null}
                    <div className="ae-inline ae-research__actions">
                      <button
                        type="button"
                        className="ae-button ae-button--sm"
                        onClick={() => void runMonitor(monitor.id)}
                        disabled={runningMonitorId !== null || monitor.status === 'archived'}
                      >
                        {runningMonitorId === monitor.id ? 'Checking…' : 'Check now'}
                      </button>
                      {monitor.lastResearchId ? (
                        <Link
                          href={`/research/${monitor.lastResearchId}`}
                          className="ae-button ae-button--sm ae-button--quiet"
                        >
                          Latest report
                        </Link>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ae-fineprint" style={{ marginTop: '1rem' }}>
                No monitors yet. A monitor is idle until its first run.
              </p>
            )}
          </div>
        </section>

        <section className="ae-section" aria-labelledby="research-history">
          <h2 className="ae-section__title" id="research-history">
            Investigations
          </h2>
          {items.length === 0 ? (
            <div className="ae-card">
              <p className="ae-fineprint">
                No research yet. Create a plan above; nothing runs until you start it.
              </p>
            </div>
          ) : (
            <ul className="ae-research__list">
              {items.map((item) => (
                <li key={item.id} className="ae-card ae-research__item">
                  <div className="ae-research__item-head">
                    <Link href={`/research/${item.id}`} className="ae-research__item-title">
                      {item.title}
                    </Link>
                    <StatusPill tone={statusTone(item.status)}>
                      {item.status.replaceAll('_', ' ')}
                    </StatusPill>
                  </div>
                  <p className="ae-research__item-objective">{item.objective}</p>
                  <div className="ae-research__meta">
                    <span>{item.researchType.replaceAll('_', ' ')}</span>
                    <span>{item.progress.questionsTotal} questions</span>
                    <span>{item.progress.sourcesRetrieved} sources</span>
                    <span>{item.progress.evidenceCount} evidence records</span>
                    <span>Updated {formatDate(item.updatedAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
