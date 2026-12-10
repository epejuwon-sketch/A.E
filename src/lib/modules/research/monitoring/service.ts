import { getServerEnv } from '@/lib/platform/env';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';
import {
  createEnvelope,
  WATERFLOW_TOPICS,
  type WaterflowTopic,
} from '@/lib/modules/waterflow/events';
import type { CreateScheduleInput, JobSchedule } from '@/lib/modules/jobs/types';

import { buildResearchPlan } from '../classification';
import { assertResearchRateLimit } from '../limits';
import type { ResearchService } from '../service';
import { getResearchService } from '../service';
import type {
  CreateResearchMonitorInput,
  ResearchDetail,
  ResearchDiscoveryChangeKind,
  ResearchMonitor,
  ResearchMonitorDetail,
  ResearchMonitorListResult,
  ResearchMonitorRun,
  ResearchMonitorRunResult,
  ResearchMonitorScheduleInput,
  ResearchScope,
  ResearchSourceRecord,
  UpdateResearchMonitorInput,
} from '../types';
import {
  getMonitoringRepository,
  type MonitoringRepository,
  type UpdateMonitorRecordInput,
} from './repository';

export interface MonitoringResearchPort {
  create: ResearchService['create'];
  run: ResearchService['run'];
  get: ResearchService['get'];
}

export interface MonitoringJobsPort {
  createSchedule(ownerId: string, input: CreateScheduleInput): Promise<JobSchedule>;
  updateSchedule(ownerId: string, id: string, input: CreateScheduleInput): Promise<JobSchedule>;
  pauseSchedule(ownerId: string, id: string): Promise<JobSchedule>;
  resumeSchedule(ownerId: string, id: string): Promise<JobSchedule>;
  cancelSchedule(ownerId: string, id: string): Promise<JobSchedule>;
}

export interface MonitoringServiceOptions {
  repository?: MonitoringRepository;
  research?: MonitoringResearchPort;
  jobs?: MonitoringJobsPort;
  bus?: WaterflowBus;
  now?: () => Date;
}

export interface RunMonitorOptions {
  trigger?: 'manual' | 'schedule';
  jobId?: string | null;
}

export interface MonitoringService {
  create(ownerId: string, input: CreateResearchMonitorInput): Promise<ResearchMonitorDetail>;
  list(ownerId: string): Promise<ResearchMonitorListResult>;
  get(ownerId: string, monitorId: string): Promise<ResearchMonitorDetail | null>;
  update(
    ownerId: string,
    monitorId: string,
    input: UpdateResearchMonitorInput,
  ): Promise<ResearchMonitorDetail>;
  pause(ownerId: string, monitorId: string): Promise<ResearchMonitor>;
  resume(ownerId: string, monitorId: string): Promise<ResearchMonitor>;
  remove(ownerId: string, monitorId: string): Promise<void>;
  run(
    ownerId: string,
    monitorId: string,
    options?: RunMonitorOptions,
  ): Promise<ResearchMonitorRunResult>;
  status(ownerId: string): Promise<{
    total: number;
    active: number;
    paused: number;
    error: number;
    due: number;
  }>;
}

function iso(value: Date): string {
  return value.toISOString();
}

function mergeScope(base: ResearchScope, patch: Partial<ResearchScope> | undefined): ResearchScope {
  if (!patch) return base;
  return {
    geographic: patch.geographic === undefined ? base.geographic : patch.geographic,
    timeRange: patch.timeRange === undefined ? base.timeRange : patch.timeRange,
    freshness: patch.freshness ?? base.freshness,
    sourceCategories: patch.sourceCategories ?? base.sourceCategories,
    notes: patch.notes ?? base.notes,
  };
}

function sourceKey(source: ResearchSourceRecord): string {
  if (source.canonicalUrl) return `url:${source.canonicalUrl}`;
  if (source.url?.startsWith('http')) return `url:${source.url}`;
  return `internal:${source.kind}:${source.title.toLowerCase().slice(0, 300)}`;
}

