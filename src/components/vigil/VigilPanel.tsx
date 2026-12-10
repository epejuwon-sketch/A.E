'use client';

import Link from 'next/link';
import { useState } from 'react';

import { PageHeader } from '@/components/ui/PageHeader';
import { StatusPill, type StatusTone } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import { RESPONSE_ACTION_CATALOG } from '@/lib/modules/vigil/catalog';
import {
  INCIDENT_STATUSES,
  type DependencyScan,
  type IntegrationSecurityProvider,
  type PermissionInventory,
  type PostureStatus,
  type ScanResult,
  type SecurityAnomaly,
  type SecurityEvent,
  type SecurityEventPage,
  type SecurityIncident,
  type SecurityIncidentDetail,
  type SecuritySeverity,
  type VigilDashboard,
  type VigilResponse,
  type VigilSettings,
} from '@/lib/modules/vigil/types';

type Tab = 'overview' | 'incidents' | 'events' | 'permissions' | 'integrations' | 'settings';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'incidents', label: 'Incidents' },
  { id: 'events', label: 'Events' },
  { id: 'permissions', label: 'Permissions' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'settings', label: 'Retention' },
];

function stamp(value: string | null): string {
  if (!value) return 'never';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function postureTone(status: PostureStatus): StatusTone {
  if (status === 'secure_verified') return 'positive';
  if (status === 'blocked' || status === 'degraded') return 'danger';
  if (status === 'warning') return 'warning';
  return 'neutral';
}

function severityTone(severity: SecuritySeverity): StatusTone {
  if (severity === 'critical' || severity === 'high') return 'danger';
  if (severity === 'medium') return 'warning';
  return 'neutral';
}

function stateTone(state: string): StatusTone {
  if (state === 'connected_verified') return 'positive';
  if (state === 'degraded' || state === 'revoked' || state === 'blocked') return 'danger';
  if (state === 'connected_unverified' || state === 'configured' || state === 'warning') {
    return 'warning';
  }
  return 'neutral';
}

function short(value: string, max = 90): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function Metric({ label, value, note }: { label: string; value: string | number; note: string }) {
  return (
    <div className="ae-vigil__metric">
      <span className="ae-fineprint">{label}</span>
      <strong>{value}</strong>
      <span className="ae-fineprint">{note}</span>
    </div>
  );
}

function EventRow({ event }: { event: SecurityEvent }) {
  return (
    <div className="ae-vigil-event">
      <div className="ae-vigil-event__head">
        <StatusPill tone={severityTone(event.severity)}>{event.severity}</StatusPill>
        <span className="ae-vigil-event__type">{event.eventType}</span>
        <time className="ae-fineprint" dateTime={event.occurredAt}>
          {stamp(event.occurredAt)}
        </time>
      </div>
      <p className="ae-vigil-event__summary">{event.summary}</p>
      <div className="ae-vigil-event__meta">
        <span>{event.category}</span>
        <span>{event.sourceModule}</span>
        <span>{event.outcome}</span>
        {event.resourceId ? (
          <span>
            {event.resourceType}: {event.resourceId}
          </span>
        ) : null}
        {event.correlationId ? <span>correlation: {event.correlationId}</span> : null}
      </div>
      {Object.keys(event.evidence).length > 0 ? (
        <details className="ae-vigil-event__details">
          <summary>Sanitised evidence</summary>
          <pre>{JSON.stringify(event.evidence, null, 2)}</pre>
        </details>
      ) : null}
    </div>
  );
}

function IncidentDetail({
  incident,
  dashboard,
  onUpdated,
  onClose,
}: {
  incident: SecurityIncidentDetail;
  dashboard: VigilDashboard;
  onUpdated: () => Promise<void>;
  onClose: () => void;
}) {
  const [status, setStatus] = useState(incident.status);
  const [note, setNote] = useState('');
  const [falsePositiveReason, setFalsePositiveReason] = useState(
    incident.falsePositiveReason ?? '',
  );
  const [resolutionSummary, setResolutionSummary] = useState(incident.resolutionSummary ?? '');
  const [action, setAction] = useState(RESPONSE_ACTION_CATALOG[0]?.action ?? 'revoke_session');
  const [targetId, setTargetId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const spec = RESPONSE_ACTION_CATALOG.find((entry) => entry.action === action);
  const targetOptions =
    action === 'revoke_session'
      ? dashboard.sessions.map((session) => ({
          value: session.id,
          label: `${session.id.slice(0, 12)}… · ${session.authMethod}${session.current ? ' · current' : ''}`,
        }))
      : action === 'suspend_skill'
        ? dashboard.permissions.skills.map((skill) => ({
            value: skill.skillId,
            label: `${skill.name} · ${skill.lifecycleStatus}`,
          }))
        : [];

  async function updateIncident(escalate = false) {
    if (busy) return;
    setBusy(escalate ? 'escalate' : 'update');
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {};
      if (escalate) body.escalate = true;
      else if (status !== incident.status) body.status = status;
      if (note.trim()) body.note = note.trim();
      if (falsePositiveReason.trim()) body.falsePositiveReason = falsePositiveReason.trim();
      if (resolutionSummary.trim()) body.resolutionSummary = resolutionSummary.trim();
      if (Object.keys(body).length === 0) throw new Error('Provide at least one incident change.');
      await api.patch(`/api/vigil/incidents/${incident.id}`, body);
      setNote('');
      setNotice('Incident updated.');
      await onUpdated();
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'Update failed.',
      );
    } finally {
      setBusy(null);
    }
  }

  async function requestResponse() {
    if (busy) return;
    if (!targetId.trim() || reason.trim().length < 3) {
      setError('Provide the exact target and a reason of at least three characters.');
      return;
    }
    setBusy('response');
    setError(null);
    setNotice(null);
    try {
      const result = await api.post<{ response: VigilResponse }>(
        `/api/vigil/incidents/${incident.id}/responses`,
        { action, targetId: targetId.trim(), reason: reason.trim() },
      );
      setNotice(
        `Response requested. Job ${result.response.jobId} is waiting for approval in the Job Centre.`,
      );
      setTargetId('');
      setReason('');
      await onUpdated();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The response request failed.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="ae-card ae-vigil-detail" aria-labelledby="vigil-incident-detail">
      <div className="ae-vigil-detail__head">
        <div>
          <span className="ae-eyebrow">Incident evidence</span>
          <h2 className="ae-card__title" id="vigil-incident-detail">
            {incident.title}
          </h2>
          <p className="ae-card__body">{incident.description}</p>
        </div>
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--quiet"
          onClick={onClose}
        >
          Close
        </button>
      </div>

      <div className="ae-inline ae-vigil__pills">
        <StatusPill tone={severityTone(incident.severity)}>{incident.severity}</StatusPill>
        <StatusPill tone={stateTone(incident.status)}>{incident.status}</StatusPill>
        <span className="ae-fineprint">detected {stamp(incident.detectedAt)}</span>
        <span className="ae-fineprint">updated {stamp(incident.updatedAt)}</span>
      </div>

      <div className="ae-rows ae-vigil-detail__rows">
        <div className="ae-row">
          <span className="ae-row__label">Detection rule</span>
          <span className="ae-row__value">{incident.detectionRuleId ?? 'manual incident'}</span>
        </div>
        <div className="ae-row">
          <span className="ae-row__label">Affected resources</span>
          <span className="ae-row__value">
            {incident.affectedResources.length ? incident.affectedResources.join(', ') : 'owner'}
          </span>
        </div>
        <div className="ae-row">
          <span className="ae-row__label">Source event IDs</span>
          <span className="ae-row__value ae-row__value--mono">
            {incident.sourceEventIds.length ? incident.sourceEventIds.join(', ') : 'none retained'}
          </span>
        </div>
        <div className="ae-row">
          <span className="ae-row__label">Recommended containment</span>
          <span className="ae-row__value">
            <ul className="ae-vigil-list">
              {incident.recommendedContainment.map((entry) => (
                <li key={entry}>{entry}</li>
              ))}
            </ul>
          </span>
        </div>
        {incident.falsePositiveReason ? (
          <div className="ae-row">
            <span className="ae-row__label">False-positive note</span>
            <span className="ae-row__value">{incident.falsePositiveReason}</span>
          </div>
        ) : null}
        {incident.resolutionSummary ? (
          <div className="ae-row">
            <span className="ae-row__label">Resolution</span>
            <span className="ae-row__value">{incident.resolutionSummary}</span>
          </div>
        ) : null}
      </div>

      <div className="ae-vigil-detail__grid">
        <div>
          <h3 className="ae-section__title">Timeline</h3>
          <ol className="ae-vigil-timeline">
            {incident.timeline.map((entry) => (
              <li key={entry.id}>
                <span className="ae-vigil-timeline__dot" aria-hidden="true" />
                <div>
                  <p className="ae-vigil-timeline__message">{entry.message}</p>
                  <p className="ae-fineprint">
                    {entry.kind} · {entry.actor} · {stamp(entry.createdAt)}
                  </p>
                </div>
              </li>
            ))}
          </ol>

          <h3 className="ae-section__title">Anomalies</h3>
          <div className="ae-vigil__stack">
            {incident.anomalies.length === 0 ? (
              <p className="ae-fineprint">No anomaly record is linked to this incident.</p>
            ) : (
              incident.anomalies.map((anomaly) => (
                <div key={anomaly.id} className="ae-vigil-anomaly">
                  <div className="ae-inline">
                    <StatusPill tone={severityTone(anomaly.severity)}>
                      {anomaly.severity}
                    </StatusPill>
                    <strong>{anomaly.ruleId}</strong>
                    <span className="ae-fineprint">
                      count {anomaly.observedCount} / threshold {anomaly.threshold} · confidence{' '}
                      {anomaly.confidence.toFixed(2)}
                    </span>
                  </div>
                  <p className="ae-fineprint">{anomaly.falsePositiveConsiderations}</p>
                  <details>
                    <summary>Observation evidence</summary>
                    <pre>{JSON.stringify(anomaly.evidence, null, 2)}</pre>
                  </details>
                </div>
              ))
            )}
          </div>
        </div>

        <div>
          <h3 className="ae-section__title">Owner update</h3>
          <div className="ae-field">
            <label className="ae-field__label" htmlFor="vigil-incident-status">
              Status
            </label>
            <select
              id="vigil-incident-status"
              value={status}
              onChange={(event) => setStatus(event.target.value as typeof status)}
            >
              {INCIDENT_STATUSES.map((entry) => (
                <option key={entry} value={entry}>
                  {entry}
                </option>
              ))}
            </select>
          </div>
          <div className="ae-field">
            <label className="ae-field__label" htmlFor="vigil-incident-note">
              Note
            </label>
            <textarea
              id="vigil-incident-note"
              value={note}
              maxLength={2000}
              rows={3}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
          <div className="ae-field">
            <label className="ae-field__label" htmlFor="vigil-incident-fp">
              False-positive reason
            </label>
            <input
              id="vigil-incident-fp"
              value={falsePositiveReason}
              maxLength={1000}
              onChange={(event) => setFalsePositiveReason(event.target.value)}
            />
          </div>
          <div className="ae-field">
            <label className="ae-field__label" htmlFor="vigil-incident-resolution">
              Resolution summary
            </label>
            <textarea
              id="vigil-incident-resolution"
              value={resolutionSummary}
              maxLength={2000}
              rows={2}
              onChange={(event) => setResolutionSummary(event.target.value)}
            />
          </div>
          <div className="ae-inline ae-vigil__actions">
            <button
              type="button"
              className="ae-button ae-button--sm"
              disabled={busy !== null}
              onClick={() => void updateIncident(false)}
            >
              {busy === 'update' ? 'Updating…' : 'Update incident'}
            </button>
            <button
              type="button"
              className="ae-button ae-button--sm ae-button--danger"
              disabled={busy !== null}
              onClick={() => void updateIncident(true)}
            >
              {busy === 'escalate' ? 'Escalating…' : 'Escalate'}
            </button>
          </div>

          <h3 className="ae-section__title">Controlled response</h3>
          <p className="ae-fineprint">
            Every response creates a durable, exact-payload job. The action runs only after owner
            approval in the Job Centre. VIGIL never deletes accounts, rotates credentials or
            performs unauthorised external actions.
          </p>
          <div className="ae-field">
            <label className="ae-field__label" htmlFor="vigil-response-action">
              Action
            </label>
            <select
              id="vigil-response-action"
              value={action}
              onChange={(event) => setAction(event.target.value as typeof action)}
            >
              {RESPONSE_ACTION_CATALOG.map((entry) => (
                <option key={entry.action} value={entry.action}>
                  {entry.label} · {entry.risk} risk
                </option>
              ))}
            </select>
          </div>
          <div className="ae-field">
            <label className="ae-field__label" htmlFor="vigil-response-target">
              {spec?.targetLabel ?? 'Target'}
            </label>
            {targetOptions.length > 0 ? (
              <>
                <input
                  id="vigil-response-target"
                  list="vigil-response-targets"
                  value={targetId}
                  onChange={(event) => setTargetId(event.target.value)}
                />
                <datalist id="vigil-response-targets">
                  {targetOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </datalist>
              </>
            ) : (
              <input
                id="vigil-response-target"
                value={targetId}
                onChange={(event) => setTargetId(event.target.value)}
                placeholder={spec?.targetLabel ?? 'Exact target ID'}
              />
            )}
          </div>
          <div className="ae-field">
            <label className="ae-field__label" htmlFor="vigil-response-reason">
              Reason
            </label>
            <input
              id="vigil-response-reason"
              value={reason}
              maxLength={500}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
          <button
            type="button"
            className="ae-button ae-button--sm"
            disabled={busy !== null}
            onClick={() => void requestResponse()}
          >
            {busy === 'response' ? 'Queueing…' : 'Queue response for approval'}
          </button>

          <h3 className="ae-section__title">Response history</h3>
          <div className="ae-vigil__stack">
            {incident.responses.length === 0 ? (
              <p className="ae-fineprint">No response has been requested for this incident.</p>
            ) : (
              incident.responses.map((response) => (
                <div key={response.id} className="ae-vigil-response">
                  <div className="ae-inline">
                    <StatusPill tone={stateTone(response.status)}>{response.status}</StatusPill>
                    <strong>{response.action}</strong>
                  </div>
                  <p className="ae-fineprint">
                    target {response.targetId} · job {response.jobId} · requested{' '}
                    {stamp(response.requestedAt)}
                  </p>
                  {response.jobStatus ? (
                    <p className="ae-fineprint">
                      Job state: {response.jobStatus} · approval{' '}
                      {response.approvalStatus ?? 'unknown'}
                    </p>
                  ) : null}
                  <Link href="/jobs" className="ae-link">
                    Open Job Centre for approval
                  </Link>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {notice ? <p className="ae-fineprint">{notice}</p> : null}
      {error ? <p className="ae-fineprint ae-fineprint--danger">{error}</p> : null}
    </section>
  );
}

export function VigilPanel({ initial }: { initial: VigilDashboard }) {
  const [dashboard, setDashboard] = useState(initial);
  const [tab, setTab] = useState<Tab>('overview');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<SecurityIncidentDetail | null>(null);
  const [eventPage, setEventPage] = useState<SecurityEventPage>({
    items: initial.events,
    total: initial.counts.events24h,
    offset: 0,
    limit: initial.events.length,
    truncated: false,
  });
  const [filters, setFilters] = useState({
    severity: '',
    category: '',
    sourceModule: '',
    outcome: '',
  });
  const [settings, setSettings] = useState(initial.settings);
  const [newIncident, setNewIncident] = useState({
    title: '',
    description: '',
    severity: 'medium' as SecuritySeverity,
  });

  function accept(next: VigilDashboard) {
    setDashboard(next);
    setSettings(next.settings);
    setEventPage({
      items: next.events,
      total: next.counts.events24h,
      offset: 0,
      limit: next.events.length,
      truncated: false,
    });
  }

  async function refresh() {
    const next = await api.get<VigilDashboard>('/api/vigil/status');
    accept(next);
    if (selected) {
      try {
        const detail = await api.get<{ incident: SecurityIncidentDetail }>(
          `/api/vigil/incidents/${selected.id}`,
        );
        setSelected(detail.incident);
      } catch {
        setSelected(null);
      }
    }
  }

  async function run(action: 'scan' | 'dependencies' | 'retention') {
    if (busy) return;
    setBusy(action);
    setNotice(null);
    setError(null);
    try {
      if (action === 'scan') {
        const result = await api.post<ScanResult>('/api/vigil/scan', {});
        setNotice(
          `Scan complete: ${result.alertsCreated} alert(s), ${result.incidentsCreated} new incident(s), ${result.alertsSuppressed} suppressed duplicate(s).`,
        );
      } else if (action === 'dependencies') {
        const result = await api.post<{ scan: DependencyScan }>('/api/vigil/dependencies', {});
        setNotice(
          result.scan.status === 'completed'
            ? `Dependency audit recorded ${result.scan.counts.total} vulnerability record(s).`
            : `Dependency audit failed: ${result.scan.errorDetail ?? 'unknown error'}.`,
        );
      } else {
        const result = await api.post<{ job: { id: string; status: string } }>(
          '/api/vigil/retention',
          {},
        );
        setNotice(
          `Retention cleanup queued as job ${result.job.id}. Approve it in the Job Centre before any evidence is removed.`,
        );
      }
      await refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The action failed.');
    } finally {
      setBusy(null);
    }
  }

  async function applyEventFilters() {
    const params = new URLSearchParams();
    if (filters.severity) params.set('severity', filters.severity);
    if (filters.category) params.set('category', filters.category);
    if (filters.sourceModule) params.set('sourceModule', filters.sourceModule);
    if (filters.outcome) params.set('outcome', filters.outcome);
    params.set('limit', '100');
    setBusy('events');
    setError(null);
    try {
      const page = await api.get<SecurityEventPage>(`/api/vigil/events?${params.toString()}`);
      setEventPage(page);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Event loading failed.');
    } finally {
      setBusy(null);
    }
  }

  async function openIncident(incident: SecurityIncident) {
    setBusy('incident');
    setError(null);
    try {
      const detail = await api.get<{ incident: SecurityIncidentDetail }>(
        `/api/vigil/incidents/${incident.id}`,
      );
      setSelected(detail.incident);
      setTab('incidents');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Incident loading failed.');
    } finally {
      setBusy(null);
    }
  }

  async function createIncident() {
    if (busy) return;
    if (newIncident.title.trim().length < 3 || newIncident.description.trim().length < 3) {
      setError('Provide a title and description of at least three characters.');
      return;
    }
    setBusy('create-incident');
    setError(null);
    setNotice(null);
    try {
      await api.post('/api/vigil/incidents', {
        title: newIncident.title,
        description: newIncident.description,
        severity: newIncident.severity,
      });
      setNewIncident({ title: '', description: '', severity: 'medium' });
      setNotice('Incident created.');
      await refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Incident creation failed.');
    } finally {
      setBusy(null);
    }
  }

  async function saveSettings() {
    if (busy) return;
    setBusy('settings');
    setError(null);
    setNotice(null);
    try {
      const result = await api.patch<{ settings: VigilSettings }>('/api/vigil/settings', settings);
      setSettings(result.settings);
      setNotice('VIGIL retention settings saved.');
      await refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Settings update failed.');
    } finally {
      setBusy(null);
    }
  }

  const controlsByCategory = new Map<string, typeof dashboard.posture.controls>();
  for (const control of dashboard.posture.controls) {
    const current = controlsByCategory.get(control.category) ?? [];
    current.push(control);
    controlsByCategory.set(control.category, current);
  }

  return (
    <>
      <PageHeader
        eyebrow="Owner security"
        title="VIGIL"
        aside={
          <StatusPill tone={postureTone(dashboard.posture.overallStatus)}>
            {dashboard.posture.overallStatus.replaceAll('_', ' ')}
          </StatusPill>
        }
      >
        Advanced security monitoring, permission governance, anomaly detection and incident
        management. VIGIL observes existing A E evidence and never fabricates provider or connection
        status.
      </PageHeader>

      <div className="ae-vigil__metrics">
        <Metric
          label="Events · 24h"
          value={dashboard.counts.events24h}
          note={`${dashboard.counts.highSeverityEvents24h} high or critical`}
        />
        <Metric
          label="Open incidents"
          value={dashboard.counts.openIncidents}
          note={`${dashboard.counts.criticalIncidents} critical · ${dashboard.counts.highIncidents} high`}
        />
        <Metric
          label="Active sessions"
          value={dashboard.counts.activeSessions}
          note={`${dashboard.counts.failedJobs24h} failed/blocked jobs · 24h`}
        />
        <Metric
          label="Dependency audit"
          value={dashboard.dependencies.latest?.counts.total ?? 'not run'}
          note={
            dashboard.dependencies.latest
              ? `${dashboard.dependencies.latest.counts.critical} critical · ${dashboard.dependencies.latest.counts.high} high`
              : 'Run npm audit from the Integrations tab'
          }
        />
      </div>

      <div className="ae-vigil__toolbar">
        <div className="ae-vigil__tabs" role="tablist" aria-label="VIGIL sections">
          {TABS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={tab === entry.id}
              aria-controls={`vigil-panel-${entry.id}`}
              className="ae-button ae-button--sm ae-button--quiet"
              onClick={() => setTab(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="ae-button ae-button--sm ae-button--primary"
          disabled={busy !== null}
          onClick={() => void run('scan')}
        >
          {busy === 'scan' ? 'Scanning…' : 'Run security scan'}
        </button>
      </div>

      {notice ? <p className="ae-fineprint">{notice}</p> : null}
      {error ? <p className="ae-fineprint ae-fineprint--danger">{error}</p> : null}

      {tab === 'overview' ? (
        <section
          id="vigil-panel-overview"
          role="tabpanel"
          className="ae-vigil__panel"
          aria-label="Security overview"
        >
          <div className="ae-card ae-vigil__posture">
            <div className="ae-vigil__posture-head">
              <div>
                <span className="ae-eyebrow">Security posture</span>
                <h2 className="ae-card__title">
                  {dashboard.posture.overallStatus === 'secure_verified'
                    ? 'Verified in the current runtime'
                    : dashboard.posture.overallStatus === 'blocked'
                      ? 'Blocked by the current configuration'
                      : 'Review required before this posture is considered verified'}
                </h2>
                <p className="ae-card__body">{dashboard.posture.scoreNote}</p>
              </div>
              <div className="ae-vigil__posture-counts">
                {(
                  [
                    'secure_verified',
                    'configured_unverified',
                    'warning',
                    'degraded',
                    'blocked',
                    'unknown',
                  ] as PostureStatus[]
                ).map((status) => (
                  <span key={status} className="ae-vigil__posture-count">
                    <StatusPill tone={postureTone(status)}>
                      {status.replaceAll('_', ' ')}
                    </StatusPill>
                    <strong>{dashboard.posture.counts[status]}</strong>
                  </span>
                ))}
              </div>
            </div>
            <p className="ae-fineprint">
              Generated {stamp(dashboard.posture.generatedAt)}. No security score is shown; a single
              weighted number would hide missing evidence.
            </p>
          </div>

          <div className="ae-vigil__control-groups">
            {[...controlsByCategory.entries()].map(([category, controls]) => (
              <section key={category} className="ae-card ae-card--flush">
                <div className="ae-vigil__card-head">
                  <h2 className="ae-card__title">{category.replaceAll('_', ' ')}</h2>
                  <span className="ae-fineprint">{controls.length} control(s)</span>
                </div>
                <div className="ae-rows">
                  {controls.map((control) => (
                    <div key={control.id} className="ae-row ae-vigil__control">
                      <span className="ae-row__label">
                        <span>{control.title}</span>
                        <span className="ae-fineprint">{control.id}</span>
                      </span>
                      <span className="ae-row__value ae-vigil__control-value">
                        <StatusPill tone={postureTone(control.status)}>
                          {control.status.replaceAll('_', ' ')}
                        </StatusPill>
                        <span className="ae-fineprint">{control.detail}</span>
                        {control.recommendation ? (
                          <span className="ae-fineprint">
                            Recommendation: {control.recommendation}
                          </span>
                        ) : null}
                        <details>
                          <summary>Evidence</summary>
                          <ul className="ae-vigil-list">
                            {control.evidence.map((entry) => (
                              <li key={entry}>{entry}</li>
                            ))}
                          </ul>
                        </details>
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>

          <section className="ae-card ae-card--flush">
            <div className="ae-vigil__card-head">
              <h2 className="ae-card__title">Owner sessions</h2>
              <span className="ae-fineprint">Server-side session inventory</span>
            </div>
            <div className="ae-rows">
              {dashboard.sessions.map((session) => (
                <div key={session.id} className="ae-row">
                  <span className="ae-row__label">
                    {session.authMethod.replaceAll('_', ' ')} · {session.role}
                    {session.current ? ' · current' : ''}
                  </span>
                  <span className="ae-row__value">
                    <span className="ae-row__value--mono">{session.id.slice(0, 12)}…</span>
                    <span className="ae-fineprint">
                      expires {stamp(session.expiresAt)} · last seen {stamp(session.lastSeenAt)}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </section>

          <p className="ae-fineprint">{dashboard.limitations.join(' ')}</p>
        </section>
      ) : null}

      {tab === 'incidents' ? (
        <section
          id="vigil-panel-incidents"
          role="tabpanel"
          className="ae-vigil__panel"
          aria-label="Incidents"
        >
          {selected ? (
            <IncidentDetail
              incident={selected}
              dashboard={dashboard}
              onClose={() => setSelected(null)}
              onUpdated={refresh}
            />
          ) : null}
          <div className="ae-vigil__two-col">
            <section className="ae-card ae-card--flush">
              <div className="ae-vigil__card-head">
                <h2 className="ae-card__title">Incident queue</h2>
                <span className="ae-fineprint">{dashboard.incidents.length} recent</span>
              </div>
              <div className="ae-rows">
                {dashboard.incidents.length === 0 ? (
                  <p className="ae-fineprint" style={{ padding: 'var(--ae-space-5)' }}>
                    No incident has been detected. Run a scan after enough security events exist.
                  </p>
                ) : (
                  dashboard.incidents.map((incident) => (
                    <button
                      key={incident.id}
                      type="button"
                      className="ae-vigil-incident"
                      onClick={() => void openIncident(incident)}
                    >
                      <span className="ae-vigil-incident__head">
                        <StatusPill tone={severityTone(incident.severity)}>
                          {incident.severity}
                        </StatusPill>
                        <span>{incident.title}</span>
                        <StatusPill tone={stateTone(incident.status)}>{incident.status}</StatusPill>
                      </span>
                      <span className="ae-fineprint">
                        {incident.detectionRuleId ?? 'manual'} · updated {stamp(incident.updatedAt)}{' '}
                        · {incident.sourceEventIds.length} source event(s)
                      </span>
                    </button>
                  ))
                )}
              </div>
            </section>

            <section className="ae-card">
              <h2 className="ae-card__title">Record an incident</h2>
              <p className="ae-card__body">
                Use this when the owner has evidence outside automatic detection. Manual incidents
                remain subject to the same evidence, approval and audit rules.
              </p>
              <div className="ae-field">
                <label className="ae-field__label" htmlFor="vigil-new-title">
                  Title
                </label>
                <input
                  id="vigil-new-title"
                  value={newIncident.title}
                  maxLength={200}
                  onChange={(event) =>
                    setNewIncident((current) => ({ ...current, title: event.target.value }))
                  }
                />
              </div>
              <div className="ae-field">
                <label className="ae-field__label" htmlFor="vigil-new-description">
                  Description
                </label>
                <textarea
                  id="vigil-new-description"
                  value={newIncident.description}
                  maxLength={2000}
                  rows={4}
                  onChange={(event) =>
                    setNewIncident((current) => ({
                      ...current,
                      description: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="ae-field">
                <label className="ae-field__label" htmlFor="vigil-new-severity">
                  Severity
                </label>
                <select
                  id="vigil-new-severity"
                  value={newIncident.severity}
                  onChange={(event) =>
                    setNewIncident((current) => ({
                      ...current,
                      severity: event.target.value as SecuritySeverity,
                    }))
                  }
                >
                  {(['info', 'low', 'medium', 'high', 'critical'] as SecuritySeverity[]).map(
                    (severity) => (
                      <option key={severity} value={severity}>
                        {severity}
                      </option>
                    ),
                  )}
                </select>
              </div>
              <button
                type="button"
                className="ae-button ae-button--sm"
                disabled={busy !== null}
                onClick={() => void createIncident()}
              >
                {busy === 'create-incident' ? 'Creating…' : 'Create incident'}
              </button>
            </section>
          </div>
          <AnomalyList anomalies={dashboard.anomalies} />
        </section>
      ) : null}

      {tab === 'events' ? (
        <section
          id="vigil-panel-events"
          role="tabpanel"
          className="ae-vigil__panel"
          aria-label="Security events"
        >
          <section className="ae-card ae-vigil__filters">
            <h2 className="ae-card__title">Event filters</h2>
            <div className="ae-vigil__filter-grid">
              <div className="ae-field">
                <label className="ae-field__label" htmlFor="vigil-filter-severity">
                  Severity
                </label>
                <select
                  id="vigil-filter-severity"
                  value={filters.severity}
                  onChange={(event) =>
                    setFilters((current) => ({ ...current, severity: event.target.value }))
                  }
                >
                  <option value="">Any severity</option>
                  {['info', 'low', 'medium', 'high', 'critical'].map((severity) => (
                    <option key={severity} value={severity}>
                      {severity}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ae-field">
                <label className="ae-field__label" htmlFor="vigil-filter-category">
                  Category
                </label>
                <select
                  id="vigil-filter-category"
                  value={filters.category}
                  onChange={(event) =>
                    setFilters((current) => ({ ...current, category: event.target.value }))
                  }
                >
                  <option value="">Any category</option>
                  {[
                    'authentication',
                    'session',
                    'authorization',
                    'permission',
                    'approval',
                    'job',
                    'integration',
                    'credential',
                    'skillforge',
                    'workspace',
                    'preview',
                    'rate_limit',
                    'api_security',
                    'administrative',
                    'configuration',
                    'system',
                  ].map((category) => (
                    <option key={category} value={category}>
                      {category.replaceAll('_', ' ')}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ae-field">
                <label className="ae-field__label" htmlFor="vigil-filter-source">
                  Source module
                </label>
                <input
                  id="vigil-filter-source"
                  value={filters.sourceModule}
                  maxLength={100}
                  onChange={(event) =>
                    setFilters((current) => ({ ...current, sourceModule: event.target.value }))
                  }
                />
              </div>
              <div className="ae-field">
                <label className="ae-field__label" htmlFor="vigil-filter-outcome">
                  Outcome
                </label>
                <select
                  id="vigil-filter-outcome"
                  value={filters.outcome}
                  onChange={(event) =>
                    setFilters((current) => ({ ...current, outcome: event.target.value }))
                  }
                >
                  <option value="">Any outcome</option>
                  {['success', 'failure', 'denied', 'info'].map((outcome) => (
                    <option key={outcome} value={outcome}>
                      {outcome}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="ae-inline ae-vigil__actions">
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--primary"
                disabled={busy !== null}
                onClick={() => void applyEventFilters()}
              >
                {busy === 'events' ? 'Loading…' : 'Apply filters'}
              </button>
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--quiet"
                onClick={() => {
                  setFilters({ severity: '', category: '', sourceModule: '', outcome: '' });
                  setEventPage({
                    items: dashboard.events,
                    total: dashboard.counts.events24h,
                    offset: 0,
                    limit: dashboard.events.length,
                    truncated: false,
                  });
                }}
              >
                Reset
              </button>
              <span className="ae-fineprint">
                Showing {eventPage.items.length} of {eventPage.total} matching event(s)
                {eventPage.truncated ? ' · source window capped at 2,000 rows' : ''}
              </span>
            </div>
          </section>

          <section className="ae-card ae-card--flush">
            <div className="ae-vigil__card-head">
              <h2 className="ae-card__title">Normalised security events</h2>
              <span className="ae-fineprint">Existing audit + Waterflow evidence only</span>
            </div>
            <div className="ae-vigil__events">
              {eventPage.items.length === 0 ? (
                <p className="ae-fineprint" style={{ padding: 'var(--ae-space-5)' }}>
                  No event matches these filters.
                </p>
              ) : (
                eventPage.items.map((event) => <EventRow key={event.id} event={event} />)
              )}
            </div>
          </section>
        </section>
      ) : null}

      {tab === 'permissions' ? (
        <section
          id="vigil-panel-permissions"
          role="tabpanel"
          className="ae-vigil__panel"
          aria-label="Permission governance"
        >
          <PermissionView permissions={dashboard.permissions} />
        </section>
      ) : null}

      {tab === 'integrations' ? (
        <section
          id="vigil-panel-integrations"
          role="tabpanel"
          className="ae-vigil__panel"
          aria-label="Integration security"
        >
          <section className="ae-card ae-card--flush">
            <div className="ae-vigil__card-head">
              <h2 className="ae-card__title">Provider oversight</h2>
              <span className="ae-fineprint">
                {dashboard.integrations.counts.verified} verified ·{' '}
                {dashboard.integrations.counts.degraded} degraded/revoked
              </span>
            </div>
            <div className="ae-rows">
              {dashboard.integrations.providers.map((provider) => (
                <ProviderRow key={provider.id} provider={provider} />
              ))}
            </div>
          </section>
          {dashboard.integrations.warnings.length > 0 ? (
            <div className="ae-card ae-vigil__warnings">
              <h2 className="ae-card__title">Integration warnings</h2>
              <ul className="ae-vigil-list">
                {dashboard.integrations.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <DependencyView
            dashboard={dashboard}
            busy={busy}
            onScan={() => void run('dependencies')}
          />
        </section>
      ) : null}

      {tab === 'settings' ? (
        <section
          id="vigil-panel-settings"
          role="tabpanel"
          className="ae-vigil__panel"
          aria-label="Retention settings"
        >
          <section className="ae-card">
            <h2 className="ae-card__title">Retention and monitoring</h2>
            <p className="ae-card__body">
              Retention removes only unreferenced VIGIL-owned event rows, dismissed anomalies and
              old dependency scans. Incidents and every evidence reference attached to an incident
              are preserved. Cleanup itself requires owner approval in the Job Centre.
            </p>
            <div className="ae-vigil__filter-grid">
              <div className="ae-field">
                <label className="ae-field__label" htmlFor="vigil-retention-events">
                  Security event retention · days
                </label>
                <input
                  id="vigil-retention-events"
                  type="number"
                  min={1}
                  max={3650}
                  value={settings.eventRetentionDays}
                  onChange={(event) =>
                    setSettings((current) => ({
                      ...current,
                      eventRetentionDays: Number(event.target.value),
                    }))
                  }
                />
              </div>
              <div className="ae-field">
                <label className="ae-field__label" htmlFor="vigil-retention-anomalies">
                  Anomaly retention · days
                </label>
                <input
                  id="vigil-retention-anomalies"
                  type="number"
                  min={1}
                  max={3650}
                  value={settings.anomalyRetentionDays}
                  onChange={(event) =>
                    setSettings((current) => ({
                      ...current,
                      anomalyRetentionDays: Number(event.target.value),
                    }))
                  }
                />
              </div>
              <div className="ae-field">
                <label className="ae-field__label" htmlFor="vigil-retention-dependencies">
                  Dependency scan retention · days
                </label>
                <input
                  id="vigil-retention-dependencies"
                  type="number"
                  min={1}
                  max={3650}
                  value={settings.dependencyRetentionDays}
                  onChange={(event) =>
                    setSettings((current) => ({
                      ...current,
                      dependencyRetentionDays: Number(event.target.value),
                    }))
                  }
                />
              </div>
              <div className="ae-field">
                <label className="ae-field__label" htmlFor="vigil-dedupe">
                  Notification dedupe · minutes
                </label>
                <input
                  id="vigil-dedupe"
                  type="number"
                  min={1}
                  max={10080}
                  value={settings.notificationDedupeMinutes}
                  onChange={(event) =>
                    setSettings((current) => ({
                      ...current,
                      notificationDedupeMinutes: Number(event.target.value),
                    }))
                  }
                />
              </div>
            </div>
            <label className="ae-vigil__checkbox">
              <input
                type="checkbox"
                checked={settings.monitoringEnabled}
                onChange={(event) =>
                  setSettings((current) => ({
                    ...current,
                    monitoringEnabled: event.target.checked,
                  }))
                }
              />
              <span>Security scans are enabled</span>
            </label>
            <p className="ae-fineprint">Last saved {stamp(settings.updatedAt)}.</p>
            <div className="ae-inline ae-vigil__actions">
              <button
                type="button"
                className="ae-button ae-button--sm ae-button--primary"
                disabled={busy !== null}
                onClick={() => void saveSettings()}
              >
                {busy === 'settings' ? 'Saving…' : 'Save settings'}
              </button>
              <button
                type="button"
                className="ae-button ae-button--sm"
                disabled={busy !== null}
                onClick={() => void run('retention')}
              >
                {busy === 'retention' ? 'Queueing…' : 'Queue retention cleanup'}
              </button>
            </div>
          </section>
          <p className="ae-fineprint">{dashboard.limitations.join(' ')}</p>
        </section>
      ) : null}
    </>
  );
}

function AnomalyList({ anomalies }: { anomalies: SecurityAnomaly[] }) {
  return (
    <section className="ae-card ae-card--flush">
      <div className="ae-vigil__card-head">
        <h2 className="ae-card__title">Open anomaly detections</h2>
        <span className="ae-fineprint">{anomalies.length} open</span>
      </div>
      <div className="ae-rows">
        {anomalies.length === 0 ? (
          <p className="ae-fineprint" style={{ padding: 'var(--ae-space-5)' }}>
            No open anomaly. A single failed request is never reported as an attack.
          </p>
        ) : (
          anomalies.map((anomaly) => (
            <div key={anomaly.id} className="ae-row">
              <span className="ae-row__label">
                <span>{anomaly.ruleId}</span>
                <span className="ae-fineprint">{anomaly.affectedResource}</span>
              </span>
              <span className="ae-row__value">
                <StatusPill tone={severityTone(anomaly.severity)}>{anomaly.severity}</StatusPill>
                <span className="ae-fineprint">
                  {anomaly.observedCount}/{anomaly.threshold} observations · confidence{' '}
                  {anomaly.confidence.toFixed(2)} · {stamp(anomaly.detectedAt)}
                </span>
                <span className="ae-fineprint">
                  {short(anomaly.falsePositiveConsiderations, 220)}
                </span>
              </span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

function PermissionView({ permissions }: { permissions: PermissionInventory }) {
  return (
    <>
      {permissions.warnings.length > 0 ? (
        <section className="ae-card">
          <h2 className="ae-card__title">Permission warnings</h2>
          <div className="ae-vigil__stack">
            {permissions.warnings.map((warning) => (
              <div key={warning.id} className="ae-vigil__warning">
                <div className="ae-inline">
                  <StatusPill tone={severityTone(warning.severity)}>{warning.severity}</StatusPill>
                  <strong>{warning.title}</strong>
                </div>
                <p className="ae-fineprint">{warning.detail}</p>
                <p className="ae-fineprint">Recommendation: {warning.recommendation}</p>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="ae-card ae-card--flush">
        <div className="ae-vigil__card-head">
          <h2 className="ae-card__title">Role access</h2>
          <span className="ae-fineprint">
            VIGIL requires the owner subject; roles do not substitute
          </span>
        </div>
        <div className="ae-rows">
          {permissions.roles.map((role) => (
            <div key={role.role} className="ae-row">
              <span className="ae-row__label">{role.role}</span>
              <span className="ae-row__value">
                <span>{role.access}</span>
                <span className="ae-fineprint">
                  {role.subjects} subject(s) · {role.evidence}
                </span>
              </span>
            </div>
          ))}
        </div>
      </section>

      <div className="ae-vigil__two-col">
        <section className="ae-card ae-card--flush">
          <div className="ae-vigil__card-head">
            <h2 className="ae-card__title">Capability permissions</h2>
            <span className="ae-fineprint">Derived from the capability registry</span>
          </div>
          <div className="ae-rows">
            {permissions.capabilities.map((group) => (
              <div key={group.permission} className="ae-row">
                <span className="ae-row__label">{group.permission}</span>
                <span className="ae-row__value">
                  <span>{group.count} capability(s)</span>
                  <details>
                    <summary>Show capabilities</summary>
                    <ul className="ae-vigil-list">
                      {group.items.map((capability) => (
                        <li key={capability.id}>
                          {capability.name} · {capability.module} · {capability.status}
                          {capability.risk ? ` · ${capability.risk} risk` : ''}
                          {capability.approvalPolicy
                            ? ` · approval ${capability.approvalPolicy}`
                            : ''}
                        </li>
                      ))}
                    </ul>
                  </details>
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="ae-card ae-card--flush">
          <div className="ae-vigil__card-head">
            <h2 className="ae-card__title">Job permissions</h2>
            <span className="ae-fineprint">Derived from registered job types</span>
          </div>
          <div className="ae-rows">
            {permissions.jobs.map((group) => (
              <div key={group.permission} className="ae-row">
                <span className="ae-row__label">{group.permission}</span>
                <span className="ae-row__value">
                  {group.jobTypes.length} job type(s) · {group.approvalRequired} require approval
                  <details>
                    <summary>Show job types</summary>
                    <ul className="ae-vigil-list">
                      {group.jobTypes.map((jobType) => (
                        <li key={jobType}>{jobType}</li>
                      ))}
                    </ul>
                  </details>
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="ae-card ae-card--flush">
        <div className="ae-vigil__card-head">
          <h2 className="ae-card__title">Skill permissions</h2>
          <span className="ae-fineprint">
            Active skills must remain inside executable permissions
          </span>
        </div>
        <div className="ae-rows">
          {permissions.skills.length === 0 ? (
            <p className="ae-fineprint" style={{ padding: 'var(--ae-space-5)' }}>
              No Skillforge skill is installed.
            </p>
          ) : (
            permissions.skills.map((skill) => (
              <div key={skill.skillId} className="ae-row">
                <span className="ae-row__label">
                  {skill.name}
                  <span className="ae-fineprint">
                    {skill.skillId} · v{skill.activeVersion ?? '—'}
                  </span>
                </span>
                <span className="ae-row__value">
                  <span className="ae-inline">
                    <StatusPill tone={stateTone(skill.lifecycleStatus)}>
                      {skill.lifecycleStatus}
                    </StatusPill>
                    <span className="ae-fineprint">
                      {skill.permissions.join(', ') || 'no permissions'} ·{' '}
                      {skill.runnable ? 'runnable' : 'not runnable'}
                    </span>
                  </span>
                </span>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="ae-card ae-card--flush">
        <div className="ae-vigil__card-head">
          <h2 className="ae-card__title">Permission change history</h2>
          <span className="ae-fineprint">Owner changes and skill version permission diffs</span>
        </div>
        <div className="ae-rows">
          {permissions.changes.length === 0 ? (
            <p className="ae-fineprint" style={{ padding: 'var(--ae-space-5)' }}>
              No permission change evidence is recorded in the retention window.
            </p>
          ) : (
            permissions.changes.map((change) => (
              <div key={change.eventId} className="ae-row">
                <span className="ae-row__label">
                  {change.title}
                  <span className="ae-fineprint">{stamp(change.occurredAt)}</span>
                </span>
                <span className="ae-row__value">
                  <span>{short(change.detail, 240)}</span>
                  <span className="ae-fineprint">actor {change.actor}</span>
                </span>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="ae-card ae-card--flush">
        <div className="ae-vigil__card-head">
          <h2 className="ae-card__title">Sensitive operations</h2>
          <span className="ae-fineprint">
            Approval policies are declared by their owning module
          </span>
        </div>
        <div className="ae-rows">
          {permissions.sensitiveOperations.slice(0, 40).map((operation) => (
            <div key={`${operation.module}:${operation.id}`} className="ae-row">
              <span className="ae-row__label">{operation.name}</span>
              <span className="ae-row__value">
                <span className="ae-fineprint">
                  {operation.module} · risk {operation.risk} · approval {operation.approvalPolicy}
                </span>
                <span className="ae-fineprint">{short(operation.detail, 180)}</span>
              </span>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

function ProviderRow({ provider }: { provider: IntegrationSecurityProvider }) {
  return (
    <div className="ae-row ae-vigil__provider">
      <span className="ae-row__label">
        <span>{provider.name}</span>
        <span className="ae-fineprint">
          {provider.kind} · {provider.id}
        </span>
      </span>
      <span className="ae-row__value ae-vigil__provider-value">
        <StatusPill tone={stateTone(provider.state)}>
          {provider.state.replaceAll('_', ' ')}
        </StatusPill>
        <span className="ae-fineprint">{provider.detail}</span>
        <span className="ae-fineprint">
          configured {provider.configured ? 'yes' : 'no'} · connected{' '}
          {provider.connected ? 'yes' : 'no'} · verified {provider.verified ? 'yes' : 'no'} ·
          encrypted at rest {provider.encryptedAtRest ? 'yes' : 'no'}
        </span>
        {provider.missingScopes.length > 0 ? (
          <span className="ae-fineprint">Missing scopes: {provider.missingScopes.join(', ')}</span>
        ) : null}
        {provider.lastVerifiedAt ? (
          <span className="ae-fineprint">last verified {stamp(provider.lastVerifiedAt)}</span>
        ) : null}
        {provider.limitations.length > 0 ? (
          <details>
            <summary>Limitations</summary>
            <ul className="ae-vigil-list">
              {provider.limitations.map((entry) => (
                <li key={entry}>{entry}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </span>
    </div>
  );
}

function DependencyView({
  dashboard,
  busy,
  onScan,
}: {
  dashboard: VigilDashboard;
  busy: string | null;
  onScan: () => void;
}) {
  const latest = dashboard.dependencies.latest;
  return (
    <section className="ae-card">
      <div className="ae-vigil__card-head">
        <div>
          <h2 className="ae-card__title">Dependency vulnerability audit</h2>
          <p className="ae-card__body">
            npm audit only. VIGIL records evidence and never upgrades, reinstalls or remediates a
            dependency automatically.
          </p>
        </div>
        <button
          type="button"
          className="ae-button ae-button--sm"
          disabled={busy !== null}
          onClick={onScan}
        >
          {busy === 'dependencies' ? 'Auditing…' : 'Run npm audit'}
        </button>
      </div>
      {latest ? (
        <>
          <div className="ae-vigil__pills">
            <StatusPill
              tone={
                latest.status === 'failed'
                  ? 'danger'
                  : latest.counts.critical > 0
                    ? 'danger'
                    : latest.counts.high > 0
                      ? 'warning'
                      : 'positive'
              }
            >
              {latest.status}
            </StatusPill>
            <span className="ae-fineprint">
              {latest.counts.critical} critical · {latest.counts.high} high ·{' '}
              {latest.counts.moderate} moderate · {latest.counts.low} low
            </span>
            <span className="ae-fineprint">
              scanned {stamp(latest.scannedAt)} · {latest.advisorySource} · lockfile{' '}
              {latest.lockfileHash?.slice(0, 12) ?? 'unknown'}
            </span>
          </div>
          {latest.status === 'failed' ? (
            <p className="ae-fineprint ae-fineprint--danger">
              {latest.errorCode}: {latest.errorDetail}
            </p>
          ) : null}
          {latest.newVulnerabilityKeys.length > 0 ? (
            <p className="ae-fineprint">
              {latest.newVulnerabilityKeys.length} new vulnerability record(s) since the previous
              audit.
            </p>
          ) : null}
          {latest.vulnerabilities.length > 0 ? (
            <details>
              <summary>Vulnerability evidence</summary>
              <div className="ae-vigil__vulnerabilities">
                {latest.vulnerabilities.map((vulnerability) => (
                  <div key={`${vulnerability.packageName}:${vulnerability.range}`}>
                    <span className="ae-inline">
                      <StatusPill tone={severityTone(vulnerability.severity)}>
                        {vulnerability.severity}
                      </StatusPill>
                      <strong>{vulnerability.packageName}</strong>
                      <span className="ae-fineprint">
                        {vulnerability.range} · {vulnerability.direct ? 'direct' : 'transitive'} ·
                        fix {vulnerability.fixAvailable ? 'available' : 'not available'}
                      </span>
                    </span>
                    {vulnerability.advisory ? (
                      <p className="ae-fineprint">{vulnerability.advisory}</p>
                    ) : null}
                    {vulnerability.url ? (
                      <a
                        className="ae-link"
                        href={vulnerability.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Advisory
                      </a>
                    ) : null}
                  </div>
                ))}
              </div>
            </details>
          ) : null}
        </>
      ) : (
        <p className="ae-fineprint">
          No dependency audit is recorded. Run npm audit explicitly; absence is not a clean result.
        </p>
      )}
    </section>
  );
}
