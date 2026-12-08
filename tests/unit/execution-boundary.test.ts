/* eslint-disable @typescript-eslint/require-await -- test doubles are intentionally synchronous. */
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createExecutionGateway,
  createSqlitePlanRepository,
  taskApprovalHash,
  type CreatePlanRecordInput,
  type ExecutionAdapter,
  type PlanRepository,
} from '@/lib/modules/planning';

const taskId = '11111111-1111-4111-8111-111111111111';
const secondTaskId = '44444444-4444-4444-8444-444444444444';
const planId = '22222222-2222-4222-8222-222222222222';
const approvalId = '33333333-3333-4333-8333-333333333333';

const task = {
  id: taskId,
  key: 'verify',
  sequence: 0,
  title: 'Verify the result',
  description: 'Run the verification step.',
  kind: 'verification' as const,
  status: 'ready' as const,
  capabilities: ['planning.validate'],
  inputs: [],
  expectedOutputs: ['Verification result'],
  preconditions: [],
  dependsOnTaskIds: [],
  risk: 'low' as const,
  approvalRequired: true,
  optional: false,
  conditional: null,
  estimatedComplexity: 'small' as const,
};

function planInput(
  tasks: CreatePlanRecordInput['tasks'] = [task],
  approvals: CreatePlanRecordInput['approvals'] = [
    {
      id: approvalId,
      taskId,
      scope: 'task',
      action: 'task.execute',
      payloadHash: taskApprovalHash(task),
      status: 'approved',
      requestedAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2099-01-02T00:00:00.000Z',
    },
  ],
): CreatePlanRecordInput {
  return {
    id: planId,
    conversationId: null,
    sourceMessageId: null,
    originalRequest: 'Verify the result.',
    intendedOutcome: 'A verified result.',
    summary: 'One verification task.',
    status: 'ready',
    risk: 'medium',
    requiresApproval: true,
    provider: 'gemini',
    model: 'gemini-test',
    plannerVersion: '1.0.0',
    executionSupport: 'none',
    correlationId: 'correlation-1',
    idempotencyKey: null,
    understanding: {
      kind: 'planning',
      confidence: 0.8,
      intendedOutcome: 'A verified result.',
      requiresPlan: true,
      requirements: [],
      constraints: [],
      expectedDeliverables: [],
      suggestedCapabilities: [],
      missingInformation: [],
      clarificationQuestion: null,
      risks: [],
      externalDependencies: [],
      approvalRequirements: [],
      risk: 'medium',
      rationale: 'Planning request.',
    },
    context: {
      conversationId: null,
      conversationMessageCount: 0,
      memoryCount: 0,
      documentCount: 0,
      conflictCount: 0,
      sources: [],
      boundedChars: 0,
    },
    tasks,
    approvals,
  };
}