function scheduleInputFor(
  monitor: Pick<ResearchMonitor, 'title' | 'objective'>,
  schedule: ResearchMonitorScheduleInput,
  env: ReturnType<typeof getServerEnv>,
  now: Date,
): CreateScheduleInput {
  const cadence = schedule.cadence;
  if (cadence === 'manual') {
    throw new ValidationError('A manual monitor does not create a recurring schedule.');
  }
  return {
    jobType: 'research.monitor',
    title: `Research monitor: ${monitor.title}`,
    description: `Run the monitored investigation: ${monitor.objective}`,
    payload: {},
    scheduleKind: cadence,
    intervalMinutes: cadence === 'interval' ? (schedule.intervalMinutes ?? 1_440) : null,
    timeOfDay: ['daily', 'weekly', 'monthly'].includes(cadence)
      ? (schedule.timeOfDay ?? '08:00')
      : null,
    dayOfWeek: cadence === 'weekly' ? (schedule.dayOfWeek ?? 1) : null,
    dayOfMonth: cadence === 'monthly' ? (schedule.dayOfMonth ?? 1) : null,
    timezone: schedule.timezone ?? env.A_E_OWNER_TIME_ZONE,
    startAt: schedule.startAt ?? iso(now),
    endAt: schedule.endAt ?? null,
    missedPolicy: 'skip',
    priority: 0,
    maxRetries: 1,
    timeoutMs: 300_000,
    approvalRequired: false,
    notifyOn: 'always',
  };
}

function validateMonitorObjective(value: string): string {
  const objective = value.trim();
  if (objective.length < 3) throw new ValidationError('A monitoring objective is required.');
  if (objective.length > 2_000) throw new ValidationError('The monitoring objective is too long.');
  return objective;
}

function changeSummaryFor(input: {
  newSources: number;
  updatedSources: number;
  newFindings: number;
  knownSources: number;
  status: ResearchDetail['status'];
}): string {
  const parts: string[] = [];
  if (input.newSources > 0) {
    parts.push(`${input.newSources} new source${input.newSources === 1 ? '' : 's'}`);
  }
  if (input.updatedSources > 0) {
    parts.push(`${input.updatedSources} changed source${input.updatedSources === 1 ? '' : 's'}`);
  }
  if (input.newFindings > 0) {
    parts.push(`${input.newFindings} new finding${input.newFindings === 1 ? '' : 's'}`);
  }
  if (parts.length === 0) {
    if (input.status === 'blocked') {
      return 'No new public information was detected. The run was blocked before external retrieval completed.';
    }
    return input.knownSources > 0
      ? 'No new public information was detected. Previously indexed sources were re-checked.'
      : 'No new public information was detected. No external source was available to compare.';
  }
  const suffix =
    input.status === 'blocked'
      ? ' The run was blocked before completing external retrieval.'
      : input.status === 'needs_review'
        ? ' Some evidence remains uncertain; review the report before acting.'
        : '';
  return `Detected ${parts.join(', ')}.${suffix}`;
}

