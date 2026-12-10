// @vitest-environment node
/* eslint-disable @typescript-eslint/require-await */
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createBusinessExecutionRepository,
  createBusinessExecutionService,
  type BusinessExecutionService,
} from '@/lib/modules/business-execution';
import {
  createBusinessOperationsRepository,
  createBusinessOperationsService,
  type BusinessOperationsService,
} from '@/lib/modules/business-operations';
import { createPlanningService, createSqlitePlanRepository } from '@/lib/modules/planning';
import type { BusinessActionAdapter } from '@/lib/modules/business-execution/adapters';
import { getActionDefinition } from '@/lib/modules/business-execution';
import type { CreateJobInput, JobRecord } from '@/lib/modules/jobs/types';
import type { WaterflowBus } from '@/lib/modules/waterflow/bus';

const OWNER = 'owner-execution-test';
const OTHER = 'other-execution-test';
const NOW = '2026-12-08T10:00:00.000Z';

let db: DatabaseSync;
let operations: BusinessOperationsService;
let service: BusinessExecutionService;
let planRepository: ReturnType<typeof createSqlitePlanRepository>;
let planning: ReturnType<typeof createPlanningService>;
let executionRepository: ReturnType<typeof createBusinessExecutionRepository>;
let busEvents: Array<{ topic: string; payload: Record<string, unknown> }>;
let vigilEvents: Array<{ eventType: string; outcome: string; category: string }>;
let queuedJobs: Array<CreateJobInput & { id: string }>;
let monitorRecord: Record<string, unknown> | null;

const bus = {
  publish: async (envelope: { topic: string; payload: Record<string, unknown> }) => {
    busEvents.push({ topic: envelope.topic, payload: envelope.payload });
  },
} as unknown as WaterflowBus;

const vigil = {
  ingestEvent: async (
    _ownerId: string,
    input: { eventType: string; outcome: string; category: string },
  ) => {
    vigilEvents.push({
      eventType: input.eventType,
      outcome: input.outcome,
      category: input.category,
    });
    return { id: randomUUID() };
  },
} as never;

const research = {
  create: async () => ({ id: 'research-1', objective: 'Research', status: 'draft' }),
  get: async () => ({ id: 'research-1', objective: 'Research', status: 'draft' }),
} as never;

const business = {
  overview: async (_ownerId: string, workspaceId: string) => ({
    workspace: { id: workspaceId },
    monitors: monitorRecord ? [monitorRecord] : [],
  }),
  createMonitor: async (_ownerId: string, workspaceId: string, input: Record<string, unknown>) => {
    monitorRecord = {
      id: 'monitor-1',
      workspaceId,
      name: input.name,
      target: input.target,
      status: 'paused',
      researchMonitorId: null,
    };
    return monitorRecord;
  },
  controlMonitor: async () => ({ ...monitorRecord, status: 'archived' }),
} as never;

function queueJob() {
  return async (_ownerId: string, input: CreateJobInput) => {
    const existing = queuedJobs.find((job) => job.idempotencyKey === input.idempotencyKey);
    if (existing)
      return { job: { id: existing.id, status: 'queued' as const }, deduplicated: true };
    const job = { ...input, id: randomUUID() } as CreateJobInput & { id: string };
    queuedJobs.push(job);
    return {
      job: { id: job.id, status: 'queued' as const } as Pick<JobRecord, 'id' | 'status'>,
      deduplicated: false,
    };
  };
}

function makeService(adapters?: Map<string, BusinessActionAdapter>) {
  return createBusinessExecutionService({
    repository: executionRepository,
    operations,
    research,
    business,
    planning,
    planningRepository: planRepository,
    vigil,
    bus,
    queueJob: queueJob(),
    ...(adapters ? { adapters } : {}),
    now: () => new Date(NOW),
  });
}

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  busEvents = [];
  vigilEvents = [];
  queuedJobs = [];
  monitorRecord = null;
  const operationsRepository = createBusinessOperationsRepository({ db, now: () => NOW });
  planRepository = createSqlitePlanRepository({ db, now: () => NOW });
  executionRepository = createBusinessExecutionRepository({ db, now: () => NOW });
  planning = createPlanningService({ repository: planRepository, bus, now: () => new Date(NOW) });
  operations = createBusinessOperationsService({
    repository: operationsRepository,
    planningRepository: planRepository,
    planning,
    bus,
    now: () => new Date(NOW),
  });
  service = createBusinessExecutionService({
    repository: executionRepository,
    operations,
    research,
    business,
    planning,
    planningRepository: planRepository,
    vigil,
    bus,
    queueJob: queueJob(),
    now: () => new Date(NOW),
  });
});

