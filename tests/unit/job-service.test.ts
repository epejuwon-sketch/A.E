// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createJobRepository,
  createJobService,
  JobExecutionError,
  type JobHandler,
  type JobService,
} from '@/lib/modules/jobs';
import {
  createNotificationRepository,
  createNotificationService,
  type NotificationService,
} from '@/lib/modules/notifications';
import {
  createOutboxRepository,
  createWaterflowBus,
  type OutboxRepository,
} from '@/lib/modules/waterflow';
import { ValidationError } from '@/lib/platform/errors';

let db: DatabaseSync;
let service: JobService;
let notifications: NotificationService;
let outbox: OutboxRepository;
let clock: string;
let handler: JobHandler;

function advance(ms: number): void {
  clock = new Date(Date.parse(clock) + ms).toISOString();
}

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  clock = '2026-01-01T08:00:00.000Z';
  const nowIso = () => clock;
  const nowDate = () => new Date(clock);
  const repository = createJobRepository({
    db,
    now: nowIso,
  });
  const notificationRepository = createNotificationRepository({
    db,
    now: nowIso,
  });
  notifications = createNotificationService({
    repository: notificationRepository,
    bus: createWaterflowBus(),
  });
  outbox = createOutboxRepository({ db, now: nowIso });
  handler = {
    jobType: 'reminder.deliver',
    execute() {
      return Promise.resolve({
        status: 'completed',
        summary: 'Reminder executed.',
        output: { ok: true },
        externalState: 'not_attempted',
      });
    },
  };
  service = createJobService({
    repository,
    notifications,
    handlers: new Map([['reminder.deliver', handler]]),
    outbox,
    bus: createWaterflowBus(),
    now: nowDate,
    workerId: 'test-worker',
    concurrency: 1,
  });
});

afterEach(() => {
  db.close();
});

