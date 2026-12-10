/* eslint-disable @typescript-eslint/require-await -- test doubles are intentionally synchronous. */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getDatabase, openDatabase, runMigrations } from '@/lib/db';
import { createDevelopmentAdapters } from '@/lib/modules/development/adapters';
import { createProjectAdapters } from '@/lib/modules/development/projects/adapters';
import type { DevelopmentEnvironment } from '@/lib/modules/development/environment/status';
import { createSqliteDevelopmentRepository } from '@/lib/modules/development/sqlite-repository';
import { createDevelopmentService } from '@/lib/modules/development/workspace/service';
import { taskApprovalHash, createSqlitePlanRepository } from '@/lib/modules/planning';
import type { CreatePlanRecordInput } from '@/lib/modules/planning';
import { createExecutionGateway } from '@/lib/modules/planning/execution';
import { resetDevelopmentEnvironmentForTests } from '@/lib/modules/development/environment/status';

function environment(root: string): DevelopmentEnvironment {
  return {
    async status() {
      return {
        state: 'degraded',
        detail: 'Test environment.',
        storage: {
          state: 'ready',
          detail: 'ready',
          workspaceCount: 0,
          processCount: 0,
          artifactCount: 0,
        },
        commandRunner: {
          state: 'blocked',
          provider: 'docker',
          detail: 'blocked',
          image: 'node:test',
          network: 'none',
          isolation: ['docker'],
        },
        preview: { state: 'unavailable', provider: 'none', detail: 'none', url: null },
        limits: { storageLimitBytes: 1_000_000, fileLimit: 50, fileSizeLimitBytes: 100_000 },
        executionAdapters: 36,
      };
    },
    limits() {
      return { storageLimitBytes: 1_000_000, fileLimit: 50, fileSizeLimitBytes: 100_000 };
    },
    workspaceRoot(ownerId, workspaceId) {
      return path.join(root, ownerId, workspaceId);
    },
  };
}