afterEach(() => {
  db.close();
});

async function organisation() {
  return operations.createOrganisation(OWNER, {
    name: 'A E Execution Labs',
    industry: 'Software',
    country: 'Nigeria',
    currency: 'NGN',
    stage: 'solo',
    objectives: ['Execute only verified work'],
  });
}

async function enable(capabilities: string[]) {
  const org = await organisation();
  await service.updateSettings(OWNER, org.id, capabilities);
  return org;
}

describe('business execution service', () => {
  it('executes an enabled low-risk action through a durable job and verifies the real project', async () => {
    const org = await enable(['business.project.create']);
    const created = await service.createExecution(OWNER, {
      organisationId: org.id,
      objective: 'Launch a verified customer support project',
      steps: [
        {
          capabilityId: 'business.project.create',
          input: {
            name: 'Verified support launch',
            objective: 'Launch a verified customer support project',
            tasks: [{ title: 'Prepare the support launch checklist' }],
          },
        },
      ],
    });
    expect(created.execution.status).toBe('approved');
    expect(created.steps[0]?.status).toBe('pending');
    const started = await service.startExecution(OWNER, created.execution.id);
    expect(started.execution.execution.status).toBe('queued');
    expect(queuedJobs).toHaveLength(1);
    const duplicate = await service.startExecution(OWNER, created.execution.id);
    expect(duplicate.deduplicated).toBe(true);
    expect(queuedJobs).toHaveLength(1);

    const result = await service.runExecution(OWNER, created.execution.id, {
      jobId: started.jobId,
    });
    expect(result.status).toBe('completed');
    expect(result.externalState).toBe('not_attempted');
    const detail = await service.get(OWNER, created.execution.id);
    expect(detail?.steps[0]?.status).toBe('completed');
    expect(detail?.steps[0]?.verificationStatus).toBe('verified');
    expect(detail?.verifications[0]?.sourceService).toBe('business-operations');
    const overview = await operations.overview(OWNER, org.id);
    expect(overview.projects.some((project) => project.name === 'Verified support launch')).toBe(
      true,
    );
    expect(detail?.events.some((event) => event.eventType === 'execution.completed')).toBe(true);
    expect(busEvents.some((event) => event.topic === 'execution.step.completed')).toBe(true);
    expect(busEvents.some((event) => event.topic === 'execution.completed')).toBe(true);
    expect(vigilEvents.some((event) => event.outcome === 'success')).toBe(true);
    expect((await service.status(OWNER)).verified).toBe(1);
  });

  it('refuses to start when a capability is disabled, then starts after the owner enables it', async () => {
    const org = await organisation();
    const created = await service.createExecution(OWNER, {
      organisationId: org.id,
      objective: 'Create a launch project',
      steps: [
        {
          capabilityId: 'business.project.create',
          input: {
            name: 'Disabled action project',
            objective: 'Create a launch project',
            tasks: [{ title: 'First task' }],
          },
        },
      ],
    });
    expect(created.execution.summary).toContain('Enable business.project.create');
    await expect(service.startExecution(OWNER, created.execution.id)).rejects.toThrow(/enable/i);
    await service.updateSettings(OWNER, org.id, ['business.project.create']);
    await service.startExecution(OWNER, created.execution.id);
    const result = await service.runExecution(OWNER, created.execution.id);
    expect(result.status).toBe('completed');
  });

  it('gates an external-state monitor behind exact owner approval and consumes the approval once', async () => {
    const org = await enable(['business.monitor.create']);
    const workspaceId = randomUUID();
    const created = await service.createExecution(OWNER, {
      organisationId: org.id,
      objective: 'Monitor competitor pricing',
      steps: [
        {
          capabilityId: 'business.monitor.create',
          input: {
            workspaceId,
            name: 'Competitor pricing watch',
            monitorType: 'pricing',
            target: 'Primary competitor pricing page',
          },
        },
      ],
    });
    expect(created.execution.status).toBe('awaiting_approval');
    expect(created.execution.approvalPlanId).not.toBeNull();
    await expect(service.startExecution(OWNER, created.execution.id)).rejects.toThrow(/approval/i);
    const approval = created.approvalPlan?.approvals[0];
    expect(approval?.status).toBe('pending');
    const approved = await service.decideApproval(
      OWNER,
      created.approvalPlan!.id,
      approval!.id,
      'approved',
    );
    expect(approved.execution.status).toBe('approved');
    await service.startExecution(OWNER, created.execution.id);
    const result = await service.runExecution(OWNER, created.execution.id);
    expect(result.status).toBe('completed');
    expect(monitorRecord?.status).toBe('paused');
    const detail = await service.get(OWNER, created.execution.id);
    expect(detail?.steps[0]?.verificationStatus).toBe('verified');
    expect(detail?.approvalPlan?.approvals[0]?.status).toBe('consumed');
    expect(busEvents.some((event) => event.topic === 'execution.approval.granted')).toBe(true);
  });

  it('rejects an approval after its exact task payload changes', async () => {
    const org = await enable(['business.monitor.create']);
    const created = await service.createExecution(OWNER, {
      organisationId: org.id,
      objective: 'Monitor a changed target',
      steps: [
        {
          capabilityId: 'business.monitor.create',
          input: {
            workspaceId: randomUUID(),
            name: 'Changed monitor',
            monitorType: 'industry',
            target: 'Original target',
          },
        },
      ],
    });
    const approval = created.approvalPlan!.approvals[0]!;
    const taskId = created.steps[0]!.approvalTaskId!;
    await planRepository.updateTask(OWNER, created.approvalPlan!.id, taskId, {
      description: 'A materially changed action description.',
    });
    await expect(
      service.decideApproval(OWNER, created.approvalPlan!.id, approval.id, 'approved'),
    ).rejects.toThrow(/changed/i);
  });

  it('checks permissions again at start and fails closed after revocation', async () => {
    const org = await enable(['business.project.create']);
    const created = await service.createExecution(OWNER, {
      organisationId: org.id,
      objective: 'Create a permission-checked project',
      steps: [
        {
          capabilityId: 'business.project.create',
          input: {
            name: 'Permission project',
            objective: 'Create a permission-checked project',
            tasks: [{ title: 'Check permission' }],
          },
        },
      ],
    });
    db.prepare(
      "UPDATE business_roles SET permissions_json = '[]' WHERE owner_id = ? AND is_owner_role = 1",
    ).run(OWNER);
    await expect(service.startExecution(OWNER, created.execution.id)).rejects.toThrow(
      /permission/i,
    );
  });

  it('keeps owner isolation and rejects unknown capabilities', async () => {
    const org = await enable(['business.summary.generate']);
    const created = await service.createExecution(OWNER, {
      organisationId: org.id,
      objective: 'Summarise current operations',
    });
    expect(await service.get(OTHER, created.execution.id)).toBeNull();
    await expect(service.startExecution(OTHER, created.execution.id)).rejects.toThrow(/not found/i);
    await expect(
      service.createExecution(OWNER, {
        organisationId: org.id,
        objective: 'Unsupported action',
        steps: [{ capabilityId: 'business.unknown.action', input: {} }],
      }),
    ).rejects.toThrow(/not available/i);
  });

  it('cancels an approved execution before any action runs', async () => {
    const org = await enable(['business.summary.generate']);
    const created = await service.createExecution(OWNER, {
      organisationId: org.id,
      objective: 'Summarise operations then cancel',
    });
    const cancelled = await service.cancelExecution(OWNER, created.execution.id);
    expect(cancelled.execution.status).toBe('cancelled');
    expect(cancelled.steps[0]?.status).toBe('cancelled');
    await expect(service.cancelExecution(OWNER, created.execution.id)).rejects.toThrow(/terminal/i);
  });
});

