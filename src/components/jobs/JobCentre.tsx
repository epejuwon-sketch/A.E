'use client';

import { useCallback, useEffect, useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { api, ApiError } from '@/lib/client/api';
import type {
  BackgroundRuntimeStatus,
  JobDetail,
  JobListResult,
  JobStatus,
  JobSystemStatus,
  RegisteredJobTypeSummary,
} from '@/lib/modules/jobs';

import { formatDateTime, jobTone, label } from './format';
import { NotificationCentre } from './NotificationCentre';
import { ScheduleManager } from './ScheduleManager';

type Tab = 'jobs' | 'schedules' | 'notifications';
type JobsResponse = JobListResult & { requestId: string };
type StatusResponse = {
  status: JobSystemStatus;
  runtime: BackgroundRuntimeStatus;
  requestId: string;
};
type TypesResponse = { types: RegisteredJobTypeSummary[]; requestId: string };
type JobResponse = { job: JobDetail; requestId: string };
type TickResponse = {
  result: {
    jobsQueued: number;
    jobsExecuted: number;
    jobsCompleted: number;
    jobsFailed: number;
    jobsRetried: number;
    waterflowDelivered: number;
    missedSchedules: number;
    errors: string[];
  };
  requestId: string;
};

const STATUS_FILTERS: Array<JobStatus | 'all'> = [
  'all',
  'queued',
  'running',
  'retry_waiting',
  'awaiting_approval',
  'paused',
  'completed',
  'failed',
  'cancelled',
  'expired',
  'blocked',
];

export function JobCentre({
  initialTab = 'jobs',
  initialJobId,
}: {
  initialTab?: Tab;
  initialJobId?: string;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [jobs, setJobs] = useState<JobsResponse | null>(null);
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [types, setTypes] = useState<RegisteredJobTypeSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState<JobStatus | 'all'>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<JobDetail | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [jobResult, statusResult, typeResult] = await Promise.all([
        api.get<JobsResponse>(
          `/api/jobs?limit=50${statusFilter === 'all' ? '' : `&status=${statusFilter}`}${
            query.trim() ? `&q=${encodeURIComponent(query.trim())}` : ''
          }`,
        ),
        api.get<StatusResponse>('/api/jobs/status'),
        api.get<TypesResponse>('/api/jobs/types'),
      ]);
      setJobs(jobResult);
      setStatus(statusResult);
      setTypes(typeResult.types);
      setError(null);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Job data could not be loaded.');
    }
  }, [query, statusFilter]);

  useEffect(() => {
    queueMicrotask(() => {
      void load();
    });
  }, [load]);

  useEffect(() => {
    queueMicrotask(() => {
      if (typeof window !== 'undefined') {
        const hash = window.location.hash.replace('#', '');
        if (hash === 'schedules' || hash === 'notifications') setTab(hash);
      }
      if (initialJobId) void openJob(initialJobId);
    });
    // The initial job id is intentionally read once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 30_000);
    return () => clearInterval(timer);
  }, [load]);

  async function openJob(jobId: string): Promise<void> {
    setSelectedId(jobId);
    setSelected(null);
    try {
      const result = await api.get<JobResponse>(`/api/jobs/${jobId}`);
      setSelected(result.job);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Job details could not be loaded.');
    }
  }

  async function act(jobId: string, action: string, reason?: string): Promise<void> {
    setBusy(`${jobId}:${action}`);
    setError(null);
    try {
      await api.post(`/api/jobs/${jobId}/actions`, { action, reason: reason ?? null });
      await load();
      if (selectedId === jobId) await openJob(jobId);
      setNotice(`Job action "${label(action)}" completed.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The job action failed.');
    } finally {
      setBusy(null);
    }
  }

  async function tick(): Promise<void> {
    setBusy('tick');
    setError(null);
    try {
      const response = await api.post<TickResponse>('/api/jobs/tick');
      const result = response.result;
      setNotice(
        `Tick completed: ${result.jobsQueued} queued, ${result.jobsExecuted} executed, ${result.jobsCompleted} completed, ${result.jobsFailed} failed, ${result.jobsRetried} retrying.`,
      );
      await load();
      if (selectedId) await openJob(selectedId);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The job tick failed.');
    } finally {
      setBusy(null);
    }
  }

  const counts = jobs?.counts ?? {};

  return (
    <section className="ae-jobs" aria-labelledby="jobs-title">
      <div className="ae-jobs__toolbar">
        <div className="ae-jobs__tabs" role="tablist" aria-label="Job centre sections">
          {(['jobs', 'schedules', 'notifications'] as Tab[]).map((entry) => (
            <button
              key={entry}
              type="button"
              role="tab"
              aria-selected={tab === entry}
              className="ae-jobs__tab"
              onClick={() => setTab(entry)}
            >
              {label(entry)}
              {entry === 'jobs' && status ? ` ${status.status.storage.jobs}` : ''}
              {entry === 'notifications' && status?.status.notifications.unread
                ? ` ${status.status.notifications.unread}`
                : ''}
            </button>
          ))}
        </div>
        <div className="ae-jobs__runtime">
          <StatusPill
            tone={status?.runtime.state === 'running' ? 'positive' : 'warning'}
            title={status?.runtime.lastError ?? undefined}
          >
            {status?.runtime.state === 'running' ? 'Worker running' : 'Worker not continuous'}
          </StatusPill>
          <button
            type="button"
            className="ae-button ae-button--quiet"
            onClick={() => void tick()}
            disabled={busy === 'tick'}
          >
            {busy === 'tick' ? 'Running…' : 'Run tick now'}
          </button>
        </div>
      </div>

      {status ? (
        <div className="ae-jobs__summary" aria-label="Job system summary">
          <span>{status.status.storage.due} due</span>
          <span>{status.status.storage.running} running</span>
          <span>{status.status.storage.awaitingApproval} awaiting approval</span>
          <span>{status.status.storage.failed} failed</span>
          <span>{status.status.waterflow.pending} Waterflow pending</span>
          <span>{status.status.notifications.unread} unread</span>
        </div>
      ) : null}

      {error ? (
        <p className="ae-form__error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="ae-fineprint" role="status">
          {notice}
        </p>
      ) : null}

      {tab === 'jobs' ? (
        <div className="ae-jobs__panel">
          <div className="ae-jobs__filters">
            <label className="ae-field">
              <span>Status</span>
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as JobStatus | 'all')}
              >
                {STATUS_FILTERS.map((entry) => (
                  <option key={entry} value={entry}>
                    {entry === 'all' ? 'All statuses' : label(entry)}
                    {entry !== 'all' && counts[entry] ? ` (${counts[entry]})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="ae-field ae-field--grow">
              <span>Search</span>
              <input
                type="search"
                value={query}
                placeholder="Search job titles"
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          </div>

          {jobs?.items.length ? (
            <div className="ae-jobs__list">
              {jobs.items.map((job) => (
                <article className="ae-job" key={job.id}>
                  <button
                    type="button"
                    className="ae-job__head"
                    onClick={() => void openJob(job.id)}
                    aria-expanded={selectedId === job.id}
                  >
                    <span className="ae-job__title">{job.title}</span>
                    <span className="ae-job__meta">
                      {job.jobType} · scheduled {formatDateTime(job.scheduledFor)} · attempt{' '}
                      {job.attemptCount}/{job.maxRetries + 1}
                    </span>
                  </button>
                  <div className="ae-job__side">
                    <StatusPill tone={jobTone(job.status)}>{label(job.status)}</StatusPill>
                  </div>
                  <div className="ae-job__actions">
                    {job.status === 'awaiting_approval' ? (
                      <>
                        <button
                          type="button"
                          className="ae-button ae-button--primary"
                          disabled={busy === `${job.id}:approve`}
                          onClick={() => void act(job.id, 'approve')}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="ae-button ae-button--quiet"
                          disabled={busy === `${job.id}:reject`}
                          onClick={() => void act(job.id, 'reject', 'Rejected in Job Centre')}
                        >
                          Reject
                        </button>
                      </>
                    ) : null}
                    {['queued', 'retry_waiting', 'awaiting_approval'].includes(job.status) ? (
                      <button
                        type="button"
                        className="ae-button ae-button--quiet"
                        disabled={busy === `${job.id}:pause`}
                        onClick={() => void act(job.id, 'pause')}
                      >
                        Pause
                      </button>
                    ) : null}
                    {job.status === 'paused' ? (
                      <button
                        type="button"
                        className="ae-button ae-button--quiet"
                        disabled={busy === `${job.id}:resume`}
                        onClick={() => void act(job.id, 'resume')}
                      >
                        Resume
                      </button>
                    ) : null}
                    {['failed', 'expired', 'blocked'].includes(job.status) ? (
                      <button
                        type="button"
                        className="ae-button ae-button--quiet"
                        disabled={busy === `${job.id}:retry`}
                        onClick={() => void act(job.id, 'retry')}
                      >
                        Retry
                      </button>
                    ) : null}
                    {!['completed', 'failed', 'cancelled', 'expired'].includes(job.status) ? (
                      <button
                        type="button"
                        className="ae-button ae-button--quiet"
                        disabled={busy === `${job.id}:cancel`}
                        onClick={() => void act(job.id, 'cancel')}
                      >
                        Cancel
                      </button>
                    ) : null}
                  </div>
                  {job.lastErrorDetail ? (
                    <p className="ae-job__error" role="note">
                      {job.lastErrorDetail}
                    </p>
                  ) : null}
                  {selectedId === job.id ? (
                    <div className="ae-job__detail">
                      {selected ? (
                        <>
                          <p className="ae-card__body">{selected.description}</p>
                          <dl className="ae-job__facts">
                            <div>
                              <dt>Type</dt>
                              <dd>{selected.jobType}</dd>
                            </div>
                            <div>
                              <dt>Priority</dt>
                              <dd>{selected.priority}</dd>
                            </div>
                            <div>
                              <dt>Timeout</dt>
                              <dd>{selected.timeoutMs} ms</dd>
                            </div>
                            <div>
                              <dt>Approval</dt>
                              <dd>{label(selected.approvalStatus)}</dd>
                            </div>
                            <div>
                              <dt>Result</dt>
                              <dd>{selected.resultSummary ?? 'No confirmed result.'}</dd>
                            </div>
                          </dl>
                          {selected.events.length ? (
                            <div className="ae-job__events">
                              <h3 className="ae-card__title">Execution history</h3>
                              {selected.events.map((event) => (
                                <div className="ae-job__event" key={event.id}>
                                  <span>{label(event.eventType)}</span>
                                  <span className="ae-fineprint">
                                    {formatDateTime(event.createdAt)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : null}
                          {selected.waterflow.length ? (
                            <div className="ae-job__events">
                              <h3 className="ae-card__title">Waterflow events</h3>
                              {selected.waterflow.map((event) => (
                                <div className="ae-job__event" key={event.eventId}>
                                  <span>{event.topic}</span>
                                  <span className="ae-fineprint">{event.status}</span>
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </>
                      ) : (
                        <p className="ae-fineprint">Loading job detail…</p>
                      )}
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          ) : (
            <div className="ae-card">
              <h2 className="ae-card__title">No jobs match this view</h2>
              <p className="ae-card__body">
                Jobs appear here after an owner-created job or a schedule queues one. Nothing is
                simulated.
              </p>
            </div>
          )}
        </div>
      ) : null}

      {tab === 'schedules' ? <ScheduleManager types={types} onChanged={() => void load()} /> : null}
      {tab === 'notifications' ? <NotificationCentre onChanged={() => void load()} /> : null}
    </section>
  );
}