function planInput(taskId: string, approvalId: string): CreatePlanRecordInput {
  const task = {
    id: taskId,
    key: 'write-file',
    sequence: 0,
    title: 'Write the project file',
    description: 'Create index.html in the selected workspace.',
    kind: 'action' as const,
    status: 'ready' as const,
    capabilities: ['development.file.create'],
    inputs: [],
    expectedOutputs: ['index.html'],
    preconditions: [],
    dependsOnTaskIds: [],
    risk: 'medium' as const,
    approvalRequired: true,
    optional: false,
    conditional: null,
    estimatedComplexity: 'small' as const,
  };
  return {
    id: crypto.randomUUID(),
    conversationId: null,
    sourceMessageId: null,
    originalRequest: 'Create a website file.',
    intendedOutcome: 'Create a verified workspace file.',
    summary: 'One file task.',
    status: 'approved',
    risk: 'medium',
    requiresApproval: true,
    provider: 'gemini',
    model: 'gemini-test',
    plannerVersion: '1.0.0',
    executionSupport: 'adapter',
    correlationId: crypto.randomUUID(),
    idempotencyKey: crypto.randomUUID(),
    understanding: {
      kind: 'coding',
      confidence: 0.9,
      intendedOutcome: 'Create a verified workspace file.',
      requiresPlan: true,
      requirements: [],
      constraints: [],
      expectedDeliverables: ['index.html'],
      suggestedCapabilities: ['development.file.create'],
      missingInformation: [],
      clarificationQuestion: null,
      risks: [],
      externalDependencies: [],
      approvalRequirements: ['task'],
      risk: 'medium',
      rationale: 'Coding request.',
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
    tasks: [task],
    approvals: [
      {
        id: approvalId,
        taskId,
        scope: 'task',
        action: 'task.execute',
        payloadHash: taskApprovalHash(task),
        status: 'approved',
        requestedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    ],
  };
}

describe('development execution adapters', () => {
  let db: DatabaseSync;
  let root: string;
  let service: ReturnType<typeof createDevelopmentService>;
  let workspaceId: string;

  beforeEach(async () => {
    db = openDatabase(':memory:');
    runMigrations(db);
    runMigrations(getDatabase());
    resetDevelopmentEnvironmentForTests();
    root = await mkdtemp(path.join(tmpdir(), 'ae-adapter-'));
    service = createDevelopmentService({
      repository: createSqliteDevelopmentRepository({ db }),
      environment: environment(root),
      runner: {
        async status() {
          return {
            state: 'blocked',
            provider: 'docker',
            detail: 'blocked',
            image: 'node:test',
            network: 'none',
            isolation: ['docker'],
          };
        },
        async start() {
          throw new Error('not used');
        },
      },
    });
    workspaceId = (
      await service.createWorkspace('adapter-owner', {
        name: 'Adapter workspace',
        projectType: 'website',
      })
    ).id;
  });

  afterEach(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
  });

  it('blocks file operations when no workspace is supplied', async () => {
    const adapter = createDevelopmentAdapters({ service }).find(
      (entry) => entry.capabilityId === 'development.file.create',
    );
    expect(adapter).toBeDefined();
    const result = await adapter!.execute({
      ownerId: 'adapter-owner',
      planId: 'plan',
      taskId: 'task',
      capabilityId: 'development.file.create',
      input: { path: 'index.html', content: 'hello' },
      idempotencyKey: 'adapter-key',
      approvalId: null,
      correlationId: 'correlation',
    });
    expect(result.status).toBe('blocked');
  });

  it('executes a real adapter through the existing gateway with a task approval', async () => {
    const planRepository = createSqlitePlanRepository({ db });
    const taskId = crypto.randomUUID();
    const approvalId = crypto.randomUUID();
    const input = planInput(taskId, approvalId);
    await planRepository.create('adapter-owner', input);
    const gateway = createExecutionGateway({
      repository: planRepository,
      adapters: createDevelopmentAdapters({ service }),
    });
    const result = await gateway.execute('adapter-owner', input.id, taskId, {
      idempotencyKey: crypto.randomUUID(),
      approvalId,
      input: {
        workspaceId,
        path: 'index.html',
        content: '<h1>Verified</h1>',
      },
    });
    expect(result.status).toBe('completed');
    expect(
      await readFile(path.join(root, 'adapter-owner', workspaceId, 'index.html'), 'utf8'),
    ).toBe('<h1>Verified</h1>');
    const approval = await planRepository.getApproval('adapter-owner', input.id, approvalId);
    expect(approval?.status).toBe('consumed');
  });

  it('writes an approved repair before reporting a blocked rebuild', async () => {
    const planRepository = createSqlitePlanRepository({ db });
    const taskId = crypto.randomUUID();
    const plan = planInput(taskId, crypto.randomUUID());
    await planRepository.create('adapter-owner', plan);
    const original = await service.createFile('adapter-owner', workspaceId, {
      path: 'index.html',
      content: '<h1>Original</h1>',
    });
    const adapter = createProjectAdapters({
      development: service,
      projects: {
        async runBuild() {
          return { status: 'blocked', errorCode: 'sandbox_unavailable' };
        },
      } as never,
    }).find((entry) => entry.capabilityId === 'development.project.repair');
    expect(adapter).toBeDefined();

    const result = await adapter!.execute({
      ownerId: 'adapter-owner',
      planId: 'plan',
      taskId,
      capabilityId: 'development.project.repair',
      input: {
        workspaceId,
        path: 'index.html',
        content: '<h1>Repaired</h1>',
        expectedHash: original.contentHash,
      },
      idempotencyKey: crypto.randomUUID(),
      approvalId: crypto.randomUUID(),
      correlationId: crypto.randomUUID(),
    });
    expect(result.status).toBe('failed');
    expect(result.errorCode).toBe('repair_build_failed');
    expect(
      await readFile(path.join(root, 'adapter-owner', workspaceId, 'index.html'), 'utf8'),
    ).toBe('<h1>Repaired</h1>');
  });
});