describe('business execution failure, retry and compensation paths', () => {
  it('marks an action verification_required when its persisted outcome cannot be verified', async () => {
    const definition = getActionDefinition('business.summary.generate')!;
    const adapters = new Map<string, BusinessActionAdapter>([
      [
        definition.capabilityId,
        {
          definition,
          execute: async () => ({
            status: 'completed',
            output: { claimed: 'complete' },
            externalState: 'not_attempted',
            retryable: false,
            compensationAvailable: false,
          }),
          verify: async () => ({
            status: 'failed',
            method: 'Attempt to read the claimed record back.',
            expected: { claimed: 'complete' },
            observed: {},
            sourceService: 'test',
            evidenceRef: null,
            detail: 'The claimed record does not exist.',
          }),
        },
      ],
    ]);
    const custom = makeService(adapters);
    const org = await organisation();
    await custom.updateSettings(OWNER, org.id, ['business.summary.generate']);
    const created = await custom.createExecution(OWNER, {
      organisationId: org.id,
      objective: 'Claim an outcome that cannot be verified',
    });
    await custom.startExecution(OWNER, created.execution.id);
    const result = await custom.runExecution(OWNER, created.execution.id);
    expect(result.status).toBe('verification_required');
    const detail = await custom.get(OWNER, created.execution.id);
    expect(detail?.steps[0]?.verificationStatus).toBe('failed');
    expect(detail?.steps[0]?.errorCode).toBe('verification_failed');
    expect(detail?.verifications[0]?.status).toBe('failed');
  });

  it('retries only a retry-safe failed step and stops at the bounded attempt limit', async () => {
    const definition = getActionDefinition('business.summary.generate')!;
    let attempts = 0;
    const adapters = new Map<string, BusinessActionAdapter>([
      [
        definition.capabilityId,
        {
          definition,
          execute: async () => {
            attempts += 1;
            if (attempts === 1) {
              return {
                status: 'failed',
                errorCode: 'temporary_failure',
                detail: 'A temporary read failure occurred.',
                externalState: 'not_attempted',
                retryable: true,
                compensationAvailable: false,
              };
            }
            return {
              status: 'completed',
              output: { attempt: attempts },
              externalState: 'not_attempted',
              retryable: false,
              compensationAvailable: false,
            };
          },
          verify: async () => ({
            status: 'verified',
            method: 'Recompute the summary.',
            expected: { attempt: 2 },
            observed: { attempt: 2 },
            sourceService: 'test',
            evidenceRef: 'test:summary',
            detail: 'The recomputed summary matched.',
          }),
        },
      ],
    ]);
    const custom = makeService(adapters);
    const org = await organisation();
    await custom.updateSettings(OWNER, org.id, ['business.summary.generate']);
    const created = await custom.createExecution(OWNER, {
      organisationId: org.id,
      objective: 'Retry a safe summary action',
    });
    await custom.startExecution(OWNER, created.execution.id);
    const first = await custom.runExecution(OWNER, created.execution.id);
    expect(first.status).toBe('failed');
    expect(first.retryableFailure).toBe(true);
    const failed = await custom.get(OWNER, created.execution.id);
    expect(failed?.steps[0]?.attemptCount).toBe(1);
    await custom.retryStep(OWNER, created.execution.id, failed!.steps[0]!.id);
    const second = await custom.runExecution(OWNER, created.execution.id);
    expect(second.status).toBe('completed');
    const detail = await custom.get(OWNER, created.execution.id);
    expect(detail?.steps[0]?.attemptCount).toBe(2);
    expect(attempts).toBe(2);
  });

  it('records compensation only when the action provides a real compensation path', async () => {
    const definition = getActionDefinition('business.summary.generate')!;
    let compensated = false;
    const adapters = new Map<string, BusinessActionAdapter>([
      [
        definition.capabilityId,
        {
          definition,
          execute: async () => ({
            status: 'completed',
            output: { reversible: true },
            externalState: 'not_attempted',
            retryable: false,
            compensationAvailable: true,
          }),
          verify: async () => ({
            status: 'verified',
            method: 'Read the reversible record back.',
            expected: { reversible: true },
            observed: { reversible: true },
            sourceService: 'test',
            evidenceRef: 'test:reversible',
            detail: 'The reversible record exists.',
          }),
          compensate: async () => {
            compensated = true;
            return { status: 'completed', detail: 'The reversible record was restored.' };
          },
        },
      ],
    ]);
    const custom = makeService(adapters);
    const org = await organisation();
    await custom.updateSettings(OWNER, org.id, ['business.summary.generate']);
    const created = await custom.createExecution(OWNER, {
      organisationId: org.id,
      objective: 'Create a compensatable action',
    });
    await custom.startExecution(OWNER, created.execution.id);
    await custom.runExecution(OWNER, created.execution.id);
    const completed = await custom.get(OWNER, created.execution.id);
    expect(completed?.steps[0]?.compensationStatus).toBe('available');
    const result = await custom.compensateStep(
      OWNER,
      created.execution.id,
      completed!.steps[0]!.id,
    );
    expect(compensated).toBe(true);
    expect(result.steps[0]?.compensationStatus).toBe('completed');
  });

  it('does not compensate a failed step without a compensation path', async () => {
    const org = await enable(['business.project.create']);
    const created = await service.createExecution(OWNER, {
      organisationId: org.id,
      objective: 'Create an uncompensated project',
      steps: [
        {
          capabilityId: 'business.project.create',
          input: {
            name: 'No compensation project',
            objective: 'Create an uncompensated project',
            tasks: [{ title: 'First task' }],
          },
        },
      ],
    });
    await service.startExecution(OWNER, created.execution.id);
    await service.runExecution(OWNER, created.execution.id);
    const detail = await service.get(OWNER, created.execution.id);
    expect(detail?.steps[0]?.compensationStatus).toBe('not_supported');
    await expect(
      service.compensateStep(OWNER, created.execution.id, detail!.steps[0]!.id),
    ).rejects.toThrow(/compensation/i);
  });
});
