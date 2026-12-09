/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous. */
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';

import type {
  JobEvent,
  JobEventInput,
  JobOutboxEvent,
  JobOutboxInput,
  JobRecord,
  JobSchedule,
  JobScheduleRun,
  JobStatus,
  JobUpdatePatch,
  JobWorkerState,
  ScheduleRunStatus,
  ScheduleStatus,
} from './types';

export interface NewJobRecord {
  id: string;
  jobType: string;
  title: string;
  description: string;
  payload: Record<string, unknown>;
  status: JobStatus;
  priority: number;
  scheduledFor: string;
  availableAt: string;
  expiresAt: string | null;
  maxRetries: number;
  timeoutMs: number;
  conversationId: string | null;
  projectId: string | null;
  requiredPermissions: string[];
  dependsOn: string[];
  approvalRequired: boolean;
  approvalStatus: JobRecord['approvalStatus'];
  approvalHash: string | null;
  approvalRequestedAt: string | null;
  approvalExpiresAt: string | null;
  idempotencyKey: string | null;
  scheduleId: string | null;
  notifyOn: JobRecord['notifyOn'];
  createdAt: string;
}

export interface NewScheduleRecord {
  id: string;
  jobType: string;
  title: string;
  description: string;
  payload: Record<string, unknown>;
  scheduleKind: JobSchedule['scheduleKind'];
  intervalMinutes: number | null;
  timeOfDay: string | null;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  timezone: string;
  startAt: string;
  endAt: string | null;
  nextRunAt: string | null;
  missedPolicy: JobSchedule['missedPolicy'];
  priority: number;
  maxRetries: number;
  timeoutMs: number;
  approvalRequired: boolean;
  notifyOn: JobSchedule['notifyOn'];
  createdAt: string;
}

export interface JobRepository {
  createJob(
    ownerId: string,
    input: NewJobRecord,
  ): Promise<{ job: JobRecord; deduplicated: boolean }>;
  getJob(ownerId: string, id: string): Promise<JobRecord | null>;
  listJobs(
    ownerId: string,
    filters?: {
      status?: JobStatus | null;
      jobType?: string | null;
      query?: string;
      limit?: number;
      offset?: number;
    },
  ): Promise<{ items: JobRecord[]; total: number; counts: Partial<Record<JobStatus, number>> }>;
  claimNext(now: string, workerId: string, leaseMs: number): Promise<JobRecord | null>;
  listAwaitingApprovalsDue(now: string, limit?: number): Promise<JobRecord[]>;
  expireStaleJobs(now: string, limit?: number): Promise<JobRecord[]>;
  blockJobsWithFailedDependencies(limit?: number): Promise<JobRecord[]>;
  transition(
    ownerId: string,
    id: string,
    patch: JobUpdatePatch,
    event?: JobEventInput,
    outbox?: JobOutboxInput,
  ): Promise<JobRecord | null>;
  appendEvent(ownerId: string, jobId: string, event: JobEventInput): Promise<JobEvent>;
  listEvents(ownerId: string, jobId: string, limit?: number): Promise<JobEvent[]>;
  listOutbox(ownerId: string, jobId: string, limit?: number): Promise<JobOutboxEvent[]>;
  recoverInterrupted(now: string): Promise<JobRecord[]>;
  createSchedule(ownerId: string, input: NewScheduleRecord): Promise<JobSchedule>;
  getSchedule(ownerId: string, id: string): Promise<JobSchedule | null>;
  listSchedules(ownerId: string, status?: ScheduleStatus | null): Promise<JobSchedule[]>;
  updateSchedule(
    ownerId: string,
    id: string,
    patch: Partial<NewScheduleRecord> & {
      status?: ScheduleStatus;
      lastRunAt?: string | null;
      lastErrorCode?: string | null;
      lastErrorDetail?: string | null;
    },
  ): Promise<JobSchedule | null>;
  dueSchedules(now: string, limit: number): Promise<JobSchedule[]>;
  createScheduleRun(
    ownerId: string,
    input: {
      id: string;
      scheduleId: string;
      scheduledFor: string;
      status: ScheduleRunStatus;
      jobId?: string | null;
      detail?: string | null;
      createdAt: string;
    },
  ): Promise<{ run: JobScheduleRun; created: boolean }>;
  updateScheduleRun(
    ownerId: string,
    id: string,
    patch: { status?: ScheduleRunStatus; jobId?: string | null; detail?: string | null },
  ): Promise<JobScheduleRun | null>;
  listScheduleRuns(ownerId: string, scheduleId: string, limit?: number): Promise<JobScheduleRun[]>;
  getWorkerState(): Promise<JobWorkerState>;
  updateWorkerState(patch: Partial<Omit<JobWorkerState, 'updatedAt'>>): Promise<JobWorkerState>;
  describe(ownerId: string): Promise<{
    state: 'ready' | 'error';
    detail: string;
    jobs: number;
    due: number;
    running: number;
    failed: number;
    awaitingApproval: number;
    schedulesTotal: number;
    schedulesActive: number;
    schedulesDue: number;
    schedulesPaused: number;
  }>;
  prune(ownerId: string, before: string): Promise<number>;
}

