import { createHash } from 'node:crypto';
import { hostname } from 'node:os';

import { getOwnerService } from '@/lib/modules/account';
import { getNotificationService, type NotificationService } from '@/lib/modules/notifications';
import {
  deliverOutbox,
  getOutboxRepository,
  waterflow,
  type OutboxRepository,
  type WaterflowBus,
} from '@/lib/modules/waterflow';
import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';

import { createJobHandlers, JobExecutionError, type JobHandlerDependencies } from './handlers';
import { listRegisteredJobTypes, requireJobType, REGISTERED_JOB_TYPES } from './registry';
import {
  createJobRepository,
  type JobRepository,
  type NewJobRecord,
  type NewScheduleRecord,
} from './repository';
import {
  nextScheduleOccurrence,
  scheduleTiming,
  validateScheduleTiming,
  type ScheduleTiming,
} from './schedule';
import type {
  CreateJobInput,
  CreateScheduleInput,
  JobDetail,
  JobExecutionResult,
  JobHandler,
  JobListFilters,
  JobListResult,
  JobRecord,
  JobSchedule,
  JobScheduleDetail,
  JobSystemStatus,
  JobTickResult,
  JobUpdatePatch,
} from './types';

export interface JobService {
  createJob(
    ownerId: string,
    input: CreateJobInput,
  ): Promise<{ job: JobRecord; deduplicated: boolean }>;
  listJobs(ownerId: string, filters?: JobListFilters): Promise<JobListResult>;
  getJob(ownerId: string, id: string): Promise<JobDetail | null>;
  cancelJob(ownerId: string, id: string): Promise<JobRecord>;
  pauseJob(ownerId: string, id: string): Promise<JobRecord>;
  resumeJob(ownerId: string, id: string): Promise<JobRecord>;
  retryJob(ownerId: string, id: string): Promise<JobRecord>;
  approveJob(ownerId: string, id: string): Promise<JobRecord>;
  rejectJob(ownerId: string, id: string, reason?: string | null): Promise<JobRecord>;
  createSchedule(ownerId: string, input: CreateScheduleInput): Promise<JobSchedule>;
  listSchedules(ownerId: string): Promise<JobSchedule[]>;
  getSchedule(ownerId: string, id: string): Promise<JobScheduleDetail | null>;
  updateSchedule(ownerId: string, id: string, input: CreateScheduleInput): Promise<JobSchedule>;
  pauseSchedule(ownerId: string, id: string): Promise<JobSchedule>;
  resumeSchedule(ownerId: string, id: string): Promise<JobSchedule>;
  cancelSchedule(ownerId: string, id: string): Promise<JobSchedule>;
  status(ownerId: string): Promise<JobSystemStatus>;
  tick(options?: { now?: Date; limit?: number; markRunning?: boolean }): Promise<JobTickResult>;
}

export interface JobServiceOptions {
  repository?: JobRepository;
  notifications?: NotificationService;
  handlers?: Map<string, JobHandler>;
  handlerDependencies?: JobHandlerDependencies;
  outbox?: OutboxRepository;
  bus?: WaterflowBus;
  now?: () => Date;
  workerId?: string;
  concurrency?: number;
  missedGraceMs?: number;
}

const SECRET_KEY =
  /(pass(word)?|secret|token|api[-_]?key|authorization|credential|private[-_]?key)/i;

function assertNoSecretKeys(value: unknown, path = 'payload', depth = 0): void {
  if (depth > 5 || value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertNoSecretKeys(entry, `${path}[${index}]`, depth + 1));
    return;
  }
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY.test(key))
      throw new ValidationError(`Job payload key "${path}.${key}" looks like a credential.`);
    assertNoSecretKeys(entry, `${path}.${key}`, depth + 1);
  }
}

function parseIso(value: string | undefined, label: string): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new ValidationError(`${label} is not a valid date.`);
  return parsed;
}

function approvalHash(
  ownerId: string,
  jobType: string,
  payload: Record<string, unknown>,
  scheduledFor: string,
): string {
  return createHash('sha256')
    .update(JSON.stringify({ ownerId, jobType, payload, scheduledFor }))
    .digest('hex');
}

function approvalExpiry(now: Date): string {
  return new Date(now.getTime() + 24 * 60 * 60_000).toISOString();
}

function errorDetail(error: unknown): string {
  return (error instanceof Error ? error.message : 'The job handler failed.')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}\b/gi, 'Bearer [redacted]')
    .slice(0, 1_000);
}

function retryDelayMs(attemptCount: number): number {
  return Math.min(60 * 60_000, 30_000 * 2 ** Math.max(0, attemptCount - 1));
}

