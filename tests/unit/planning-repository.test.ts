import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createSqlitePlanRepository,
  type CreatePlanRecordInput,
  type PlanRepository,
} from '@/lib/modules/planning';

function understanding(): CreatePlanRecordInput['understanding'] {
  return {
    kind: 'planning',
    confidence: 0.8,
    intendedOutcome: 'Produce a verified result.',
    requiresPlan: true,
    requirements: [],
    constraints: [],
    expectedDeliverables: ['A result'],
    suggestedCapabilities: ['planning.validate'],
    missingInformation: [],
    clarificationQuestion: null,
    risks: [],
    externalDependencies: [],
    approvalRequirements: [],
    risk: 'low',
    rationale: 'Planning request.',
  };
}

function planInput(overrides: Partial<CreatePlanRecordInput> = {}): CreatePlanRecordInput {
  const taskA = '11111111-1111-4111-8111-111111111111';
  const taskB = '22222222-2222-4222-8222-222222222222';
  return {
    id: '33333333-3333-4333-8333-333333333333',
    conversationId: null,
    sourceMessageId: null,
    originalRequest: 'Plan a small internal task.',
    intendedOutcome: 'Produce a verified result.',
    summary: 'A two-step plan.',
    status: 'awaiting_approval',
    risk: 'low',
    requiresApproval: true,
    provider: 'gemini',
    model: 'gemini-test',
    plannerVersion: '1.0.0',
    executionSupport: 'none',
    correlationId: 'correlation-1',
    idempotencyKey: 'idempotency-1',
    understanding: understanding(),
    context: {
      conversationId: null,
      conversationMessageCount: 0,
      memoryCount: 0,
      documentCount: 0,
      conflictCount: 0,
      sources: [],
      boundedChars: 0,
    },
    tasks: [
      {
        id: taskA,
        key: 'research',
        sequence: 0,
        title: 'Research',
        description: 'Research the input.',
        kind: 'research',
        status: 'ready',
        capabilities: ['planning.validate'],
        inputs: [],
        expectedOutputs: ['Findings'],
        preconditions: [],
        dependsOnTaskIds: [],
        risk: 'low',
        approvalRequired: false,
        optional: false,
        conditional: null,
        estimatedComplexity: 'small',
      },
      {
        id: taskB,
        key: 'review',
        sequence: 1,
        title: 'Review',
        description: 'Review the findings.',
        kind: 'verification',
        status: 'pending',
        capabilities: ['planning.validate'],
        inputs: [],
        expectedOutputs: ['Review'],
        preconditions: [],
        dependsOnTaskIds: [taskA],
        risk: 'low',
        approvalRequired: false,
        optional: false,
        conditional: null,
        estimatedComplexity: 'small',
      },
    ],
    approvals: [
      {
        id: '44444444-4444-4444-8444-444444444444',
        taskId: null,
        scope: 'plan',
        action: 'plan.approve',
        payloadHash: 'hash',
        status: 'pending',
        requestedAt: '2026-01-01T00:00:00.000Z',
        expiresAt: '2026-01-02T00:00:00.000Z',
      },
    ],
    ...overrides,
  };
}

describe('planning repository', () => {
  let db: DatabaseSync;
  let repository: PlanRepository;

  beforeEach(() => {
    db = openDatabase(':memory:');
    runMigrations(db);
    repository = createSqlitePlanRepository({ db });
  });

  afterEach(() => db.close());

  it('persists owner-scoped plans, tasks and dependencies', async () => {
    const created = await repository.create('owner-1', planInput());
    expect(created.tasks).toHaveLength(2);
    expect(created.tasks[1]!.dependencies).toEqual([created.tasks[0]!.id]);
    expect(created.approvals).toHaveLength(1);

    expect(await repository.get('owner-2', created.id)).toBeNull();
    expect(await repository.get('owner-1', created.id)).not.toBeNull();
  });

  it('supports idempotency lookup and listing filters', async () => {
    const created = await repository.create('owner-1', planInput());
    expect((await repository.findByIdempotency('owner-1', 'idempotency-1'))?.id).toBe(created.id);
    expect(await repository.findByIdempotency('owner-2', 'idempotency-1')).toBeNull();
    const listed = await repository.list('owner-1', { status: 'awaiting_approval' });
    expect(listed.total).toBe(1);
    expect(listed.items[0]!.taskCount).toBe(2);
    expect(listed.items[0]!.pendingApprovalCount).toBe(1);
  });

  it('updates task and plan status and reads approvals', async () => {
    const created = await repository.create('owner-1', planInput());
    const updated = await repository.updateTask('owner-1', created.id, created.tasks[0]!.id, {
      status: 'running',
      startedAt: '2026-01-01T00:00:00.000Z',
    });
    expect(updated?.status).toBe('running');
    const approval = created.approvals[0]!;
    const approved = await repository.updateApproval('owner-1', created.id, approval.id, {
      status: 'approved',
      decidedAt: '2026-01-01T00:01:00.000Z',
    });
    expect(approved?.status).toBe('approved');
    expect(await repository.getApproval('owner-2', created.id, approval.id)).toBeNull();
  });

  it('reconciles interrupted tasks without marking them complete', async () => {
    const created = await repository.create('owner-1', planInput());
    await repository.updatePlanStatus('owner-1', created.id, 'running');
    await repository.updateTask('owner-1', created.id, created.tasks[0]!.id, {
      status: 'running',
      startedAt: '2026-01-01T00:00:00.000Z',
    });
    const count = await repository.reconcileInterrupted('owner-1', '2026-01-01T01:00:00.000Z');
    expect(count).toBe(1);
    const refreshed = await repository.get('owner-1', created.id);
    expect(refreshed?.status).toBe('blocked');
    expect(refreshed?.tasks[0]?.status).toBe('blocked');
    expect(refreshed?.tasks[0]?.blockerCode).toBe('interrupted');
  });

  it('does not allow an owner to mutate another owner’s task', async () => {
    const created = await repository.create('owner-1', planInput());
    expect(
      await repository.updateTask('owner-2', created.id, created.tasks[0]!.id, {
        status: 'completed',
      }),
    ).toBeNull();
  });
});
