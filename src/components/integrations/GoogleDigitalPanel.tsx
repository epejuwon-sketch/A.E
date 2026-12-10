'use client';

import { useEffect, useMemo, useState } from 'react';

import { ApiError, api } from '@/lib/client/api';
import type { DigitalStatus } from '@/lib/modules/google-digital';
import type { JobRecord } from '@/lib/modules/jobs/types';

const JOB_STATUS: Record<string, string> = {
  queued: 'Queued',
  awaiting_approval: 'Awaiting approval',
  running: 'Running',
  retry_waiting: 'Retry scheduled',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  expired: 'Expired',
  paused: 'Paused',
};

function shortDate(value: string | null | undefined): string {
  if (!value) return 'No timestamp';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function label(value: string): string {
  return value.replaceAll('_', ' ');
}

function jobDetail(job: JobRecord): string {
  return (
    job.resultSummary?.trim() ||
    job.lastErrorDetail?.trim() ||
    (job.status === 'awaiting_approval'
      ? 'Waiting for exact owner approval.'
      : 'No provider detail yet.')
  );
}

export function GoogleDigitalPanel({
  initialStatus,
  initialJobs,
}: {
  initialStatus: DigitalStatus;
  initialJobs: JobRecord[];
}) {
  const [status, setStatus] = useState(initialStatus);
  const [jobs, setJobs] = useState(initialJobs);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [resultLabel, setResultLabel] = useState('');
  const [result, setResult] = useState<unknown>(null);
  const [channelId, setChannelId] = useState('');
  const [propertyId, setPropertyId] = useState('');
  const [siteUrl, setSiteUrl] = useState('');
  const [adsCustomerId, setAdsCustomerId] = useState('');
  const [mapsQuery, setMapsQuery] = useState('');
  const [geocodeAddress, setGeocodeAddress] = useState('');
  const [startDate, setStartDate] = useState(daysAgo(28));
  const [endDate, setEndDate] = useState(today());
  const [indexReport, setIndexReport] = useState(false);
  const [mutationOperation, setMutationOperation] = useState('');
  const [mutationPayload, setMutationPayload] = useState('{}');
  const [lastReport, setLastReport] = useState<{
    kind: 'website' | 'marketing' | 'youtube';
    input: Record<string, unknown>;
  } | null>(null);

  const waiting = useMemo(
    () =>
      jobs.some((job) =>
        ['queued', 'awaiting_approval', 'running', 'retry_waiting'].includes(job.status),
      ),
    [jobs],
  );
  const mutatingOperations = useMemo(
    () => status.providers.flatMap((provider) => provider.operations.filter((op) => op.mutating)),
    [status],
  );

  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => void refreshJobs(), 5_000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  async function refreshStatus(): Promise<void> {
    const response = await api.get<{ status: DigitalStatus }>('/api/digital/status');
    setStatus(response.status);
  }

  async function refreshJobs(): Promise<void> {
    try {
      const response = await api.get<{ jobs: JobRecord[] }>('/api/digital/jobs?limit=20');
      setJobs(response.jobs);
    } catch {
      // Keep the last confirmed operations list.
    }
  }

  async function run(name: string, action: () => Promise<unknown>): Promise<void> {
    if (pending) return;
    setPending(name);
    setError(null);
    setMessage(null);
    setResult(null);
    try {
      const value = await action();
      setResultLabel(name);
      setResult(value);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The request could not complete.');
    } finally {
      setPending(null);
    }
  }

  function read(operation: string, input: Record<string, unknown>): Promise<unknown> {
    return api.post<{ result: unknown }>('/api/digital/read', { operation, input });
  }

  async function queue(operation: string, input: Record<string, unknown>): Promise<unknown> {
    const response = await api.post<{ job: JobRecord }>('/api/digital/jobs', {
      operation,
      input,
      idempotencyKey: `digital:${operation}:${crypto.randomUUID()}`,
    });
    await refreshJobs();
    setMessage(
      response.job.approvalRequired
        ? 'Created a durable operation awaiting exact owner approval. It has not run.'
        : 'Created a durable operation.',
    );
    return response;
  }

  async function verify(provider: string): Promise<void> {
    await run(`verify:${provider}`, async () => {
      const response = await api.post<{ result: { verified: boolean; detail: string } }>(
        '/api/digital/verify',
        { provider },
      );
      setMessage(response.result.detail);
      await refreshStatus();
      return response;
    });
  }

  async function connect(serviceId: string): Promise<void> {
    if (pending) return;
    setPending(`connect:${serviceId}`);
    setError(null);
    try {
      const response = await api.post<{ authorizationUrl: string }>(
        '/api/integrations/google/connect',
        { serviceId },
      );
      window.location.assign(response.authorizationUrl);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Google consent could not start.');
      setPending(null);
    }
  }

  async function decide(job: JobRecord, action: 'approve' | 'reject'): Promise<void> {
    if (pending) return;
    setPending(`decide:${job.id}`);
    setError(null);
    try {
      await api.post(`/api/jobs/${job.id}/actions`, {
        action,
        reason: action === 'reject' ? 'Owner declined the Google digital operation.' : undefined,
      });
      await refreshJobs();
      setMessage(
        action === 'approve'
          ? 'Approved for this exact payload. The job worker may now run it.'
          : 'Rejected.',
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The decision could not be saved.');
    } finally {
      setPending(null);
    }
  }

  async function generateReport(kind: 'website' | 'marketing' | 'youtube'): Promise<unknown> {
    const input =
      kind === 'website'
        ? { propertyId: propertyId.trim(), siteUrl: siteUrl.trim(), startDate, endDate }
        : kind === 'marketing'
          ? {
              customerId: adsCustomerId.trim(),
              propertyId: propertyId.trim(),
              startDate,
              endDate,
            }
          : { ...(channelId.trim() ? { channelId: channelId.trim() } : {}), startDate, endDate };
    const response = await api.post<{ report: unknown }>('/api/digital/reports', {
      kind,
      input,
      index: indexReport,
      format: 'markdown',
    });
    setLastReport({ kind, input });
    return response;
  }

  async function downloadReportCsv(): Promise<void> {
    if (!lastReport) return;
    const response = await api.post<{ csv: string }>('/api/digital/reports', {
      kind: lastReport.kind,
      input: lastReport.input,
      index: false,
      format: 'csv',
    });
    const blob = new Blob([response.csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `a-e-${lastReport.kind}-report.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function queueMutation(): Promise<unknown> {
    if (!mutationOperation) throw new Error('Choose an operation.');
    let payload: unknown;
    try {
      payload = JSON.parse(mutationPayload);
    } catch {
      throw new Error('The exact payload must be valid JSON.');
    }
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      throw new Error('The exact payload must be a JSON object.');
    }
    return queue(mutationOperation, payload as Record<string, unknown>);
  }

  return (
    <div className="ae-personal" aria-labelledby="digital-title">
      <div className="ae-personal__head">
        <div>
          <p className="ae-eyebrow">Digital intelligence</p>
          <h2 className="ae-card__title" id="digital-title">
            Google digital operations
          </h2>
          <p className="ae-card__body">
            YouTube, GA4, Search Console, Ads and Maps in one evidence-first boundary. Provider rows
            are shown exactly as returned. Mutations are durable jobs with exact-payload approval.
          </p>
        </div>
        <div className="ae-personal__actions">
          <span className="ae-pill ae-pill--neutral">
            {status.readyOperations.length} ready operation(s)
          </span>
          <label className="ae-field">
            <span className="ae-field__label">Index generated reports</span>
            <input
              type="checkbox"
              checked={indexReport}
              onChange={(event) => setIndexReport(event.target.checked)}
            />
          </label>
        </div>
      </div>

      <div className="ae-personal__briefing">
        <h3>Credentials and evidence boundary</h3>
        <p>
          Google account: {status.account.email ?? 'not connected'} · Ads API version:{' '}
          {status.credentials.adsApiVersion ?? 'not configured'} · Ads developer token:{' '}
          {status.credentials.adsDeveloperToken.configured
            ? (status.credentials.adsDeveloperToken.masked ?? 'configured')
            : 'not configured (optional)'}{' '}
          · Maps API key:{' '}
          {status.credentials.mapsApiKey.configured
            ? status.credentials.mapsApiKey.masked
            : 'not configured'}
        </p>
        <p>
          Ads: {status.credentials.adsDeveloperToken.detail} Maps:{' '}
          {status.credentials.mapsApiKey.detail}
        </p>
        <p>
          Checked {shortDate(status.checkedAt)}. {status.limitations.join(' ')}
        </p>
      </div>

      {error ? <p className="ae-alert ae-alert--error">{error}</p> : null}
      {message ? <p className="ae-alert ae-alert--info">{message}</p> : null}

      <div className="ae-personal__actions">
        <label className="ae-field">
          <span className="ae-field__label">Start date</span>
          <input
            className="ae-input"
            type="date"
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
          />
        </label>
        <label className="ae-field">
          <span className="ae-field__label">End date</span>
          <input
            className="ae-input"
            type="date"
            value={endDate}
            onChange={(event) => setEndDate(event.target.value)}
          />
        </label>
      </div>

      {status.providers.map((provider) => (
        <section
          className="ae-card ae-personal"
          id={`digital-${provider.id}`}
          key={provider.id}
          aria-labelledby={`digital-${provider.id}-title`}
        >
          <div className="ae-personal__head">
            <div>
              <p className="ae-eyebrow">Digital provider</p>
              <h3 className="ae-card__title" id={`digital-${provider.id}-title`}>
                {provider.name}
              </h3>
              <p className="ae-card__body">{provider.description}</p>
            </div>
            <div className="ae-personal__actions">
              <span
                className={`ae-pill ae-pill--${provider.verified ? 'positive' : provider.runtimeAvailability === 'ready' ? 'warning' : 'neutral'}`}
              >
                {label(provider.connectionState)}
              </span>
              <button
                className="ae-button ae-button--sm ae-button--quiet"
                type="button"
                onClick={() => void verify(provider.id)}
                disabled={pending !== null}
              >
                {pending === `verify:${provider.id}` ? 'Verifying…' : 'Verify provider'}
              </button>
            </div>
          </div>

          <ul className="ae-personal__services" aria-label={`${provider.name} service readiness`}>
            {provider.services.map((service) => (
              <li key={service.id} className="ae-personal__service">
                <span>{service.name}</span>
                <span
                  className={`ae-pill ae-pill--${service.verified ? 'positive' : service.runtimeAvailability === 'ready' ? 'warning' : 'neutral'}`}
                >
                  {service.verified ? 'Verified' : label(service.connectionState)}
                </span>
                {service.connectionState === 'not_connected' ||
                service.connectionState === 'permission_insufficient' ? (
                  <button
                    className="ae-button ae-button--sm ae-button--quiet"
                    type="button"
                    onClick={() => void connect(service.id)}
                    disabled={pending !== null}
                  >
                    {pending === `connect:${service.id}` ? 'Opening…' : 'Connect exact scope'}
                  </button>
                ) : null}
                <small>{service.detail}</small>
              </li>
            ))}
          </ul>

          <p className="ae-personal__hint">
            {provider.detail} Last verified: {shortDate(provider.verifiedAt)}.
            {provider.missingScopes.length
              ? ` Missing scopes: ${provider.missingScopes.join(', ')}.`
              : ''}
          </p>
          <details className="ae-personal__panel">
            <summary>Supported operations and limitations</summary>
            <ul className="ae-personal__list">
              {provider.operations.map((operation) => (
                <li key={operation.operation} className="ae-personal__row">
                  <span>
                    <strong>{operation.operation}</strong>
                    <small>
                      {operation.description}
                      {operation.mutating ? ' · mutation requires exact approval' : ' · read-only'}
                    </small>
                  </span>
                  <span
                    className={`ae-pill ae-pill--${operation.mutating ? 'warning' : 'neutral'}`}
                  >
                    {operation.risk}
                  </span>
                </li>
              ))}
            </ul>
            <p className="ae-personal__hint">{provider.limitations.join(' ')}</p>
          </details>
        </section>
      ))}

      <section className="ae-card ae-personal">
        <h3 className="ae-card__title">Evidence reads</h3>
        <div className="ae-personal__actions">
          <label className="ae-field">
            <span className="ae-field__label">YouTube channel ID (optional)</span>
            <input
              className="ae-input"
              value={channelId}
              onChange={(event) => setChannelId(event.target.value)}
              placeholder="UC…"
            />
          </label>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            disabled={pending !== null}
            onClick={() =>
              void run('YouTube channels', () => read('google.youtube.channels.list', {}))
            }
          >
            List YouTube channels
          </button>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            disabled={pending !== null}
            onClick={() =>
              void run('YouTube Analytics', () =>
                read('google.youtube.analytics.report', {
                  ...(channelId.trim() ? { channelId: channelId.trim() } : {}),
                  startDate,
                  endDate,
                }),
              )
            }
          >
            Run YouTube Analytics
          </button>
          <button
            className="ae-button ae-button--sm"
            type="button"
            disabled={pending !== null}
            onClick={() => void run('YouTube report', () => generateReport('youtube'))}
          >
            Generate YouTube report
          </button>
        </div>

        <div className="ae-personal__actions">
          <label className="ae-field">
            <span className="ae-field__label">GA4 property ID</span>
            <input
              className="ae-input"
              value={propertyId}
              onChange={(event) => setPropertyId(event.target.value)}
              placeholder="123456789"
            />
          </label>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            disabled={pending !== null}
            onClick={() =>
              void run('GA4 properties', () => read('google.analytics.properties.list', {}))
            }
          >
            List GA4 properties
          </button>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            disabled={pending !== null || !propertyId.trim()}
            onClick={() =>
              void run('GA4 report', () =>
                read('google.analytics.report', {
                  propertyId: propertyId.trim(),
                  startDate,
                  endDate,
                }),
              )
            }
          >
            Run GA4 report
          </button>
        </div>

        <div className="ae-personal__actions">
          <label className="ae-field">
            <span className="ae-field__label">Search Console property</span>
            <input
              className="ae-input"
              value={siteUrl}
              onChange={(event) => setSiteUrl(event.target.value)}
              placeholder="https://example.com/"
            />
          </label>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            disabled={pending !== null}
            onClick={() =>
              void run('Search properties', () => read('google.search_console.properties.list', {}))
            }
          >
            List Search properties
          </button>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            disabled={pending !== null || !siteUrl.trim()}
            onClick={() =>
              void run('Search performance', () =>
                read('google.search_console.performance.query', {
                  siteUrl: siteUrl.trim(),
                  startDate,
                  endDate,
                }),
              )
            }
          >
            Query search performance
          </button>
        </div>

        <div className="ae-personal__actions">
          <label className="ae-field">
            <span className="ae-field__label">Google Ads customer ID</span>
            <input
              className="ae-input"
              value={adsCustomerId}
              onChange={(event) => setAdsCustomerId(event.target.value)}
              placeholder="1234567890"
            />
          </label>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            disabled={pending !== null}
            onClick={() => void run('Ads customers', () => read('google.ads.customers.list', {}))}
          >
            List Ads customers
          </button>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            disabled={pending !== null || !adsCustomerId.trim()}
            onClick={() =>
              void run('Ads campaigns', () =>
                read('google.ads.campaigns.list', {
                  customerId: adsCustomerId.trim(),
                  startDate,
                  endDate,
                }),
              )
            }
          >
            Read campaign performance
          </button>
          <button
            className="ae-button ae-button--sm"
            type="button"
            disabled={pending !== null || !adsCustomerId.trim() || !propertyId.trim()}
            onClick={() => void run('Marketing report', () => generateReport('marketing'))}
          >
            Generate marketing report
          </button>
        </div>

        <div className="ae-personal__actions">
          <label className="ae-field">
            <span className="ae-field__label">Place search</span>
            <input
              className="ae-input"
              value={mapsQuery}
              onChange={(event) => setMapsQuery(event.target.value)}
              placeholder="coffee near Lagos"
            />
          </label>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            disabled={pending !== null || mapsQuery.trim().length < 2}
            onClick={() =>
              void run('Places search', () =>
                read('google.maps.places.search', { query: mapsQuery.trim() }),
              )
            }
          >
            Search places
          </button>
          <label className="ae-field">
            <span className="ae-field__label">Address</span>
            <input
              className="ae-input"
              value={geocodeAddress}
              onChange={(event) => setGeocodeAddress(event.target.value)}
              placeholder="Lagos, Nigeria"
            />
          </label>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            disabled={pending !== null || geocodeAddress.trim().length < 3}
            onClick={() =>
              void run('Geocode', () =>
                read('google.maps.geocode', { address: geocodeAddress.trim() }),
              )
            }
          >
            Geocode
          </button>
        </div>

        <div className="ae-personal__actions">
          <button
            className="ae-button ae-button--sm"
            type="button"
            disabled={pending !== null || !propertyId.trim() || !siteUrl.trim()}
            onClick={() => void run('Website report', () => generateReport('website'))}
          >
            Generate website report
          </button>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            disabled={pending !== null || !propertyId.trim() || !siteUrl.trim()}
            onClick={() =>
              void run('Schedule website report', () =>
                queue('google.digital.website.report', {
                  propertyId: propertyId.trim(),
                  siteUrl: siteUrl.trim(),
                  startDate,
                  endDate,
                  index: indexReport,
                }),
              )
            }
          >
            Schedule website report
          </button>
          <button
            className="ae-button ae-button--sm ae-button--quiet"
            type="button"
            disabled={pending !== null}
            onClick={() =>
              void run('Schedule YouTube report', () =>
                queue('google.digital.youtube.report', {
                  ...(channelId.trim() ? { channelId: channelId.trim() } : {}),
                  startDate,
                  endDate,
                  index: indexReport,
                }),
              )
            }
          >
            Schedule YouTube report
          </button>
        </div>
      </section>

      <section className="ae-card ae-personal">
        <h3 className="ae-card__title">Approved operations</h3>
        <p className="ae-card__body">
          Every mutating operation is created as a durable job. The exact JSON payload below is
          shown again before approval. Financial and moderation changes never run automatically.
        </p>
        <div className="ae-personal__actions">
          <label className="ae-field">
            <span className="ae-field__label">Operation</span>
            <select
              className="ae-input"
              value={mutationOperation}
              onChange={(event) => setMutationOperation(event.target.value)}
            >
              <option value="">Choose an operation</option>
              {mutatingOperations.map((operation) => (
                <option key={operation.operation} value={operation.operation}>
                  {operation.operation} · {operation.risk}
                  {operation.financial ? ' · financial' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="ae-field ae-field--wide">
            <span className="ae-field__label">Exact JSON payload</span>
            <textarea
              className="ae-input"
              rows={5}
              value={mutationPayload}
              onChange={(event) => setMutationPayload(event.target.value)}
              spellCheck={false}
            />
          </label>
          <button
            className="ae-button ae-button--sm"
            type="button"
            disabled={pending !== null || !mutationOperation}
            onClick={() => void run('Queue approved operation', () => queueMutation())}
          >
            Create approval request
          </button>
        </div>
        <p className="ae-personal__hint">
          No mutation is executed by this button. It only creates the exact payload for approval in
          the operations list below.
        </p>
      </section>

      <section className="ae-card ae-personal">
        <h3 className="ae-card__title">{resultLabel || 'Operation result'}</h3>
        {lastReport ? (
          <div className="ae-personal__actions">
            <button
              className="ae-button ae-button--sm ae-button--quiet"
              type="button"
              onClick={() => void run('Download CSV', () => downloadReportCsv())}
              disabled={pending !== null}
            >
              Download report CSV
            </button>
          </div>
        ) : null}
        {result ? (
          <pre className="ae-personal__result">{JSON.stringify(result, null, 2)}</pre>
        ) : (
          <p className="ae-personal__hint">
            Run a bounded read or report to see provider evidence. Missing values remain missing.
          </p>
        )}
      </section>

      <details className="ae-personal__panel" open>
        <summary>Recent Google digital operations</summary>
        {jobs.length === 0 ? (
          <p className="ae-personal__hint">No Google digital operations have been created yet.</p>
        ) : (
          <ul className="ae-personal__list">
            {jobs.map((job) => (
              <li key={job.id} className="ae-personal__job">
                <div>
                  <strong>{job.title}</strong>
                  <small>
                    {JOB_STATUS[job.status] ?? job.status} · {shortDate(job.createdAt)}
                    {job.approvalRequired ? ' · exact approval required' : ''}
                  </small>
                  <p>{jobDetail(job)}</p>
                  <pre className="ae-personal__result">{JSON.stringify(job.payload, null, 2)}</pre>
                  {job.result ? (
                    <pre className="ae-personal__result">{JSON.stringify(job.result, null, 2)}</pre>
                  ) : null}
                </div>
                {job.status === 'awaiting_approval' ? (
                  <div className="ae-personal__actions">
                    <button
                      className="ae-button ae-button--sm"
                      type="button"
                      onClick={() => void decide(job, 'approve')}
                      disabled={pending !== null}
                    >
                      Approve exact payload
                    </button>
                    <button
                      className="ae-button ae-button--sm ae-button--quiet"
                      type="button"
                      onClick={() => void decide(job, 'reject')}
                      disabled={pending !== null}
                    >
                      Reject
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </details>
    </div>
  );
}