export function createJobService(options: JobServiceOptions = {}): JobService {
  const repository = options.repository ?? createJobRepository();
  const notifications = options.notifications ?? getNotificationService();
  const handlers = options.handlers ?? createJobHandlers(options.handlerDependencies ?? {});
  const outbox = options.outbox ?? getOutboxRepository();
  const bus = options.bus ?? waterflow;
  const now = options.now ?? (() => new Date());
  const workerId =
    options.workerId ?? `${hostname()}:${process.pid}:${Math.random().toString(36).slice(2, 8)}`;
  const concurrency = Math.max(1, Math.min(5, options.concurrency ?? 2));
  const missedGraceMs = options.missedGraceMs ?? 5 * 60_000;
  const controllers = new Map<string, AbortController>();
  let tickInProgress = false;
  let notificationCount = 0;

  function publish(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): void {
    void bus.publish(createEnvelope(topic, 'jobs.service', payload));
  }

  async function transition(
    ownerId: string,
    job: JobRecord,
    patch: JobUpdatePatch,
    eventType: string,
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    detail: Record<string, unknown> = {},
  ): Promise<JobRecord> {
    const updated = await repository.transition(
      ownerId,
      job.id,
      patch,
      { eventType, detail },
      { topic, payload: { jobId: job.id, jobType: job.jobType, ...detail } },
    );
    if (!updated) throw new NotFoundError('Job not found.');
    return updated;
  }

  async function notifyJob(
    ownerId: string,
    job: JobRecord,
    kind: 'completed' | 'failed' | 'awaiting_approval' | 'blocked' | 'expired',
    detail: string,
  ): Promise<void> {
    if (job.notifyOn === 'never') return;
    const type = REGISTERED_JOB_TYPES.find((entry) => entry.id === job.jobType);
    if (kind === 'completed' && (job.notifyOn === 'failure' || (type && !type.notifyOnComplete)))
      return;
    const priority =
      kind === 'failed' || kind === 'expired' || kind === 'awaiting_approval' ? 'high' : 'normal';
    const title =
      kind === 'completed'
        ? `Job completed: ${job.title}`
        : kind === 'failed'
          ? `Job failed: ${job.title}`
          : kind === 'awaiting_approval'
            ? `Approval required: ${job.title}`
            : kind === 'expired'
              ? `Job expired: ${job.title}`
              : `Job blocked: ${job.title}`;
    const created = await notifications.create({
      ownerId,
      category: 'job',
      priority,
      title: title.slice(0, 140),
      message: detail.slice(0, 4_000),
      relatedJobId: job.id,
      actionHref: `/jobs?job=${job.id}`,
      dedupeKey: `job:${job.id}:${kind}:${job.attemptCount}`,
      metadata: { jobId: job.id, jobType: job.jobType, status: kind },
    });
    if (created.notification) notificationCount += 1;
  }

  async function handleFailure(
    ownerId: string,
    job: JobRecord,
    code: string,
    detail: string,
    retryable: boolean,
  ): Promise<'failed' | 'retry_waiting'> {
    const at = now();
    if (retryable && job.attemptCount <= job.maxRetries) {
      const delay = retryDelayMs(job.attemptCount);
      const updated = await transition(
        ownerId,
        job,
        {
          status: 'retry_waiting',
          availableAt: new Date(at.getTime() + delay).toISOString(),
          leaseExpiresAt: null,
          workerId: null,
          lastErrorCode: code,
          lastErrorDetail: detail,
        },
        'job.retry_scheduled',
        WATERFLOW_TOPICS.jobRetryScheduled,
        { code, retryInMs: delay, attemptCount: job.attemptCount },
      );
      logger.warn('jobs.retry_scheduled', {
        jobId: updated.id,
        code,
        delay,
        attemptCount: updated.attemptCount,
      });
      return 'retry_waiting';
    }
    const updated = await transition(
      ownerId,
      job,
      {
        status: 'failed',
        failedAt: at.toISOString(),
        leaseExpiresAt: null,
        workerId: null,
        deadLettered: true,
        lastErrorCode: code,
        lastErrorDetail: detail,
      },
      'job.failed',
      WATERFLOW_TOPICS.jobFailed,
      { code, deadLettered: true },
    );
    await notifyJob(ownerId, updated, 'failed', `${detail}\n\nError code: ${code}`);
    return 'failed';
  }

  async function executeClaimed(job: JobRecord): Promise<{ status: string; retry: boolean }> {
    const ownerId = job.ownerId;
    const at = now();
    if (job.cancelRequested) {
      const cancelled = await transition(
        ownerId,
        job,
        {
          status: 'cancelled',
          cancelledAt: at.toISOString(),
          leaseExpiresAt: null,
          workerId: null,
        },
        'job.cancelled',
        WATERFLOW_TOPICS.jobCancelled,
        { reason: 'owner_cancelled' },
      );
      await notifyJob(ownerId, cancelled, 'blocked', 'The job was cancelled before execution.');
      return { status: 'cancelled', retry: false };
    }
    if (job.expiresAt && job.expiresAt <= at.toISOString()) {
      const expired = await transition(
        ownerId,
        job,
        { status: 'expired', leaseExpiresAt: null, workerId: null, lastErrorCode: 'job_expired' },
        'job.expired',
        WATERFLOW_TOPICS.jobExpired,
        { reason: 'expires_at_elapsed' },
      );
      await notifyJob(ownerId, expired, 'expired', 'The job expired before it could run.');
      return { status: 'expired', retry: false };
    }
    if (job.approvalRequired) {
      const valid =
        job.approvalStatus === 'approved' &&
        job.approvalHash === approvalHash(ownerId, job.jobType, job.payload, job.scheduledFor) &&
        (!job.approvalExpiresAt || job.approvalExpiresAt > at.toISOString());
      if (!valid) {
        const expired = Boolean(job.approvalExpiresAt && job.approvalExpiresAt <= at.toISOString());
        const updated = await transition(
          ownerId,
          job,
          {
            status: expired ? 'expired' : 'awaiting_approval',
            approvalStatus: expired ? 'expired' : 'pending',
            leaseExpiresAt: null,
            workerId: null,
            lastErrorCode: expired ? 'approval_expired' : 'approval_required',
            lastErrorDetail: expired
              ? 'The approval window expired before execution.'
              : 'This job requires a fresh owner approval before execution.',
          },
          expired ? 'job.expired' : 'job.approval.requested',
          expired ? WATERFLOW_TOPICS.jobExpired : WATERFLOW_TOPICS.jobApprovalRequested,
          { reason: expired ? 'approval_expired' : 'approval_required' },
        );
        await notifyJob(
          ownerId,
          updated,
          expired ? 'expired' : 'awaiting_approval',
          expired
            ? 'The job approval expired before execution.'
            : 'This consequential job is waiting for explicit owner approval.',
        );
        return { status: updated.status, retry: false };
      }
    }
    const handler = handlers.get(job.jobType);
    if (!handler) {
      await handleFailure(
        ownerId,
        job,
        'handler_not_registered',
        'No job handler is registered for this type.',
        false,
      );
      return { status: 'failed', retry: false };
    }
    const controller = new AbortController();
    controllers.set(job.id, controller);
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    const timeout = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        controller.abort();
        reject(
          new JobExecutionError(
            'timeout',
            `The job exceeded its ${job.timeoutMs} ms timeout.`,
            true,
          ),
        );
      }, job.timeoutMs);
    });
    let result: JobExecutionResult;
    try {
      result = await Promise.race([
        handler.execute({
          ownerId,
          job,
          signal: controller.signal,
          reportProgress: async (summary, detail = {}) => {
            await repository.appendEvent(ownerId, job.id, {
              eventType: 'job.progress',
              detail: { summary, ...detail },
            });
            publish(WATERFLOW_TOPICS.jobProgress, { jobId: job.id, summary, ...detail });
          },
        }),
        timeout,
      ]);
    } catch (error) {
      const code = error instanceof JobExecutionError ? error.code : 'handler_error';
      const detail = errorDetail(error);
      const retryable = error instanceof JobExecutionError ? error.retryable : true;
      const status = await handleFailure(ownerId, job, code, detail, retryable);
      return { status, retry: status === 'retry_waiting' };
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      controllers.delete(job.id);
    }
    const timestamp = now().toISOString();
    if (controller.signal.aborted && job.cancelRequested) {
      const cancelled = await transition(
        ownerId,
        job,
        { status: 'cancelled', cancelledAt: timestamp, leaseExpiresAt: null, workerId: null },
        'job.cancelled',
        WATERFLOW_TOPICS.jobCancelled,
        { reason: 'owner_cancelled' },
      );
      await notifyJob(ownerId, cancelled, 'blocked', 'The job was cancelled while it was running.');
      return { status: 'cancelled', retry: false };
    }
    if (result.status === 'completed') {
      const updated = await transition(
        ownerId,
        job,
        {
          status: 'completed',
          completedAt: timestamp,
          leaseExpiresAt: null,
          workerId: null,
          resultSummary: result.summary,
          result: result.output ?? null,
          lastErrorCode: null,
          lastErrorDetail: null,
        },
        'job.completed',
        WATERFLOW_TOPICS.jobCompleted,
        { summary: result.summary, externalState: result.externalState ?? 'not_attempted' },
      );
      await notifyJob(ownerId, updated, 'completed', result.summary);
      return { status: 'completed', retry: false };
    }
    if (result.status === 'blocked') {
      const updated = await transition(
        ownerId,
        job,
        {
          status: 'blocked',
          leaseExpiresAt: null,
          workerId: null,
          resultSummary: result.summary,
          lastErrorCode: result.errorCode ?? 'job_blocked',
          lastErrorDetail: result.summary,
        },
        'job.blocked',
        WATERFLOW_TOPICS.jobFailed,
        { code: result.errorCode ?? 'job_blocked', blocked: true },
      );
      await notifyJob(ownerId, updated, 'blocked', result.summary);
      return { status: 'blocked', retry: false };
    }
    const status = await handleFailure(
      ownerId,
      job,
      result.errorCode ?? 'handler_failed',
      result.summary,
      result.retryable ?? true,
    );
    return { status, retry: status === 'retry_waiting' };
  }

  async function processSchedule(
    schedule: JobSchedule,
    at: Date,
    result: JobTickResult,
  ): Promise<void> {
    const timing = scheduleTiming(schedule);
    let next = schedule.nextRunAt ? new Date(schedule.nextRunAt) : null;
    const occurrences: Date[] = [];
    let guard = 0;
    while (next && next.getTime() <= at.getTime() && guard < 50) {
      occurrences.push(next);
      guard += 1;
      next = nextScheduleOccurrence(timing, new Date(next.getTime() + 1));
    }
    if (occurrences.length === 0) return;
    const missed = occurrences.filter((entry) => at.getTime() - entry.getTime() > missedGraceMs);
    const onTime = occurrences.filter((entry) => at.getTime() - entry.getTime() <= missedGraceMs);
    if (missed.length && schedule.missedPolicy === 'fail') {
      await repository.createScheduleRun(schedule.ownerId, {
        id: crypto.randomUUID(),
        scheduleId: schedule.id,
        scheduledFor: missed[missed.length - 1]!.toISOString(),
        status: 'missed',
        detail: 'Missed execution window; the schedule was paused by its fail policy.',
        createdAt: at.toISOString(),
      });
      await repository.updateSchedule(schedule.ownerId, schedule.id, {
        status: 'error',
        nextRunAt: null,
        lastErrorCode: 'missed_execution',
        lastErrorDetail: 'A scheduled time was missed and the fail policy stopped the schedule.',
      });
      await notifications.create({
        ownerId: schedule.ownerId,
        category: 'schedule',
        priority: 'high',
        title: `Schedule paused after a missed run: ${schedule.title}`,
        message:
          'The missed execution policy is "fail", so the schedule was stopped. Review and resume it when ready.',
        relatedScheduleId: schedule.id,
        actionHref: '/jobs#schedules',
        dedupeKey: `schedule:${schedule.id}:missed:${missed[missed.length - 1]!.toISOString()}`,
        metadata: { scheduleId: schedule.id, missedFor: missed[missed.length - 1]!.toISOString() },
      });
      result.missedSchedules += missed.length;
      return;
    }

    let queue: Date[] = [];
    if (missed.length && schedule.missedPolicy === 'skip') {
      for (const entry of missed) {
        await repository.createScheduleRun(schedule.ownerId, {
          id: crypto.randomUUID(),
          scheduleId: schedule.id,
          scheduledFor: entry.toISOString(),
          status: 'missed',
          detail: 'Missed execution was skipped by the schedule policy.',
          createdAt: at.toISOString(),
        });
      }
      result.missedSchedules += missed.length;
      await notifications.create({
        ownerId: schedule.ownerId,
        category: 'schedule',
        priority: 'normal',
        title: `Scheduled task missed: ${schedule.title}`,
        message: `${missed.length} scheduled occurrence(s) were missed. The policy is "skip", so no catch-up job was created.`,
        relatedScheduleId: schedule.id,
        actionHref: '/jobs#schedules',
        dedupeKey: `schedule:${schedule.id}:missed-summary:${at.toISOString()}`,
        metadata: { scheduleId: schedule.id, missedCount: missed.length },
      });
      queue = onTime;
    } else if (missed.length && schedule.missedPolicy === 'run_once') {
      for (const entry of missed.slice(0, -1)) {
        await repository.createScheduleRun(schedule.ownerId, {
          id: crypto.randomUUID(),
          scheduleId: schedule.id,
          scheduledFor: entry.toISOString(),
          status: 'missed',
          detail: 'Superseded by the latest catch-up occurrence.',
          createdAt: at.toISOString(),
        });
      }
      queue = [...onTime, missed[missed.length - 1]!];
      result.missedSchedules += missed.length - 1;
    } else {
      queue = occurrences;
    }

    for (const occurrence of queue) {
      const run = await repository.createScheduleRun(schedule.ownerId, {
        id: crypto.randomUUID(),
        scheduleId: schedule.id,
        scheduledFor: occurrence.toISOString(),
        status: 'queued',
        detail: missed.includes(occurrence)
          ? 'Queued as a catch-up run after a missed window.'
          : 'Scheduled job queued.',
        createdAt: at.toISOString(),
      });
      if (!run.created) continue;
      const created = await createJob(schedule.ownerId, {
        jobType: schedule.jobType,
        title: schedule.title,
        description: schedule.description,
        payload: schedule.payload,
        scheduledFor: occurrence.toISOString(),
        availableAt: at.toISOString(),
        priority: schedule.priority,
        maxRetries: schedule.maxRetries,
        timeoutMs: schedule.timeoutMs,
        approvalRequired: schedule.approvalRequired,
        idempotencyKey: `schedule:${schedule.id}:${occurrence.toISOString()}`,
        scheduleId: schedule.id,
        notifyOn: schedule.notifyOn,
      });
      await repository.updateScheduleRun(schedule.ownerId, run.run.id, {
        jobId: created.job.id,
        detail: 'Scheduled job queued.',
      });
      result.jobsQueued += 1;
    }

    const last = occurrences[occurrences.length - 1]!;
    const nextRun = nextScheduleOccurrence(timing, new Date(last.getTime() + 1));
    const withinEnd =
      nextRun && (!schedule.endAt || nextRun.getTime() <= new Date(schedule.endAt).getTime())
        ? nextRun
        : null;
    const updated = await repository.updateSchedule(schedule.ownerId, schedule.id, {
      nextRunAt: withinEnd?.toISOString() ?? null,
      lastRunAt: at.toISOString(),
      ...(withinEnd ? {} : { status: 'completed' as const }),
    });
    if (updated && !withinEnd)
      publish(WATERFLOW_TOPICS.scheduleCompleted, {
        ownerId: schedule.ownerId,
        scheduleId: schedule.id,
      });
  }

  async function createJob(
    ownerId: string,
    input: CreateJobInput,
  ): Promise<{ job: JobRecord; deduplicated: boolean }> {
    const type = requireJobType(input.jobType);
    if (!type.runnable)
      throw new ValidationError(type.reason ?? 'This job type is not runnable yet.');
    assertNoSecretKeys(input.payload);
    const parsed = type.payloadSchema.safeParse(input.payload);
    if (!parsed.success)
      throw new ValidationError('The job payload failed validation.', {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    const at = now();
    const scheduled = parseIso(input.scheduledFor, 'Scheduled time') ?? at;
    const available = parseIso(input.availableAt, 'Available time') ?? scheduled;
    const expiresAt = parseIso(input.expiresAt ?? undefined, 'Expiry time');
    if (expiresAt && expiresAt.getTime() <= at.getTime())
      throw new ValidationError('A job expiry must be in the future.');
    const priority = input.priority ?? 50;
    if (!Number.isInteger(priority) || priority < 0 || priority > 100)
      throw new ValidationError('Job priority must be an integer between 0 and 100.');
    const maxRetries = input.maxRetries ?? type.defaultMaxRetries;
    if (!Number.isInteger(maxRetries) || maxRetries < 0 || maxRetries > 10)
      throw new ValidationError('Maximum retries must be between 0 and 10.');
    const timeoutMs = input.timeoutMs ?? type.defaultTimeoutMs;
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 900_000)
      throw new ValidationError('Job timeout must be between 1 second and 15 minutes.');
    const idempotencyKey = input.idempotencyKey?.trim() || null;
    if (idempotencyKey && (idempotencyKey.length < 8 || idempotencyKey.length > 128))
      throw new ValidationError('An idempotency key must be 8–128 characters.');
    if (input.conversationId && input.conversationId.length > 128)
      throw new ValidationError('The conversation reference is too long.');
    if (input.projectId && input.projectId.length > 128)
      throw new ValidationError('The project reference is too long.');
    const dependsOn = [...new Set(input.dependsOn ?? [])];
    if (dependsOn.length > 20) throw new ValidationError('A job can depend on at most 20 jobs.');
    for (const dependencyId of dependsOn) {
      const dependency = await repository.getJob(ownerId, dependencyId);
      if (!dependency)
        throw new ValidationError(`Dependency ${dependencyId} was not found for this owner.`);
    }
    const approvalRequired = type.approvalPolicy === 'required' || input.approvalRequired === true;
    const record: NewJobRecord = {
      id: crypto.randomUUID(),
      jobType: type.id,
      title: (input.title?.trim() || type.name).slice(0, 140),
      description: (input.description?.trim() || type.description).slice(0, 2_000),
      payload: parsed.data,
      status: approvalRequired ? 'awaiting_approval' : 'queued',
      priority,
      scheduledFor: scheduled.toISOString(),
      availableAt: available.toISOString(),
      expiresAt: expiresAt?.toISOString() ?? null,
      maxRetries,
      timeoutMs,
      conversationId: input.conversationId ?? null,
      projectId: input.projectId ?? null,
      requiredPermissions: [...type.requiredPermissions],
      dependsOn,
      approvalRequired,
      approvalStatus: approvalRequired ? 'pending' : 'not_required',
      approvalHash: approvalRequired
        ? approvalHash(ownerId, type.id, parsed.data, scheduled.toISOString())
        : null,
      approvalRequestedAt: approvalRequired ? at.toISOString() : null,
      approvalExpiresAt: approvalRequired ? approvalExpiry(at) : null,
      idempotencyKey,
      scheduleId: input.scheduleId ?? null,
      notifyOn: input.notifyOn ?? 'always',
      createdAt: at.toISOString(),
    };
    const created = await repository.createJob(ownerId, record);
    if (!created.deduplicated) {
      await repository.transition(
        ownerId,
        created.job.id,
        {},
        {
          eventType: approvalRequired ? 'job.approval.requested' : 'job.queued',
          detail: { jobType: type.id, approvalRequired },
        },
        {
          topic: approvalRequired
            ? WATERFLOW_TOPICS.jobApprovalRequested
            : WATERFLOW_TOPICS.jobQueued,
          payload: { jobId: created.job.id, jobType: type.id, approvalRequired },
        },
      );
      if (approvalRequired)
        await notifyJob(
          ownerId,
          created.job,
          'awaiting_approval',
          'This consequential job is waiting for explicit owner approval before execution.',
        );
    }
    return created;
  }

  const service: JobService = {
    createJob,
    async listJobs(ownerId, filters = {}) {
      const result = await repository.listJobs(ownerId, filters);
      return {
        items: result.items,
        total: result.total,
        offset: filters.offset ?? 0,
        limit: filters.limit ?? 25,
        counts: result.counts,
      };
    },
    async getJob(ownerId, id) {
      const job = await repository.getJob(ownerId, id);
      if (!job) return null;
      const [events, waterflowEvents, schedule] = await Promise.all([
        repository.listEvents(ownerId, id),
        repository.listOutbox(ownerId, id),
        job.scheduleId ? repository.getSchedule(ownerId, job.scheduleId) : Promise.resolve(null),
      ]);
      return { ...job, events, waterflow: waterflowEvents, schedule } satisfies JobDetail;
    },
    async cancelJob(ownerId, id) {
      const job = await repository.getJob(ownerId, id);
      if (!job) throw new NotFoundError('Job not found.');
      if (['completed', 'failed', 'cancelled', 'expired'].includes(job.status))
        throw new ConflictError('This job is already terminal.');
      if (job.status === 'running') {
        controllers.get(id)?.abort();
        return transition(
          ownerId,
          job,
          { cancelRequested: true },
          'job.cancel_requested',
          WATERFLOW_TOPICS.jobCancelled,
          { reason: 'owner_cancelled' },
        );
      }
      const updated = await transition(
        ownerId,
        job,
        {
          status: 'cancelled',
          cancelledAt: now().toISOString(),
          leaseExpiresAt: null,
          workerId: null,
        },
        'job.cancelled',
        WATERFLOW_TOPICS.jobCancelled,
        { reason: 'owner_cancelled' },
      );
      await notifyJob(ownerId, updated, 'blocked', 'The job was cancelled by the owner.');
      return updated;
    },
    async pauseJob(ownerId, id) {
      const job = await repository.getJob(ownerId, id);
      if (!job) throw new NotFoundError('Job not found.');
      if (!['queued', 'retry_waiting', 'awaiting_approval'].includes(job.status))
        throw new ConflictError(
          'Only queued, retry-waiting or approval-waiting jobs can be paused.',
        );
      return transition(
        ownerId,
        job,
        { status: 'paused', pausedAt: now().toISOString(), pausedFromStatus: job.status },
        'job.paused',
        WATERFLOW_TOPICS.jobPaused,
      );
    },
    async resumeJob(ownerId, id) {
      const job = await repository.getJob(ownerId, id);
      if (!job) throw new NotFoundError('Job not found.');
      if (job.status !== 'paused') throw new ConflictError('Only a paused job can be resumed.');
      return transition(
        ownerId,
        job,
        {
          status: job.pausedFromStatus ?? 'queued',
          pausedAt: null,
          pausedFromStatus: null,
          availableAt: now().toISOString(),
        },
        'job.resumed',
        WATERFLOW_TOPICS.jobResumed,
      );
    },
    async retryJob(ownerId, id) {
      const job = await repository.getJob(ownerId, id);
      if (!job) throw new NotFoundError('Job not found.');
      if (!['failed', 'expired', 'blocked'].includes(job.status))
        throw new ConflictError('Only failed, expired or blocked jobs can be retried manually.');
      const updated = await transition(
        ownerId,
        job,
        {
          status: job.approvalRequired ? 'awaiting_approval' : 'queued',
          availableAt: now().toISOString(),
          attemptCount: 0,
          failedAt: null,
          completedAt: null,
          cancelledAt: null,
          deadLettered: false,
          lastErrorCode: null,
          lastErrorDetail: null,
          resultSummary: null,
          result: null,
          approvalStatus: job.approvalRequired ? 'pending' : 'not_required',
          approvalDecidedAt: null,
          approvalExpiresAt: job.approvalRequired ? approvalExpiry(now()) : null,
        },
        'job.retry_requested',
        WATERFLOW_TOPICS.jobQueued,
        { manual: true },
      );
      if (updated.approvalRequired)
        await notifyJob(
          ownerId,
          updated,
          'awaiting_approval',
          'The retried job is waiting for fresh owner approval.',
        );
      return updated;
    },
    async approveJob(ownerId, id) {
      const job = await repository.getJob(ownerId, id);
      if (!job) throw new NotFoundError('Job not found.');
      if (
        !job.approvalRequired ||
        job.approvalStatus !== 'pending' ||
        job.status !== 'awaiting_approval'
      )
        throw new ConflictError('This job is not waiting for approval.');
      if (job.approvalHash !== approvalHash(ownerId, job.jobType, job.payload, job.scheduledFor))
        throw new ConflictError('The job payload changed after approval was requested.');
      const at = now();
      return transition(
        ownerId,
        job,
        {
          status: 'queued',
          approvalStatus: 'approved',
          approvalDecidedAt: at.toISOString(),
          approvalExpiresAt: approvalExpiry(at),
          availableAt: at.toISOString(),
        },
        'job.approved',
        WATERFLOW_TOPICS.jobApproved,
      );
    },
    async rejectJob(ownerId, id, reason = null) {
      const job = await repository.getJob(ownerId, id);
      if (!job) throw new NotFoundError('Job not found.');
      if (!job.approvalRequired || job.status !== 'awaiting_approval')
        throw new ConflictError('This job is not waiting for approval.');
      return transition(
        ownerId,
        job,
        {
          status: 'cancelled',
          approvalStatus: 'rejected',
          approvalDecidedAt: now().toISOString(),
          approvalReason: reason?.slice(0, 500) ?? 'Rejected by the owner.',
          cancelledAt: now().toISOString(),
        },
        'job.rejected',
        WATERFLOW_TOPICS.jobRejected,
        { reason: reason ?? null },
      );
    },
    async createSchedule(ownerId, input) {
      const type = requireJobType(input.jobType);
      if (!type.runnable)
        throw new ValidationError(type.reason ?? 'This job type is not runnable yet.');
      assertNoSecretKeys(input.payload);
      const parsed = type.payloadSchema.safeParse(input.payload);
      if (!parsed.success)
        throw new ValidationError('The schedule payload failed validation.', {
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        });
      const at = now();
      let timezone = input.timezone?.trim() || '';
      if (!timezone) {
        try {
          timezone = (await getOwnerService().getProfile())?.timeZone ?? 'UTC';
        } catch {
          timezone = process.env.A_E_OWNER_TIME_ZONE ?? 'UTC';
        }
      }
      const startAt = parseIso(input.startAt, 'Schedule start') ?? at;
      const endAt = parseIso(input.endAt ?? undefined, 'Schedule end');
      const timing: ScheduleTiming = {
        scheduleKind: input.scheduleKind,
        intervalMinutes: input.intervalMinutes ?? null,
        timeOfDay: input.timeOfDay ?? null,
        dayOfWeek: input.dayOfWeek ?? null,
        dayOfMonth: input.dayOfMonth ?? null,
        timezone,
        startAt: startAt.toISOString(),
        endAt: endAt?.toISOString() ?? null,
      };
      validateScheduleTiming(timing);
      const next = nextScheduleOccurrence(timing, new Date(startAt.getTime() - 1));
      if (!next) throw new ValidationError('This schedule has no future execution time.');
      const record: NewScheduleRecord = {
        id: crypto.randomUUID(),
        jobType: type.id,
        title: input.title.trim().slice(0, 140),
        description: (input.description?.trim() || type.description).slice(0, 2_000),
        payload: parsed.data,
        scheduleKind: timing.scheduleKind,
        intervalMinutes: timing.intervalMinutes,
        timeOfDay: timing.timeOfDay,
        dayOfWeek: timing.dayOfWeek,
        dayOfMonth: timing.dayOfMonth,
        timezone: timing.timezone,
        startAt: timing.startAt,
        endAt: timing.endAt,
        nextRunAt: next.toISOString(),
        missedPolicy: input.missedPolicy ?? 'run_once',
        priority: input.priority ?? 50,
        maxRetries: input.maxRetries ?? type.defaultMaxRetries,
        timeoutMs: input.timeoutMs ?? type.defaultTimeoutMs,
        approvalRequired: type.approvalPolicy === 'required' || input.approvalRequired === true,
        notifyOn: input.notifyOn ?? 'always',
        createdAt: at.toISOString(),
      };
      if (!record.title) throw new ValidationError('A schedule title is required.');
      const schedule = await repository.createSchedule(ownerId, record);
      publish(WATERFLOW_TOPICS.scheduleCreated, {
        ownerId,
        scheduleId: schedule.id,
        jobType: schedule.jobType,
        nextRunAt: schedule.nextRunAt,
      });
      return schedule;
    },
    async listSchedules(ownerId) {
      return repository.listSchedules(ownerId);
    },
    async getSchedule(ownerId, id) {
      const schedule = await repository.getSchedule(ownerId, id);
      if (!schedule) return null;
      return {
        ...schedule,
        runs: await repository.listScheduleRuns(ownerId, id, 25),
        nextExecution: schedule.nextRunAt,
      } satisfies JobScheduleDetail;
    },
    async updateSchedule(ownerId, id, input) {
      const existing = await repository.getSchedule(ownerId, id);
      if (!existing) throw new NotFoundError('Schedule not found.');
      if (existing.status === 'cancelled')
        throw new ConflictError('A cancelled schedule cannot be edited.');
      const type = requireJobType(input.jobType);
      if (!type.runnable)
        throw new ValidationError(type.reason ?? 'This job type is not runnable yet.');
      assertNoSecretKeys(input.payload);
      const parsed = type.payloadSchema.safeParse(input.payload);
      if (!parsed.success)
        throw new ValidationError('The schedule payload failed validation.', {
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        });
      const at = now();
      const timing: ScheduleTiming = {
        scheduleKind: input.scheduleKind,
        intervalMinutes: input.intervalMinutes ?? null,
        timeOfDay: input.timeOfDay ?? null,
        dayOfWeek: input.dayOfWeek ?? null,
        dayOfMonth: input.dayOfMonth ?? null,
        timezone: input.timezone?.trim() || existing.timezone,
        startAt: parseIso(input.startAt, 'Schedule start')?.toISOString() ?? existing.startAt,
        endAt:
          input.endAt === undefined
            ? existing.endAt
            : (parseIso(input.endAt ?? undefined, 'Schedule end')?.toISOString() ?? null),
      };
      validateScheduleTiming(timing);
      const next = nextScheduleOccurrence(timing, at);
      if (!next) throw new ValidationError('This schedule has no future execution time.');
      const updated = await repository.updateSchedule(ownerId, id, {
        jobType: type.id,
        title: input.title.trim().slice(0, 140),
        description: (input.description?.trim() || type.description).slice(0, 2_000),
        payload: parsed.data,
        scheduleKind: timing.scheduleKind,
        intervalMinutes: timing.intervalMinutes,
        timeOfDay: timing.timeOfDay,
        dayOfWeek: timing.dayOfWeek,
        dayOfMonth: timing.dayOfMonth,
        timezone: timing.timezone,
        startAt: timing.startAt,
        endAt: timing.endAt,
        nextRunAt: next.toISOString(),
        missedPolicy: input.missedPolicy ?? existing.missedPolicy,
        priority: input.priority ?? existing.priority,
        maxRetries: input.maxRetries ?? existing.maxRetries,
        timeoutMs: input.timeoutMs ?? existing.timeoutMs,
        approvalRequired: input.approvalRequired ?? existing.approvalRequired,
        notifyOn: input.notifyOn ?? existing.notifyOn,
        status: 'active',
        lastErrorCode: null,
        lastErrorDetail: null,
      });
      if (!updated) throw new NotFoundError('Schedule not found.');
      publish(WATERFLOW_TOPICS.scheduleUpdated, {
        ownerId,
        scheduleId: id,
        nextRunAt: updated.nextRunAt,
      });
      return updated;
    },
    async pauseSchedule(ownerId, id) {
      const schedule = await repository.getSchedule(ownerId, id);
      if (!schedule) throw new NotFoundError('Schedule not found.');
      if (schedule.status !== 'active')
        throw new ConflictError('Only an active schedule can be paused.');
      const updated = await repository.updateSchedule(ownerId, id, { status: 'paused' });
      if (!updated) throw new NotFoundError('Schedule not found.');
      publish(WATERFLOW_TOPICS.schedulePaused, { ownerId, scheduleId: id });
      return updated;
    },
    async resumeSchedule(ownerId, id) {
      const schedule = await repository.getSchedule(ownerId, id);
      if (!schedule) throw new NotFoundError('Schedule not found.');
      if (schedule.status !== 'paused' && schedule.status !== 'error')
        throw new ConflictError('Only a paused or error schedule can be resumed.');
      const next = nextScheduleOccurrence(scheduleTiming(schedule), now());
      if (!next) throw new ConflictError('This schedule has no future execution time.');
      const updated = await repository.updateSchedule(ownerId, id, {
        status: 'active',
        nextRunAt: next.toISOString(),
        lastErrorCode: null,
        lastErrorDetail: null,
      });
      if (!updated) throw new NotFoundError('Schedule not found.');
      publish(WATERFLOW_TOPICS.scheduleResumed, {
        ownerId,
        scheduleId: id,
        nextRunAt: updated.nextRunAt,
      });
      return updated;
    },
    async cancelSchedule(ownerId, id) {
      const schedule = await repository.getSchedule(ownerId, id);
      if (!schedule) throw new NotFoundError('Schedule not found.');
      if (schedule.status === 'cancelled') return schedule;
      const updated = await repository.updateSchedule(ownerId, id, {
        status: 'cancelled',
        nextRunAt: null,
      });
      if (!updated) throw new NotFoundError('Schedule not found.');
      publish(WATERFLOW_TOPICS.scheduleCancelled, { ownerId, scheduleId: id });
      return updated;
    },
    async status(ownerId) {
      const [storage, worker, outboxStatus, notificationStatus] = await Promise.all([
        repository.describe(ownerId),
        repository.getWorkerState(),
        outbox.describe(),
        notifications.status(ownerId),
      ]);
      return {
        storage: {
          state: storage.state,
          detail: storage.detail,
          jobs: storage.jobs,
          due: storage.due,
          running: storage.running,
          failed: storage.failed,
          awaitingApproval: storage.awaitingApproval,
        },
        worker,
        schedules: {
          total: storage.schedulesTotal,
          active: storage.schedulesActive,
          due: storage.schedulesDue,
          paused: storage.schedulesPaused,
        },
        waterflow: {
          pending: outboxStatus.pending,
          deadLettered: outboxStatus.deadLettered,
          delivered: outboxStatus.delivered,
        },
        notifications: {
          unread: notificationStatus.storage.unread,
          pendingBrowser: notificationStatus.storage.pendingBrowser,
        },
        registeredTypes: listRegisteredJobTypes(),
        detail:
          storage.state === 'ready'
            ? 'Durable job storage is available. Execution depends on the background worker or a manual tick.'
            : storage.detail,
      } satisfies JobSystemStatus;
    },
    async tick(tickOptions = {}) {
      if (tickInProgress) throw new ConflictError('A job tick is already running in this process.');
      tickInProgress = true;
      const at = tickOptions.now ?? now();
      const startedAt = new Date().toISOString();
      const notificationStart = notificationCount;
      const result: JobTickResult = {
        recovered: 0,
        schedulesProcessed: 0,
        jobsQueued: 0,
        jobsExecuted: 0,
        jobsCompleted: 0,
        jobsFailed: 0,
        jobsRetried: 0,
        notificationsCreated: 0,
        waterflowDelivered: 0,
        waterflowFailed: 0,
        missedSchedules: 0,
        errors: [],
        startedAt,
        finishedAt: startedAt,
      };
      try {
        result.recovered = (await repository.recoverInterrupted(at.toISOString())).length;
        const expired = await repository.expireStaleJobs(at.toISOString());
        for (const job of expired) {
          await notifyJob(job.ownerId, job, 'expired', 'The job expired before it could execute.');
        }
        const blockedDependencies = await repository.blockJobsWithFailedDependencies();
        for (const job of blockedDependencies) {
          await notifyJob(
            job.ownerId,
            job,
            'blocked',
            job.lastErrorDetail ?? 'A dependency failed before this job could run.',
          );
        }
        const dueSchedules = await repository.dueSchedules(
          at.toISOString(),
          tickOptions.limit ?? 20,
        );
        for (const schedule of dueSchedules) {
          result.schedulesProcessed += 1;
          try {
            await processSchedule(schedule, at, result);
          } catch (error) {
            const detail = errorDetail(error);
            result.errors.push(detail);
            logger.error('jobs.schedule_failed', { scheduleId: schedule.id, error });
            await repository.updateSchedule(schedule.ownerId, schedule.id, {
              status: 'error',
              lastErrorCode: 'schedule_tick_failed',
              lastErrorDetail: detail,
            });
          }
        }
        for (const job of await repository.listAwaitingApprovalsDue(at.toISOString())) {
          const updated = await repository.transition(
            job.ownerId,
            job.id,
            {
              status: 'expired',
              approvalStatus: 'expired',
              lastErrorCode: 'approval_expired',
              lastErrorDetail: 'The approval window expired before the owner approved the job.',
            },
            { eventType: 'job.expired', detail: { reason: 'approval_expired' } },
            {
              topic: WATERFLOW_TOPICS.jobExpired,
              payload: { jobId: job.id, reason: 'approval_expired' },
            },
          );
          if (updated)
            await notifyJob(
              job.ownerId,
              updated,
              'expired',
              'The approval window expired before execution.',
            );
        }
        const claimed: JobRecord[] = [];
        for (let index = 0; index < concurrency; index += 1) {
          const job = await repository.claimNext(at.toISOString(), workerId, 16 * 60_000);
          if (!job) break;
          claimed.push(job);
        }
        await Promise.all(
          claimed.map(async (job) => {
            result.jobsExecuted += 1;
            try {
              const execution = await executeClaimed(job);
              if (execution.status === 'completed') result.jobsCompleted += 1;
              else if (execution.status === 'retry_waiting') result.jobsRetried += 1;
              else result.jobsFailed += 1;
            } catch (error) {
              result.jobsFailed += 1;
              result.errors.push(errorDetail(error));
              logger.error('jobs.execution_failed', { jobId: job.id, error });
            }
          }),
        );
        const delivery = await deliverOutbox(bus, outbox, { limit: 50, now: at.toISOString() });
        result.waterflowDelivered = delivery.delivered;
        result.waterflowFailed = delivery.failed;
        result.notificationsCreated = notificationCount - notificationStart;
        const current = await repository.getWorkerState();
        await repository.updateWorkerState({
          state: tickOptions.markRunning ? 'running' : current.state,
          workerId,
          lastTickAt: new Date().toISOString(),
          lastError: result.errors.length ? result.errors[0]! : null,
          processedCount: current.processedCount + result.jobsExecuted,
          startedAt: current.startedAt ?? startedAt,
        });
        result.finishedAt = new Date().toISOString();
        return result;
      } catch (error) {
        const detail = errorDetail(error);
        result.errors.push(detail);
        logger.error('jobs.tick_failed', { error });
        const current = await repository.getWorkerState();
        await repository.updateWorkerState({
          state: 'error',
          workerId,
          lastTickAt: new Date().toISOString(),
          lastError: detail,
          processedCount: current.processedCount,
          startedAt: current.startedAt,
        });
        result.finishedAt = new Date().toISOString();
        return result;
      } finally {
        tickInProgress = false;
      }
    },
  };
  return service;
}

let defaultService: JobService | null = null;
export function getJobService(): JobService {
  defaultService ??= createJobService();
  return defaultService;
}
export function resetJobServiceForTests(): void {
  defaultService = null;
}