interface JobRow {
  id: string;
  owner_id: string;
  job_type: string;
  title: string;
  description: string;
  payload_json: string;
  status: JobStatus;
  priority: number;
  scheduled_for: string;
  available_at: string;
  expires_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  failed_at: string | null;
  cancelled_at: string | null;
  paused_at: string | null;
  paused_from_status: JobStatus | null;
  attempt_count: number;
  max_retries: number;
  timeout_ms: number;
  last_error_code: string | null;
  last_error_detail: string | null;
  result_summary: string | null;
  result_json: string | null;
  conversation_id: string | null;
  project_id: string | null;
  required_permissions_json: string;
  depends_on_json: string;
  approval_required: number;
  approval_status: JobRecord['approvalStatus'];
  approval_hash: string | null;
  approval_requested_at: string | null;
  approval_decided_at: string | null;
  approval_expires_at: string | null;
  approval_reason: string | null;
  idempotency_key: string | null;
  schedule_id: string | null;
  notify_on: JobRecord['notifyOn'];
  lease_expires_at: string | null;
  worker_id: string | null;
  cancel_requested: number;
  dead_lettered: number;
  created_at: string;
  updated_at: string;
}

interface ScheduleRow {
  id: string;
  owner_id: string;
  job_type: string;
  title: string;
  description: string;
  payload_json: string;
  schedule_kind: JobSchedule['scheduleKind'];
  interval_minutes: number | null;
  time_of_day: string | null;
  day_of_week: number | null;
  day_of_month: number | null;
  timezone: string;
  start_at: string;
  end_at: string | null;
  next_run_at: string | null;
  last_run_at: string | null;
  status: ScheduleStatus;
  missed_policy: JobSchedule['missedPolicy'];
  priority: number;
  max_retries: number;
  timeout_ms: number;
  approval_required: number;
  notify_on: JobSchedule['notifyOn'];
  last_error_code: string | null;
  last_error_detail: string | null;
  created_at: string;
  updated_at: string;
}

interface RunRow {
  id: string;
  owner_id: string;
  schedule_id: string;
  scheduled_for: string;
  status: ScheduleRunStatus;
  job_id: string | null;
  detail: string | null;
  created_at: string;
  updated_at: string;
}
interface EventRow {
  id: string;
  owner_id: string;
  job_id: string;
  event_type: string;
  detail_json: string;
  created_at: string;
}
interface OutboxRow {
  event_id: string;
  topic: string;
  source: string;
  occurred_at: string;
  payload_json: string;
  status: string;
  attempt_count: number;
  delivered_at: string | null;
  last_error: string | null;
}

function parseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function toJob(row: JobRow): JobRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    jobType: row.job_type,
    title: row.title,
    description: row.description,
    payload: parseJson(row.payload_json, {}),
    status: row.status,
    priority: Number(row.priority),
    scheduledFor: row.scheduled_for,
    availableAt: row.available_at,
    expiresAt: row.expires_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    failedAt: row.failed_at,
    cancelledAt: row.cancelled_at,
    pausedAt: row.paused_at,
    pausedFromStatus: row.paused_from_status,
    attemptCount: Number(row.attempt_count),
    maxRetries: Number(row.max_retries),
    timeoutMs: Number(row.timeout_ms),
    lastErrorCode: row.last_error_code,
    lastErrorDetail: row.last_error_detail,
    resultSummary: row.result_summary,
    result: row.result_json === null ? null : parseJson(row.result_json, null),
    conversationId: row.conversation_id,
    projectId: row.project_id,
    requiredPermissions: parseJson(row.required_permissions_json, []),
    dependsOn: parseJson(row.depends_on_json, []),
    approvalRequired: row.approval_required === 1,
    approvalStatus: row.approval_status,
    approvalHash: row.approval_hash,
    approvalRequestedAt: row.approval_requested_at,
    approvalDecidedAt: row.approval_decided_at,
    approvalExpiresAt: row.approval_expires_at,
    approvalReason: row.approval_reason,
    idempotencyKey: row.idempotency_key,
    scheduleId: row.schedule_id,
    notifyOn: row.notify_on,
    leaseExpiresAt: row.lease_expires_at,
    workerId: row.worker_id,
    cancelRequested: row.cancel_requested === 1,
    deadLettered: row.dead_lettered === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toSchedule(row: ScheduleRow): JobSchedule {
  return {
    id: row.id,
    ownerId: row.owner_id,
    jobType: row.job_type,
    title: row.title,
    description: row.description,
    payload: parseJson(row.payload_json, {}),
    scheduleKind: row.schedule_kind,
    intervalMinutes: row.interval_minutes === null ? null : Number(row.interval_minutes),
    timeOfDay: row.time_of_day,
    dayOfWeek: row.day_of_week === null ? null : Number(row.day_of_week),
    dayOfMonth: row.day_of_month === null ? null : Number(row.day_of_month),
    timezone: row.timezone,
    startAt: row.start_at,
    endAt: row.end_at,
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at,
    status: row.status,
    missedPolicy: row.missed_policy,
    priority: Number(row.priority),
    maxRetries: Number(row.max_retries),
    timeoutMs: Number(row.timeout_ms),
    approvalRequired: row.approval_required === 1,
    notifyOn: row.notify_on,
    lastErrorCode: row.last_error_code,
    lastErrorDetail: row.last_error_detail,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toRun(row: RunRow): JobScheduleRun {
  return {
    id: row.id,
    ownerId: row.owner_id,
    scheduleId: row.schedule_id,
    scheduledFor: row.scheduled_for,
    status: row.status,
    jobId: row.job_id,
    detail: row.detail,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toEvent(row: EventRow): JobEvent {
  return {
    id: row.id,
    ownerId: row.owner_id,
    jobId: row.job_id,
    eventType: row.event_type,
    detail: parseJson(row.detail_json, {}),
    createdAt: row.created_at,
  };
}

const JOB_COLUMNS: Record<keyof JobUpdatePatch, string> = {
  status: 'status',
  priority: 'priority',
  availableAt: 'available_at',
  expiresAt: 'expires_at',
  startedAt: 'started_at',
  completedAt: 'completed_at',
  failedAt: 'failed_at',
  cancelledAt: 'cancelled_at',
  pausedAt: 'paused_at',
  pausedFromStatus: 'paused_from_status',
  attemptCount: 'attempt_count',
  lastErrorCode: 'last_error_code',
  lastErrorDetail: 'last_error_detail',
  resultSummary: 'result_summary',
  result: 'result_json',
  approvalStatus: 'approval_status',
  approvalHash: 'approval_hash',
  approvalRequestedAt: 'approval_requested_at',
  approvalDecidedAt: 'approval_decided_at',
  approvalExpiresAt: 'approval_expires_at',
  approvalReason: 'approval_reason',
  leaseExpiresAt: 'lease_expires_at',
  workerId: 'worker_id',
  cancelRequested: 'cancel_requested',
  deadLettered: 'dead_lettered',
};

function patchValue(key: keyof JobUpdatePatch, value: unknown): unknown {
  if (key === 'result') return value === undefined || value === null ? null : JSON.stringify(value);
  if (key === 'cancelRequested' || key === 'deadLettered') return value ? 1 : 0;
  return value;
}

export interface JobRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

export function createJobRepository(options: JobRepositoryOptions = {}): JobRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => crypto.randomUUID());

  function getJob(ownerId: string, id: string): JobRecord | null {
    const row = db.prepare('SELECT * FROM jobs WHERE owner_id = ? AND id = ?').get(ownerId, id) as
      JobRow | undefined;
    return row ? toJob(row) : null;
  }

  function getSchedule(ownerId: string, id: string): JobSchedule | null {
    const row = db
      .prepare('SELECT * FROM job_schedules WHERE owner_id = ? AND id = ?')
      .get(ownerId, id) as ScheduleRow | undefined;
    return row ? toSchedule(row) : null;
  }

  function insertOutbox(ownerId: string, jobId: string, input: JobOutboxInput, at: string): void {
    db.prepare(
      `INSERT OR IGNORE INTO waterflow_outbox
      (event_id, owner_id, topic, source, job_id, occurred_at, payload_json, status, attempt_count, next_attempt_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?)`,
    ).run(
      generateId(),
      ownerId,
      input.topic,
      input.source ?? 'jobs.service',
      jobId,
      at,
      JSON.stringify({ ...input.payload, ownerId, jobId }),
      at,
      at,
      at,
    );
  }

  const repository: JobRepository = {
    async createJob(ownerId, input) {
      const result = db
        .prepare(
          `INSERT OR IGNORE INTO jobs
        (id, owner_id, job_type, title, description, payload_json, status, priority, scheduled_for, available_at, expires_at,
         max_retries, timeout_ms, conversation_id, project_id, required_permissions_json, depends_on_json, approval_required, approval_status,
         approval_hash, approval_requested_at, approval_expires_at, idempotency_key, schedule_id, notify_on, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          ownerId,
          input.jobType,
          input.title,
          input.description,
          JSON.stringify(input.payload),
          input.status,
          input.priority,
          input.scheduledFor,
          input.availableAt,
          input.expiresAt,
          input.maxRetries,
          input.timeoutMs,
          input.conversationId,
          input.projectId,
          JSON.stringify(input.requiredPermissions),
          JSON.stringify(input.dependsOn),
          input.approvalRequired ? 1 : 0,
          input.approvalStatus,
          input.approvalHash,
          input.approvalRequestedAt,
          input.approvalExpiresAt,
          input.idempotencyKey,
          input.scheduleId,
          input.notifyOn,
          input.createdAt,
          input.createdAt,
        );
      if (Number(result.changes ?? 0) === 0 && input.idempotencyKey) {
        const existing = db
          .prepare('SELECT * FROM jobs WHERE owner_id = ? AND idempotency_key = ?')
          .get(ownerId, input.idempotencyKey) as JobRow | undefined;
        if (existing) return { job: toJob(existing), deduplicated: true };
      }
      const job = getJob(ownerId, input.id);
      if (!job) throw new Error('Job could not be read back.');
      return { job, deduplicated: false };
    },

    async getJob(ownerId, id) {
      return getJob(ownerId, id);
    },

    async listJobs(ownerId, filters = {}) {
      const where = ['owner_id = ?'];
      const params: Array<string | number> = [ownerId];
      if (filters.status) {
        where.push('status = ?');
        params.push(filters.status);
      }
      if (filters.jobType) {
        where.push('job_type = ?');
        params.push(filters.jobType);
      }
      if (filters.query?.trim()) {
        where.push('(title LIKE ? OR description LIKE ?)');
        const term = `%${filters.query.trim()}%`;
        params.push(term, term);
      }
      const clause = where.join(' AND ');
      const limit = Math.min(100, Math.max(1, filters.limit ?? 25));
      const offset = Math.max(0, filters.offset ?? 0);
      const rows = db
        .prepare(`SELECT * FROM jobs WHERE ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
        .all(...params, limit, offset) as unknown as JobRow[];
      const total = db
        .prepare(`SELECT COUNT(*) AS count FROM jobs WHERE ${clause}`)
        .get(...params) as { count: number };
      const countRows = db
        .prepare(`SELECT status, COUNT(*) AS count FROM jobs WHERE ${clause} GROUP BY status`)
        .all(...params) as unknown as Array<{ status: JobStatus; count: number }>;
      const counts: Partial<Record<JobStatus, number>> = {};
      for (const row of countRows) counts[row.status] = Number(row.count);
      return { items: rows.map(toJob), total: Number(total.count), counts };
    },

    async claimNext(at, workerId, leaseMs) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const row = db
          .prepare(
            `SELECT * FROM jobs WHERE status IN ('queued', 'retry_waiting')
          AND available_at <= ? AND cancel_requested = 0 AND (expires_at IS NULL OR expires_at > ?)
          AND NOT EXISTS (
            SELECT 1 FROM job_dependencies d
            LEFT JOIN jobs parent ON parent.id = d.depends_on_job_id AND parent.owner_id = jobs.owner_id
            WHERE d.job_id = jobs.id AND (parent.id IS NULL OR parent.status != 'completed')
          )
          ORDER BY priority DESC, scheduled_for ASC, created_at ASC LIMIT 1`,
          )
          .get(at, at) as JobRow | undefined;
        if (!row) {
          db.exec('COMMIT');
          return null;
        }
        const lease = new Date(Date.parse(at) + leaseMs).toISOString();
        const result = db
          .prepare(
            `UPDATE jobs SET status = 'running', started_at = ?, lease_expires_at = ?, worker_id = ?,
          attempt_count = attempt_count + 1, updated_at = ? WHERE id = ? AND status = ? AND available_at <= ?`,
          )
          .run(at, lease, workerId, at, row.id, row.status, at);
        if (Number(result.changes ?? 0) === 0) {
          db.exec('ROLLBACK');
          return null;
        }
        db.exec('COMMIT');
        return getJob(row.owner_id, row.id);
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    async listAwaitingApprovalsDue(at, limit = 100) {
      const rows = db
        .prepare(
          `SELECT * FROM jobs WHERE status = 'awaiting_approval' AND approval_expires_at IS NOT NULL
        AND approval_expires_at <= ? ORDER BY approval_expires_at ASC LIMIT ?`,
        )
        .all(at, Math.min(200, Math.max(1, limit))) as unknown as JobRow[];
      return rows.map(toJob);
    },

    async expireStaleJobs(at, limit = 100) {
      const rows = db
        .prepare(
          `SELECT * FROM jobs WHERE status IN ('queued', 'retry_waiting', 'awaiting_approval', 'paused')
        AND expires_at IS NOT NULL AND expires_at <= ? ORDER BY expires_at ASC LIMIT ?`,
        )
        .all(at, Math.min(200, Math.max(1, limit))) as unknown as JobRow[];
      const expired: JobRecord[] = [];
      for (const row of rows) {
        const updated = await repository.transition(
          row.owner_id,
          row.id,
          {
            status: 'expired',
            leaseExpiresAt: null,
            workerId: null,
            approvalStatus: row.approval_status === 'pending' ? 'expired' : row.approval_status,
            lastErrorCode: 'job_expired',
            lastErrorDetail: 'The job expired before it could execute.',
          },
          { eventType: 'job.expired', detail: { reason: 'expires_at_elapsed' } },
          { topic: 'job.expired', payload: { jobId: row.id, reason: 'expires_at_elapsed' } },
        );
        if (updated) expired.push(updated);
      }
      return expired;
    },

    async blockJobsWithFailedDependencies(limit = 100) {
      const rows = db
        .prepare(
          `SELECT DISTINCT jobs.* FROM jobs
           JOIN job_dependencies d ON d.job_id = jobs.id
           JOIN jobs parent ON parent.id = d.depends_on_job_id AND parent.owner_id = jobs.owner_id
           WHERE jobs.status IN ('queued', 'retry_waiting')
             AND parent.status IN ('failed', 'cancelled', 'expired', 'blocked')
           LIMIT ?`,
        )
        .all(Math.min(200, Math.max(1, limit))) as unknown as JobRow[];
      const blocked: JobRecord[] = [];
      for (const row of rows) {
        const updated = await repository.transition(
          row.owner_id,
          row.id,
          {
            status: 'blocked',
            lastErrorCode: 'dependency_failed',
            lastErrorDetail:
              'A job dependency failed, was cancelled or expired before this job could run.',
          },
          { eventType: 'job.blocked', detail: { reason: 'dependency_failed' } },
          {
            topic: 'job.failed',
            payload: { jobId: row.id, code: 'dependency_failed', blocked: true },
          },
        );
        if (updated) blocked.push(updated);
      }
      return blocked;
    },

    async transition(ownerId, id, patch, event, outbox) {
      const entries = Object.entries(patch).filter(([, value]) => value !== undefined) as Array<
        [keyof JobUpdatePatch, unknown]
      >;
      if (entries.length === 0 && !event && !outbox) return getJob(ownerId, id);
      const at = now();
      db.exec('BEGIN IMMEDIATE');
      try {
        if (entries.length > 0) {
          const assignments = entries.map(([key]) => `${JOB_COLUMNS[key]} = ?`).join(', ');
          db.prepare(
            `UPDATE jobs SET ${assignments}, updated_at = ? WHERE owner_id = ? AND id = ?`,
          ).run(
            ...entries.map(([key, value]) => patchValue(key, value) as string | number | null),
            at,
            ownerId,
            id,
          );
        }
        if (event)
          db.prepare(
            `INSERT INTO job_events (id, owner_id, job_id, event_type, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
          ).run(generateId(), ownerId, id, event.eventType, JSON.stringify(event.detail ?? {}), at);
        if (outbox) insertOutbox(ownerId, id, outbox, at);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return getJob(ownerId, id);
    },

    async appendEvent(ownerId, jobId, event) {
      const at = now();
      const id = generateId();
      db.prepare(
        `INSERT INTO job_events (id, owner_id, job_id, event_type, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, ownerId, jobId, event.eventType, JSON.stringify(event.detail ?? {}), at);
      return {
        id,
        ownerId,
        jobId,
        eventType: event.eventType,
        detail: event.detail ?? {},
        createdAt: at,
      };
    },

    async listEvents(ownerId, jobId, limit = 50) {
      const rows = db
        .prepare(
          'SELECT * FROM job_events WHERE owner_id = ? AND job_id = ? ORDER BY created_at DESC LIMIT ?',
        )
        .all(ownerId, jobId, Math.min(100, Math.max(1, limit))) as unknown as EventRow[];
      return rows.map(toEvent);
    },

    async listOutbox(ownerId, jobId, limit = 50) {
      const rows = db
        .prepare(
          `SELECT event_id, topic, source, occurred_at, payload_json, status, attempt_count, delivered_at, last_error
        FROM waterflow_outbox WHERE owner_id = ? AND job_id = ? ORDER BY occurred_at DESC LIMIT ?`,
        )
        .all(ownerId, jobId, Math.min(100, Math.max(1, limit))) as unknown as OutboxRow[];
      return rows.map((row) => ({
        eventId: row.event_id,
        topic: row.topic,
        source: row.source,
        occurredAt: row.occurred_at,
        payload: parseJson(row.payload_json, {}),
        status: row.status,
        attemptCount: Number(row.attempt_count),
        deliveredAt: row.delivered_at,
        lastError: row.last_error,
      })) satisfies JobOutboxEvent[];
    },

    async recoverInterrupted(at) {
      const rows = db
        .prepare(
          `SELECT * FROM jobs WHERE status = 'running' AND (lease_expires_at IS NULL OR lease_expires_at <= ?)`,
        )
        .all(at) as unknown as JobRow[];
      const recovered: JobRecord[] = [];
      for (const row of rows) {
        const canRetry = Number(row.attempt_count) <= Number(row.max_retries);
        const updated = await repository.transition(
          row.owner_id,
          row.id,
          canRetry
            ? {
                status: 'retry_waiting',
                availableAt: at,
                leaseExpiresAt: null,
                workerId: null,
                lastErrorCode: 'worker_interrupted',
                lastErrorDetail:
                  'The worker stopped before confirming a result. The job will retry.',
              }
            : {
                status: 'failed',
                failedAt: at,
                leaseExpiresAt: null,
                workerId: null,
                deadLettered: true,
                lastErrorCode: 'worker_interrupted',
                lastErrorDetail:
                  'The worker stopped before confirming a result and the retry limit is exhausted.',
              },
          {
            eventType: 'job.recovered',
            detail: { retry: canRetry, attemptCount: Number(row.attempt_count) },
          },
          { topic: 'job.recovered', payload: { jobId: row.id, retry: canRetry } },
        );
        if (updated) recovered.push(updated);
      }
      return recovered;
    },

    async createSchedule(ownerId, input) {
      db.prepare(
        `INSERT INTO job_schedules
        (id, owner_id, job_type, title, description, payload_json, schedule_kind, interval_minutes, time_of_day,
         day_of_week, day_of_month, timezone, start_at, end_at, next_run_at, missed_policy, priority, max_retries,
         timeout_ms, approval_required, notify_on, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        ownerId,
        input.jobType,
        input.title,
        input.description,
        JSON.stringify(input.payload),
        input.scheduleKind,
        input.intervalMinutes,
        input.timeOfDay,
        input.dayOfWeek,
        input.dayOfMonth,
        input.timezone,
        input.startAt,
        input.endAt,
        input.nextRunAt,
        input.missedPolicy,
        input.priority,
        input.maxRetries,
        input.timeoutMs,
        input.approvalRequired ? 1 : 0,
        input.notifyOn,
        input.createdAt,
        input.createdAt,
      );
      const schedule = getSchedule(ownerId, input.id);
      if (!schedule) throw new Error('Schedule could not be read back.');
      return schedule;
    },

    async getSchedule(ownerId, id) {
      return getSchedule(ownerId, id);
    },

    async listSchedules(ownerId, status) {
      const rows = status
        ? db
            .prepare(
              'SELECT * FROM job_schedules WHERE owner_id = ? AND status = ? ORDER BY created_at DESC',
            )
            .all(ownerId, status)
        : db
            .prepare('SELECT * FROM job_schedules WHERE owner_id = ? ORDER BY created_at DESC')
            .all(ownerId);
      return (rows as unknown as ScheduleRow[]).map(toSchedule);
    },

    async updateSchedule(ownerId, id, patch) {
      const mapping: Record<string, string> = {
        jobType: 'job_type',
        title: 'title',
        description: 'description',
        payload: 'payload_json',
        scheduleKind: 'schedule_kind',
        intervalMinutes: 'interval_minutes',
        timeOfDay: 'time_of_day',
        dayOfWeek: 'day_of_week',
        dayOfMonth: 'day_of_month',
        timezone: 'timezone',
        startAt: 'start_at',
        endAt: 'end_at',
        nextRunAt: 'next_run_at',
        missedPolicy: 'missed_policy',
        priority: 'priority',
        maxRetries: 'max_retries',
        timeoutMs: 'timeout_ms',
        approvalRequired: 'approval_required',
        notifyOn: 'notify_on',
        status: 'status',
        lastRunAt: 'last_run_at',
        lastErrorCode: 'last_error_code',
        lastErrorDetail: 'last_error_detail',
      };
      const entries = Object.entries(patch).filter(([, value]) => value !== undefined);
      if (entries.length === 0) return getSchedule(ownerId, id);
      const assignments = entries.map(([key]) => `${mapping[key]} = ?`).join(', ');
      db.prepare(
        `UPDATE job_schedules SET ${assignments}, updated_at = ? WHERE owner_id = ? AND id = ?`,
      ).run(
        ...entries.map(([key, value]) =>
          key === 'payload'
            ? JSON.stringify(value)
            : key === 'approvalRequired'
              ? value
                ? 1
                : 0
              : (value as string | number | null),
        ),
        now(),
        ownerId,
        id,
      );
      return getSchedule(ownerId, id);
    },

    async dueSchedules(at, limit) {
      const rows = db
        .prepare(
          `SELECT * FROM job_schedules WHERE status = 'active' AND next_run_at IS NOT NULL
        AND next_run_at <= ? ORDER BY next_run_at ASC LIMIT ?`,
        )
        .all(at, Math.min(50, Math.max(1, limit))) as unknown as ScheduleRow[];
      return rows.map(toSchedule);
    },

    async createScheduleRun(ownerId, input) {
      const result = db
        .prepare(
          `INSERT OR IGNORE INTO job_schedule_runs
        (id, owner_id, schedule_id, scheduled_for, status, job_id, detail, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          ownerId,
          input.scheduleId,
          input.scheduledFor,
          input.status,
          input.jobId ?? null,
          input.detail ?? null,
          input.createdAt,
          input.createdAt,
        );
      const row = db
        .prepare('SELECT * FROM job_schedule_runs WHERE schedule_id = ? AND scheduled_for = ?')
        .get(input.scheduleId, input.scheduledFor) as RunRow | undefined;
      if (!row) throw new Error('Schedule run could not be read back.');
      return { run: toRun(row), created: Number(result.changes ?? 0) > 0 };
    },

    async updateScheduleRun(ownerId, id, patch) {
      const entries = Object.entries(patch).filter(([, value]) => value !== undefined);
      if (entries.length === 0) return null;
      const mapping: Record<string, string> = {
        status: 'status',
        jobId: 'job_id',
        detail: 'detail',
      };
      db.prepare(
        `UPDATE job_schedule_runs SET ${entries.map(([key]) => `${mapping[key]} = ?`).join(', ')}, updated_at = ?
        WHERE owner_id = ? AND id = ?`,
      ).run(...entries.map(([, value]) => value), now(), ownerId, id);
      const row = db
        .prepare('SELECT * FROM job_schedule_runs WHERE owner_id = ? AND id = ?')
        .get(ownerId, id) as RunRow | undefined;
      return row ? toRun(row) : null;
    },

    async listScheduleRuns(ownerId, scheduleId, limit = 20) {
      const rows = db
        .prepare(
          'SELECT * FROM job_schedule_runs WHERE owner_id = ? AND schedule_id = ? ORDER BY scheduled_for DESC LIMIT ?',
        )
        .all(ownerId, scheduleId, Math.min(100, Math.max(1, limit))) as unknown as RunRow[];
      return rows.map(toRun);
    },

    async getWorkerState() {
      const row = db.prepare("SELECT * FROM job_worker_state WHERE id = 'default'").get() as
        | {
            state: JobWorkerState['state'];
            worker_id: string | null;
            last_tick_at: string | null;
            last_error: string | null;
            processed_count: number;
            started_at: string | null;
            updated_at: string;
          }
        | undefined;
      if (!row)
        return {
          state: 'disabled',
          workerId: null,
          lastTickAt: null,
          lastError: null,
          processedCount: 0,
          startedAt: null,
          updatedAt: now(),
        };
      return {
        state: row.state,
        workerId: row.worker_id,
        lastTickAt: row.last_tick_at,
        lastError: row.last_error,
        processedCount: Number(row.processed_count),
        startedAt: row.started_at,
        updatedAt: row.updated_at,
      };
    },

    async updateWorkerState(patch) {
      const current = await repository.getWorkerState();
      const next = { ...current, ...patch };
      db.prepare(
        `INSERT INTO job_worker_state (id, state, worker_id, last_tick_at, last_error, processed_count, started_at, updated_at)
        VALUES ('default', ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state, worker_id = excluded.worker_id,
        last_tick_at = excluded.last_tick_at, last_error = excluded.last_error, processed_count = excluded.processed_count,
        started_at = excluded.started_at, updated_at = excluded.updated_at`,
      ).run(
        next.state,
        next.workerId,
        next.lastTickAt,
        next.lastError,
        next.processedCount,
        next.startedAt,
        now(),
      );
      return repository.getWorkerState();
    },

    async describe(ownerId) {
      try {
        const at = now();
        const jobs = db
          .prepare(
            `SELECT COUNT(*) AS total,
          SUM(CASE WHEN status IN ('queued', 'retry_waiting') AND available_at <= ? THEN 1 ELSE 0 END) AS due,
          SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END) AS running,
          SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
          SUM(CASE WHEN status = 'awaiting_approval' THEN 1 ELSE 0 END) AS awaiting
          FROM jobs WHERE owner_id = ?`,
          )
          .get(at, ownerId) as {
          total: number;
          due: number | null;
          running: number | null;
          failed: number | null;
          awaiting: number | null;
        };
        const schedules = db
          .prepare(
            `SELECT COUNT(*) AS total,
          SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
          SUM(CASE WHEN status = 'active' AND next_run_at IS NOT NULL AND next_run_at <= ? THEN 1 ELSE 0 END) AS due,
          SUM(CASE WHEN status = 'paused' THEN 1 ELSE 0 END) AS paused
          FROM job_schedules WHERE owner_id = ?`,
          )
          .get(at, ownerId) as {
          total: number;
          active: number | null;
          due: number | null;
          paused: number | null;
        };
        return {
          state: 'ready',
          detail: 'Durable job and schedule storage is writable.',
          jobs: Number(jobs.total),
          due: Number(jobs.due ?? 0),
          running: Number(jobs.running ?? 0),
          failed: Number(jobs.failed ?? 0),
          awaitingApproval: Number(jobs.awaiting ?? 0),
          schedulesTotal: Number(schedules.total),
          schedulesActive: Number(schedules.active ?? 0),
          schedulesDue: Number(schedules.due ?? 0),
          schedulesPaused: Number(schedules.paused ?? 0),
        };
      } catch {
        return {
          state: 'error',
          detail: 'Durable job storage could not be read.',
          jobs: 0,
          due: 0,
          running: 0,
          failed: 0,
          awaitingApproval: 0,
          schedulesTotal: 0,
          schedulesActive: 0,
          schedulesDue: 0,
          schedulesPaused: 0,
        };
      }
    },

    async prune(ownerId, before) {
      const result = db
        .prepare(
          `DELETE FROM jobs WHERE owner_id = ? AND status IN ('completed', 'cancelled') AND updated_at < ?`,
        )
        .run(ownerId, before);
      return Number(result.changes ?? 0);
    },
  };
  return repository;
}

let defaultRepository: JobRepository | null = null;
export function getJobRepository(): JobRepository {
  defaultRepository ??= createJobRepository();
  return defaultRepository;
}
export function resetJobRepositoryForTests(): void {
  defaultRepository = null;
}