describe('execution boundary', () => {
  let db: DatabaseSync;
  let repository: PlanRepository;

  beforeEach(async () => {
    db = openDatabase(':memory:');
    runMigrations(db);
    repository = createSqlitePlanRepository({ db });
    await repository.create('owner-1', planInput());
  });

  afterEach(() => db.close());

  it('never claims execution when no adapter is installed', async () => {
    const gateway = createExecutionGateway({ repository, adapters: [] });
    await expect(
      gateway.execute('owner-1', planId, taskId, {
        idempotencyKey: 'execution-key-1',
        approvalId,
      }),
    ).rejects.toThrow(/No execution adapter/i);
    const plan = await repository.get('owner-1', planId);
    expect(plan?.tasks[0]?.status).toBe('ready');
  });

  it('requires an explicit approval for an approval-gated task', async () => {
    const adapter: ExecutionAdapter = {
      capabilityId: 'planning.validate',
      execute: async () => ({
        status: 'completed',
        output: { ok: true },
        externalState: 'confirmed',
      }),
    };
    const gateway = createExecutionGateway({ repository, adapters: [adapter] });
    await expect(
      gateway.execute('owner-1', planId, taskId, { idempotencyKey: 'execution-key-2' }),
    ).rejects.toThrow(/explicit, fresh approval/i);
  });

  it('consumes approval and records only adapter-confirmed completion', async () => {
    const adapter: ExecutionAdapter = {
      capabilityId: 'planning.validate',
      execute: async () => ({
        status: 'completed',
        output: { ok: true },
        externalState: 'confirmed',
      }),
    };
    const gateway = createExecutionGateway({ repository, adapters: [adapter] });
    const result = await gateway.execute('owner-1', planId, taskId, {
      idempotencyKey: 'execution-key-3',
      approvalId,
    });
    expect(result.status).toBe('completed');
    expect(result.alreadyCompleted).toBe(false);
    const plan = await repository.get('owner-1', planId);
    expect(plan?.tasks[0]?.status).toBe('completed');
    expect(plan?.status).toBe('completed');
    expect(plan?.approvals[0]?.status).toBe('consumed');

    const repeated = await gateway.execute('owner-1', planId, taskId, {
      idempotencyKey: 'execution-key-3',
      approvalId,
    });
    expect(repeated.alreadyCompleted).toBe(true);
  });

  it('does not turn an adapter failure into success', async () => {
    const failing: ExecutionAdapter = {
      capabilityId: 'planning.validate',
      execute: async () => ({
        status: 'failed',
        errorCode: 'upstream_failed',
        detail: 'The upstream action failed.',
        externalState: 'unknown',
      }),
    };
    const gateway = createExecutionGateway({ repository, adapters: [failing] });
    const result = await gateway.execute('owner-1', planId, taskId, {
      idempotencyKey: 'execution-key-4',
      approvalId,
    });
    expect(result.status).toBe('failed');
    const plan = await repository.get('owner-1', planId);
    expect(plan?.tasks[0]?.status).toBe('failed');
    expect(plan?.status).toBe('failed');
  });

  it('promotes a dependent task after the adapter confirms completion', async () => {
    const secondTask = {
      ...task,
      id: secondTaskId,
      key: 'verify-second',
      sequence: 1,
      title: 'Verify the second result',
      status: 'pending' as const,
      dependsOnTaskIds: [taskId],
      approvalRequired: false,
    };
    const twoPlanId = '55555555-5555-4555-8555-555555555555';
    const firstTaskId = '66666666-6666-4666-8666-666666666666';
    const repositoryWithTwo = createSqlitePlanRepository({ db });
    const input = planInput(
      [
        { ...task, id: firstTaskId, approvalRequired: false },
        { ...secondTask, dependsOnTaskIds: [firstTaskId] },
      ],
      [],
    );
    input.id = twoPlanId;
    await repositoryWithTwo.create('owner-1', input);
    const adapter: ExecutionAdapter = {
      capabilityId: 'planning.validate',
      execute: async () => ({ status: 'completed', output: { ok: true } }),
    };
    const gateway = createExecutionGateway({ repository: repositoryWithTwo, adapters: [adapter] });
    await gateway.execute('owner-1', twoPlanId, firstTaskId, {
      idempotencyKey: 'execution-key-promote',
    });
    const planAfter = await repositoryWithTwo.get('owner-1', twoPlanId);
    expect(planAfter?.tasks[1]?.status).toBe('ready');
    expect(planAfter?.status).toBe('running');
  });

  it('rejects an approval bound to a different payload', async () => {
    const adapter: ExecutionAdapter = {
      capabilityId: 'planning.validate',
      execute: async () => ({ status: 'completed' }),
    };
    const gateway = createExecutionGateway({ repository, adapters: [adapter] });
    await repository.updateTask('owner-1', planId, taskId, {
      description: 'A changed task description.',
    });
    await expect(
      gateway.execute('owner-1', planId, taskId, {
        idempotencyKey: 'execution-key-5',
        approvalId,
      }),
    ).rejects.toThrow(/changed after approval/i);
  });
});