export function createMonitoringService(options: MonitoringServiceOptions = {}): MonitoringService {
  const repository = options.repository ?? getMonitoringRepository();
  const research = options.research ?? getResearchService();
  const bus = options.bus ?? waterflow;
  const now = options.now ?? (() => new Date());
  const env = getServerEnv();

  async function jobs(): Promise<MonitoringJobsPort> {
    if (options.jobs) return options.jobs;
    const { getJobService } = await import('@/lib/modules/jobs');
    return getJobService();
  }

  function publish(topic: WaterflowTopic, payload: Record<string, unknown>): void {
    void bus.publish(createEnvelope(topic, 'research.monitoring', payload));
  }

  async function detailFor(
    ownerId: string,
    monitor: ResearchMonitor,
  ): Promise<ResearchMonitorDetail> {
    const [runs, discoveries] = await Promise.all([
      repository.listRuns(ownerId, monitor.id, 20),
      repository.listDiscoveries(ownerId, monitor.id, 100),
    ]);
    return { ...monitor, runs, discoveries };
  }

  async function getOrThrow(ownerId: string, monitorId: string): Promise<ResearchMonitor> {
    const monitor = await repository.getMonitor(ownerId, monitorId);
    if (!monitor) throw new NotFoundError('Research monitor not found.');
    return monitor;
  }

  async function createSchedule(
    ownerId: string,
    monitor: ResearchMonitor,
    schedule: ResearchMonitorScheduleInput,
  ): Promise<JobSchedule | null> {
    if (schedule.cadence === 'manual') return null;
    const service = await jobs();
    return service.createSchedule(ownerId, {
      ...scheduleInputFor(monitor, schedule, env, now()),
      payload: { monitorId: monitor.id },
    });
  }

  async function create(
    ownerId: string,
    input: CreateResearchMonitorInput,
  ): Promise<ResearchMonitorDetail> {
    assertResearchRateLimit(ownerId);
    const objective = validateMonitorObjective(input.objective);
    const existing = await repository.listMonitors(ownerId);
    if (existing.length >= env.A_E_RESEARCH_MAX_MONITORS) {
      throw new ValidationError(
        `The monitor limit of ${env.A_E_RESEARCH_MAX_MONITORS} has been reached. Archive an old monitor first.`,
      );
    }
    const plan = buildResearchPlan(objective);
    if (input.mode) plan.mode = input.mode;
    if (input.scope) plan.scope = mergeScope(plan.scope, input.scope);
    const at = iso(now());
    const monitor = await repository.createMonitor({
      id: crypto.randomUUID(),
      ownerId,
      title: input.title?.trim().slice(0, 200) || plan.title,
      objective,
      researchType: plan.researchType,
      discoveryKind: plan.discoveryKind ?? 'general',
      mode: plan.mode,
      scope: plan.scope,
      cadence: input.schedule?.cadence ?? 'manual',
      scheduleId: null,
      status: 'active',
      nextRunAt: null,
      createdAt: at,
      updatedAt: at,
    });
    let withSchedule = monitor;
    if (input.schedule && input.schedule.cadence !== 'manual') {
      try {
        const schedule = await createSchedule(ownerId, monitor, input.schedule);
        withSchedule = await repository.updateMonitor(ownerId, monitor.id, {
          scheduleId: schedule?.id ?? null,
          nextRunAt: schedule?.nextRunAt ?? null,
          updatedAt: iso(now()),
        });
      } catch (error) {
        await repository.updateMonitor(ownerId, monitor.id, {
          status: 'error',
          lastChangeSummary: 'The recurring schedule could not be created.',
          updatedAt: iso(now()),
        });
        throw error;
      }
    }
    publish(WATERFLOW_TOPICS.researchMonitorCreated, {
      monitorId: withSchedule.id,
      cadence: withSchedule.cadence,
      researchType: withSchedule.researchType,
      discoveryKind: withSchedule.discoveryKind,
      scheduled: Boolean(withSchedule.scheduleId),
    });
    return detailFor(ownerId, withSchedule);
  }

  async function update(
    ownerId: string,
    monitorId: string,
    input: UpdateResearchMonitorInput,
  ): Promise<ResearchMonitorDetail> {
    const monitor = await getOrThrow(ownerId, monitorId);
    if (monitor.status === 'archived') {
      throw new ConflictError('Archived monitors cannot be edited.');
    }
    const objective = input.objective
      ? validateMonitorObjective(input.objective)
      : monitor.objective;
    const plan = input.objective ? buildResearchPlan(objective) : null;
    const scope = plan
      ? mergeScope(plan.scope, input.scope)
      : mergeScope(monitor.scope, input.scope);
    const patch: UpdateMonitorRecordInput = {
      title: input.title?.trim().slice(0, 200) || monitor.title,
      objective,
      mode: input.mode ?? plan?.mode ?? monitor.mode,
      scope,
      updatedAt: iso(now()),
    };
    let updated = await repository.updateMonitor(ownerId, monitorId, patch);
    if (input.schedule) {
      const service = await jobs();
      if (input.schedule.cadence === 'manual') {
        if (monitor.scheduleId) await service.cancelSchedule(ownerId, monitor.scheduleId);
        updated = await repository.updateMonitor(ownerId, monitorId, {
          cadence: 'manual',
          scheduleId: null,
          nextRunAt: null,
          updatedAt: iso(now()),
        });
      } else if (monitor.scheduleId) {
        const schedule = await service.updateSchedule(ownerId, monitor.scheduleId, {
          ...scheduleInputFor(updated, input.schedule, env, now()),
          payload: { monitorId },
        });
        updated = await repository.updateMonitor(ownerId, monitorId, {
          cadence: input.schedule.cadence,
          nextRunAt: schedule.nextRunAt,
          updatedAt: iso(now()),
        });
      } else {
        const schedule = await createSchedule(ownerId, updated, input.schedule);
        updated = await repository.updateMonitor(ownerId, monitorId, {
          cadence: input.schedule.cadence,
          scheduleId: schedule?.id ?? null,
          nextRunAt: schedule?.nextRunAt ?? null,
          updatedAt: iso(now()),
        });
      }
    }
    publish(WATERFLOW_TOPICS.researchMonitorUpdated, {
      monitorId,
      cadence: updated.cadence,
      status: updated.status,
    });
    return detailFor(ownerId, updated);
  }

  async function pause(ownerId: string, monitorId: string): Promise<ResearchMonitor> {
    const monitor = await getOrThrow(ownerId, monitorId);
    if (monitor.scheduleId) {
      const service = await jobs();
      await service.pauseSchedule(ownerId, monitor.scheduleId);
    }
    const updated = await repository.updateMonitor(ownerId, monitorId, {
      status: 'paused',
      nextRunAt: null,
      updatedAt: iso(now()),
    });
    publish(WATERFLOW_TOPICS.researchMonitorPaused, { monitorId });
    return updated;
  }

  async function resume(ownerId: string, monitorId: string): Promise<ResearchMonitor> {
    const monitor = await getOrThrow(ownerId, monitorId);
    if (monitor.status === 'archived') throw new ConflictError('Archived monitors cannot resume.');
    let nextRunAt = monitor.nextRunAt;
    if (monitor.scheduleId) {
      const service = await jobs();
      const schedule = await service.resumeSchedule(ownerId, monitor.scheduleId);
      nextRunAt = schedule.nextRunAt;
    }
    const updated = await repository.updateMonitor(ownerId, monitorId, {
      status: 'active',
      nextRunAt,
      consecutiveFailures: 0,
      updatedAt: iso(now()),
    });
    publish(WATERFLOW_TOPICS.researchMonitorResumed, { monitorId });
    return updated;
  }

  async function remove(ownerId: string, monitorId: string): Promise<void> {
    const monitor = await getOrThrow(ownerId, monitorId);
    if (monitor.scheduleId) {
      const service = await jobs();
      await service.cancelSchedule(ownerId, monitor.scheduleId).catch((error: unknown) => {
        logger.warn('research.monitor_schedule_cancel_failed', { monitorId, error });
      });
    }
    await repository.updateMonitor(ownerId, monitorId, {
      status: 'archived',
      nextRunAt: null,
      archivedAt: iso(now()),
      updatedAt: iso(now()),
    });
    publish(WATERFLOW_TOPICS.researchMonitorArchived, { monitorId });
  }

  async function run(
    ownerId: string,
    monitorId: string,
    runOptions: RunMonitorOptions = {},
  ): Promise<ResearchMonitorRunResult> {
    assertResearchRateLimit(ownerId);
    const monitor = await getOrThrow(ownerId, monitorId);
    if (monitor.status === 'archived') {
      throw new ConflictError('Archived monitors cannot run.');
    }
    const active = await repository.activeRun(ownerId, monitorId);
    if (active) {
      const age = now().getTime() - new Date(active.startedAt).getTime();
      if (age < 30 * 60_000) {
        throw new ConflictError('This monitor already has a running investigation.');
      }
      await repository.updateRun(ownerId, active.id, {
        status: 'failed',
        errorCode: 'monitor_run_interrupted',
        changeSummary: 'The previous run was interrupted before it could complete.',
        completedAt: iso(now()),
      });
    }
    const known = await repository.knownSources(ownerId, monitorId);
    const startedAt = iso(now());
    const run = await repository.createRun({
      id: crypto.randomUUID(),
      monitorId,
      ownerId,
      researchId: null,
      status: 'running',
      trigger: runOptions.trigger ?? 'manual',
      jobId: runOptions.jobId ?? null,
      knownSourceCount: known.size,
      newSourceCount: 0,
      updatedSourceCount: 0,
      newEvidenceCount: 0,
      newFindingCount: 0,
      changeSummary: 'Investigation started.',
      errorCode: null,
      startedAt,
      completedAt: null,
    });
    publish(WATERFLOW_TOPICS.researchMonitorRunStarted, {
      monitorId,
      runId: run.id,
      trigger: run.trigger,
      knownSourceCount: known.size,
    });

    try {
      const created = await research.create(ownerId, {
        title: `${monitor.title} — ${startedAt.slice(0, 10)}`,
        objective: monitor.objective,
        mode: monitor.mode,
        discoveryKind: monitor.discoveryKind,
        scope: monitor.scope,
        idempotencyKey: crypto.randomUUID(),
      });
      await repository.updateRun(ownerId, run.id, { researchId: created.id });
      const detail = await research.run(ownerId, created.id);
      const changedSourceIds = new Set<string>();
      const seen = new Set<string>();
      let newSources = 0;
      let updatedSources = 0;
      for (const source of detail.sources) {
        const key = sourceKey(source);
        if (seen.has(key)) continue;
        seen.add(key);
        const prior = known.get(key);
        let changeKind: ResearchDiscoveryChangeKind = 'unchanged';
        let isNew = false;
        if (!prior) {
          changeKind = 'new_source';
          isNew = true;
          newSources += 1;
          changedSourceIds.add(source.id);
        } else if (
          prior.contentHash &&
          source.contentHash &&
          prior.contentHash !== source.contentHash
        ) {
          changeKind = 'updated_source';
          updatedSources += 1;
          changedSourceIds.add(source.id);
        }
        const summary =
          changeKind === 'new_source'
            ? 'Newly discovered source, not present in earlier monitor runs.'
            : changeKind === 'updated_source'
              ? 'The source content hash changed since it was last recorded.'
              : 'Already indexed by an earlier monitor run.';
        await repository.createDiscovery({
          id: crypto.randomUUID(),
          monitorId,
          ownerId,
          runId: run.id,
          researchId: detail.id,
          sourceId: source.id,
          sourceKey: key,
          canonicalUrl: source.canonicalUrl ?? source.url,
          title: source.title,
          publisher: source.publisher,
          publishedAt: source.publishedAt,
          firstSeenAt: prior?.firstSeenAt ?? source.retrievedAt ?? startedAt,
          contentHash: source.contentHash,
          changeKind,
          isNew,
          summary,
          createdAt: iso(now()),
        });
      }
      const sourceIdByEvidence = new Map(detail.evidence.map((item) => [item.id, item.sourceId]));
      const newEvidence = detail.evidence.filter(
        (item) => item.createdAt >= startedAt && changedSourceIds.has(item.sourceId),
      );
      const newFindings = detail.findings.filter(
        (item) =>
          item.createdAt >= startedAt &&
          item.evidenceIds.some((evidenceId) => {
            const sourceId = sourceIdByEvidence.get(evidenceId);
            return sourceId ? changedSourceIds.has(sourceId) : false;
          }),
      );
      const status: ResearchMonitorRun['status'] =
        detail.status === 'blocked'
          ? 'blocked'
          : detail.status === 'failed' || detail.status === 'cancelled'
            ? 'failed'
            : 'completed';
      const changeSummary = changeSummaryFor({
        newSources,
        updatedSources,
        newFindings: newFindings.length,
        knownSources: known.size,
        status: detail.status,
      });
      const completed = await repository.updateRun(ownerId, run.id, {
        status,
        knownSourceCount: known.size,
        newSourceCount: newSources,
        updatedSourceCount: updatedSources,
        newEvidenceCount: newEvidence.length,
        newFindingCount: newFindings.length,
        changeSummary,
        errorCode: status === 'blocked' ? 'research_blocked' : null,
        completedAt: iso(now()),
      });
      const failures = status === 'completed' ? 0 : monitor.consecutiveFailures + 1;
      const updatedMonitor = await repository.updateMonitor(ownerId, monitorId, {
        lastRunAt: completed?.completedAt ?? iso(now()),
        lastResearchId: detail.id,
        lastChangeSummary: changeSummary,
        consecutiveFailures: failures,
        status: failures >= 3 ? 'error' : monitor.status === 'paused' ? 'paused' : 'active',
        updatedAt: iso(now()),
      });
      publish(WATERFLOW_TOPICS.researchMonitorRunCompleted, {
        monitorId,
        runId: run.id,
        researchId: detail.id,
        status,
        newSourceCount: newSources,
        updatedSourceCount: updatedSources,
        newFindingCount: newFindings.length,
        changeSummary,
      });
      if (newSources > 0 || updatedSources > 0) {
        publish(WATERFLOW_TOPICS.researchMonitorChangeDetected, {
          monitorId,
          runId: run.id,
          researchId: detail.id,
          newSourceCount: newSources,
          updatedSourceCount: updatedSources,
        });
      }
      return {
        monitor: updatedMonitor,
        run: completed ?? run,
        research: detail,
      };
    } catch (error) {
      logger.warn('research.monitor_run_failed', { monitorId, runId: run.id, error });
      const failed = await repository.updateRun(ownerId, run.id, {
        status: 'failed',
        errorCode: 'monitor_run_failed',
        changeSummary:
          'The monitored investigation failed. No new information is claimed for this run.',
        completedAt: iso(now()),
      });
      const updatedMonitor = await repository.updateMonitor(ownerId, monitorId, {
        lastRunAt: failed?.completedAt ?? iso(now()),
        lastChangeSummary: failed?.changeSummary ?? 'The monitored investigation failed.',
        consecutiveFailures: monitor.consecutiveFailures + 1,
        status: monitor.consecutiveFailures + 1 >= 3 ? 'error' : monitor.status,
        updatedAt: iso(now()),
      });
      publish(WATERFLOW_TOPICS.researchMonitorRunFailed, {
        monitorId,
        runId: run.id,
        reason: 'monitor_run_failed',
      });
      return { monitor: updatedMonitor, run: failed ?? run, research: null };
    }
  }

  return {
    create,
    update,
    pause,
    resume,
    remove,
    run,
    async list(ownerId) {
      const items = await repository.listMonitors(ownerId);
      return { items, total: items.length };
    },
    async get(ownerId, monitorId) {
      const monitor = await repository.getMonitor(ownerId, monitorId);
      return monitor ? detailFor(ownerId, monitor) : null;
    },
    async status(ownerId) {
      const items = await repository.listMonitors(ownerId);
      const at = now().getTime();
      return {
        total: items.length,
        active: items.filter((monitor) => monitor.status === 'active').length,
        paused: items.filter((monitor) => monitor.status === 'paused').length,
        error: items.filter((monitor) => monitor.status === 'error').length,
        due: items.filter(
          (monitor) =>
            monitor.status === 'active' &&
            monitor.nextRunAt !== null &&
            new Date(monitor.nextRunAt).getTime() <= at,
        ).length,
      };
    },
  };
}

let service: MonitoringService | null = null;

export function getMonitoringService(): MonitoringService {
  service ??= createMonitoringService();
  return service;
}

export function resetMonitoringServiceForTests(): void {
  service = null;
}