describe('durable job execution', () => {
  it('creates, claims, executes and records a completed job', async () => {
    const created = await service.createJob('owner', {
      jobType: 'reminder.deliver',
      payload: { message: 'Drink water' },
    });
    expect(created.job.status).toBe('queued');

    const tick = await service.tick();
    expect(tick.jobsExecuted).toBe(1);
    expect(tick.jobsCompleted).toBe(1);
    const detail = await service.getJob('owner', created.job.id);
    expect(detail).toMatchObject({
      status: 'completed',
      resultSummary: 'Reminder executed.',
      attemptCount: 1,
      result: { ok: true },
    });
    expect(detail?.events.some((event) => event.eventType === 'job.completed')).toBe(true);
    expect(detail?.waterflow.length).toBeGreaterThan(0);
  });

  it('keeps jobs owner-scoped', async () => {
    const created = await service.createJob('owner', {
      jobType: 'reminder.deliver',
      payload: { message: 'Private' },
    });
    await expect(service.getJob('another-owner', created.job.id)).resolves.toBeNull();
    await expect(service.listJobs('another-owner')).resolves.toMatchObject({ total: 0 });
  });

  it('does not execute a consequential job before explicit approval', async () => {
    const created = await service.createJob('owner', {
      jobType: 'reminder.deliver',
      payload: { message: 'Approve me' },
      approvalRequired: true,
    });
    expect(created.job).toMatchObject({ status: 'awaiting_approval', approvalStatus: 'pending' });
    const firstTick = await service.tick();
    expect(firstTick.jobsExecuted).toBe(0);

    const approved = await service.approveJob('owner', created.job.id);
    expect(approved.status).toBe('queued');
    const secondTick = await service.tick();
    expect(secondTick.jobsCompleted).toBe(1);
  });

  it('does not let a caller downgrade a required Cloud approval', async () => {
    const created = await service.createJob('owner', {
      jobType: 'google.cloud.run.deploy',
      payload: {
        projectId: 'demo-project',
        region: 'us-central1',
        serviceName: 'demo',
        image: 'us-docker.pkg.dev/demo/repo/image:tag',
      },
      approvalRequired: false,
    });
    expect(created.job).toMatchObject({
      status: 'awaiting_approval',
      approvalRequired: true,
      approvalStatus: 'pending',
    });
  });

  it('retries a transient failure and then dead-letters it', async () => {
    handler = {
      jobType: 'reminder.deliver',
      execute() {
        return Promise.reject(new JobExecutionError('transient', 'Provider unavailable.', true));
      },
    };
    service = createJobService({
      repository: createJobRepository({
        db,
        now: () => clock,
      }),
      notifications,
      handlers: new Map([['reminder.deliver', handler]]),
      outbox,
      bus: createWaterflowBus(),
      now: () => new Date(clock),
      workerId: 'test-worker',
      concurrency: 1,
    });
    const created = await service.createJob('owner', {
      jobType: 'reminder.deliver',
      payload: { message: 'Will fail' },
      maxRetries: 1,
    });
    const first = await service.tick();
    expect(first.jobsRetried).toBe(1);
    expect((await service.getJob('owner', created.job.id))?.status).toBe('retry_waiting');

    advance(31_000);
    const second = await service.tick();
    expect(second.jobsFailed).toBe(1);
    const failed = await service.getJob('owner', created.job.id);
    expect(failed).toMatchObject({
      status: 'failed',
      lastErrorCode: 'transient',
      deadLettered: true,
    });
    const inbox = await notifications.list('owner');
    expect(inbox.items.some((notification) => notification.title.startsWith('Job failed'))).toBe(
      true,
    );
  });

  it('rejects invalid payloads and contract-only job types', async () => {
    await expect(
      service.createJob('owner', { jobType: 'reminder.deliver', payload: {} }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      service.createJob('owner', { jobType: 'document.generate', payload: {} }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      service.createJob('owner', { jobType: 'not.a.job', payload: {} }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('does not claim a job before its dependency completes', async () => {
    const parent = await service.createJob('owner', {
      jobType: 'reminder.deliver',
      payload: { message: 'Parent' },
    });
    const child = await service.createJob('owner', {
      jobType: 'reminder.deliver',
      payload: { message: 'Child' },
      dependsOn: [parent.job.id],
    });
    expect(child.job.dependsOn).toEqual([parent.job.id]);

    const first = await service.tick();
    expect(first.jobsExecuted).toBe(1);
    expect((await service.getJob('owner', parent.job.id))?.status).toBe('completed');
    expect((await service.getJob('owner', child.job.id))?.status).toBe('queued');

    const second = await service.tick();
    expect(second.jobsExecuted).toBe(1);
    expect((await service.getJob('owner', child.job.id))?.status).toBe('completed');
  });

  it('rejects a dependency that does not exist for this owner', async () => {
    await expect(
      service.createJob('owner', {
        jobType: 'reminder.deliver',
        payload: { message: 'Orphan' },
        dependsOn: ['99999999-9999-4999-8999-999999999999'],
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('deduplicates an idempotency key instead of creating a second job', async () => {
    const first = await service.createJob('owner', {
      jobType: 'reminder.deliver',
      payload: { message: 'Once' },
      idempotencyKey: 'idempotency-key-1',
    });
    const second = await service.createJob('owner', {
      jobType: 'reminder.deliver',
      payload: { message: 'Once' },
      idempotencyKey: 'idempotency-key-1',
    });
    expect(second.deduplicated).toBe(true);
    expect(second.job.id).toBe(first.job.id);
  });

  it('cancels a queued job without inventing execution', async () => {
    const created = await service.createJob('owner', {
      jobType: 'reminder.deliver',
      payload: { message: 'Cancel me' },
    });
    const cancelled = await service.cancelJob('owner', created.job.id);
    expect(cancelled.status).toBe('cancelled');
    const tick = await service.tick();
    expect(tick.jobsExecuted).toBe(0);
  });
});

describe('durable schedules', () => {
  it('queues and executes a schedule when its time arrives', async () => {
    const schedule = await service.createSchedule('owner', {
      jobType: 'reminder.deliver',
      title: 'Morning reminder',
      payload: { message: 'Start the day' },
      scheduleKind: 'daily',
      timeOfDay: '09:00',
      timezone: 'UTC',
      startAt: clock,
      missedPolicy: 'run_once',
    });
    expect(schedule.nextRunAt).toBe('2026-01-01T09:00:00.000Z');

    advance(61 * 60_000);
    const tick = await service.tick();
    expect(tick.schedulesProcessed).toBe(1);
    expect(tick.jobsQueued).toBe(1);

    const detail = await service.getSchedule('owner', schedule.id);
    expect(detail?.runs[0]).toMatchObject({
      status: 'queued',
      scheduledFor: '2026-01-01T09:00:00.000Z',
    });
    expect(detail?.nextRunAt).toBe('2026-01-02T09:00:00.000Z');

    const jobs = await service.listJobs('owner');
    expect(jobs.items[0]).toMatchObject({ jobType: 'reminder.deliver', scheduleId: schedule.id });
  });

  it('pauses and resumes a schedule without losing its next time', async () => {
    const schedule = await service.createSchedule('owner', {
      jobType: 'reminder.deliver',
      title: 'Pausable',
      payload: { message: 'Pause me' },
      scheduleKind: 'daily',
      timeOfDay: '09:00',
      timezone: 'UTC',
      startAt: clock,
    });
    const paused = await service.pauseSchedule('owner', schedule.id);
    expect(paused.status).toBe('paused');
    const resumed = await service.resumeSchedule('owner', schedule.id);
    expect(resumed.status).toBe('active');
    expect(resumed.nextRunAt).toBeTruthy();
  });
});
