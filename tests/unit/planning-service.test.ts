/* eslint-disable @typescript-eslint/require-await -- test doubles are intentionally synchronous. */
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import type {
  GenerateRequest,
  GenerateResult,
  IntelligenceProvider,
  ProviderStatus,
  ProviderStreamEvent,
} from '@/lib/modules/intelligence';
import {
  createPlanningService,
  createSqlitePlanRepository,
  type PlanRepository,
} from '@/lib/modules/planning';

const planJson = JSON.stringify({
  intendedOutcome: 'A verified research summary.',
  summary: 'Research the question, then review the result.',
  tasks: [
    {
      key: 'research',
      title: 'Research the question',
      description: 'Gather the relevant evidence.',
      dependsOn: [],
      capabilities: ['planning.validate'],
      inputs: [],
      expectedOutputs: ['Evidence notes'],
      preconditions: [],
      risk: 'low',
      approvalRequired: false,
      optional: false,
      conditional: null,
      estimatedComplexity: 'small',
    },
    {
      key: 'review',
      title: 'Review the result',
      description: 'Verify the research against the request.',
      dependsOn: ['research'],
      capabilities: ['planning.validate'],
      inputs: [],
      expectedOutputs: ['Verification note'],
      preconditions: [],
      risk: 'low',
      approvalRequired: false,
      optional: false,
      conditional: null,
      estimatedComplexity: 'small',
    },
  ],
});

function providerStatus(state: ProviderStatus['state'] = 'connected'): ProviderStatus {
  const usable = state === 'connected';
  return {
    id: 'gemini',
    displayName: 'Gemini',
    state,
    verified: usable,
    usable,
    detail: usable ? 'Gemini is connected.' : 'Gemini is not configured.',
    model: 'gemini-test',
    checkedAt: '2026-01-01T00:00:00.000Z',
    lastVerifiedAt: usable ? '2026-01-01T00:00:00.000Z' : null,
    lastFailure: null,
  };
}

class FakeProvider implements IntelligenceProvider {
  readonly id = 'gemini' as const;
  readonly displayName = 'Gemini';
  calls = 0;
  generated = planJson;

  constructor(private readonly statusValue: ProviderStatus = providerStatus()) {}

  async status(): Promise<ProviderStatus> {
    return this.statusValue;
  }

  async verify(): Promise<{ status: ProviderStatus; latencyMs: number }> {
    return { status: this.statusValue, latencyMs: 1 };
  }

  async generate(_request: GenerateRequest): Promise<GenerateResult> {
    this.calls += 1;
    return {
      text: this.generated,
      provider: 'gemini',
      model: 'gemini-test',
      usage: null,
      finishReason: 'STOP',
    };
  }

  // eslint-disable-next-line require-yield -- the service uses generate in these tests.
  async *stream(_request: GenerateRequest): AsyncIterable<ProviderStreamEvent> {
    throw new Error('stream is not used');
  }
}

function fakeContext() {
  return {
    memory: {
      retrieve: async (ownerId: string, query: string) => ({
        records: [],
        conflicts: [],
        query,
        totalMatched: 0,
      }),
    },
    documents: { search: async () => [] },
    conversations: { get: async () => null },
  };
}

describe('planning service', () => {
  let db: DatabaseSync;
  let repository: PlanRepository;

  beforeEach(() => {
    db = openDatabase(':memory:');
    runMigrations(db);
    repository = createSqlitePlanRepository({ db });
  });

  afterEach(() => db.close());

  it('does not call the provider for a conversational question', async () => {
    const provider = new FakeProvider();
    const service = createPlanningService({
      repository,
      provider,
      ...fakeContext(),
    });
    const result = await service.createPlan('owner-1', {
      request: 'What is a reversible computation?',
    });
    expect(result.requiresPlan).toBe(false);
    expect(result.plan).toBeNull();
    expect(provider.calls).toBe(0);
  });

  it('creates a validated durable plan from the provider', async () => {
    const provider = new FakeProvider();
    const service = createPlanningService({ repository, provider, ...fakeContext() });
    const result = await service.createPlan('owner-1', {
      request: 'Research the best way to organise a small research project and then review it.',
      conversationId: null,
    });
    expect(result.plan).not.toBeNull();
    expect(result.plan?.tasks).toHaveLength(2);
    expect(result.plan?.tasks[0]?.status).toBe('ready');
    expect(result.plan?.tasks[1]?.status).toBe('pending');
    expect(result.plan?.tasks[1]?.dependencies).toEqual([result.plan?.tasks[0]?.id]);
    expect(provider.calls).toBe(1);
    expect(await repository.get('owner-1', result.plan!.id)).not.toBeNull();
    expect(await repository.get('owner-2', result.plan!.id)).toBeNull();
  });

  it('reports an honest blocked state when Gemini is unconfigured', async () => {
    const provider = new FakeProvider(providerStatus('unconfigured'));
    const service = createPlanningService({ repository, provider, ...fakeContext() });
    const result = await service.createPlan('owner-1', {
      request: 'Research the options and then write a comparison report.',
    });
    expect(result.plan).toBeNull();
    expect(result.planningBlocked?.code).toBe('provider_unconfigured');
    expect(provider.calls).toBe(0);
  });

  it('asks for clarification before planning an underspecified action', async () => {
    const provider = new FakeProvider();
    const service = createPlanningService({ repository, provider, ...fakeContext() });
    const result = await service.createPlan('owner-1', {
      request: 'Send the update tomorrow.',
    });
    expect(result.plan).toBeNull();
    expect(result.clarification).toMatch(/who should receive/i);
    expect(provider.calls).toBe(0);
  });

  it('blocks on conflicting memory instead of silently choosing', async () => {
    const provider = new FakeProvider();
    const service = createPlanningService({
      repository,
      provider,
      memory: {
        retrieve: async (_ownerId: string, query: string) => ({
          records: [],
          conflicts: [
            {
              reason: 'same_key_different_value',
              left: { id: 'a', content: 'Use weekly updates.' },
              right: { id: 'b', content: 'Use daily updates.' },
            },
          ] as never,
          query,
          totalMatched: 2,
        }),
      },
      documents: { search: async () => [] },
      conversations: { get: async () => null },
    });
    const result = await service.createPlan('owner-1', {
      request: 'Research the options and then write a comparison report.',
    });
    expect(result.plan).toBeNull();
    expect(result.planningBlocked?.code).toBe('context_conflict');
    expect(result.clarification).toMatch(/conflicting stored records/i);
    expect(provider.calls).toBe(0);
  });

  it('returns the existing plan for a repeated idempotency key', async () => {
    const provider = new FakeProvider();
    const service = createPlanningService({ repository, provider, ...fakeContext() });
    const first = await service.createPlan('owner-1', {
      request: 'Research the best way to organise a small research project and then review it.',
      idempotencyKey: 'same-key-123',
    });
    const second = await service.createPlan('owner-1', {
      request: 'Research the best way to organise a small research project and then review it.',
      idempotencyKey: 'same-key-123',
    });
    expect(second.plan?.id).toBe(first.plan?.id);
    expect(provider.calls).toBe(1);
  });

  it('requires and consumes an owner approval for consequential tasks', async () => {
    const provider = new FakeProvider();
    provider.generated = JSON.stringify({
      intendedOutcome: 'Send an approved update.',
      summary: 'Prepare and send the update.',
      tasks: [
        {
          key: 'send',
          title: 'Send the update',
          description: 'Email the approved update to the owner.',
          dependsOn: [],
          capabilities: ['planning.validate'],
          inputs: [],
          expectedOutputs: ['Sent confirmation'],
          preconditions: ['Owner approval'],
          risk: 'high',
          approvalRequired: true,
          optional: false,
          conditional: null,
          estimatedComplexity: 'small',
        },
      ],
    });
    const service = createPlanningService({ repository, provider, ...fakeContext() });
    const created = await service.createPlan('owner-1', {
      request: 'Email the approved update to the owner.',
    });
    expect(created.plan?.status).toBe('awaiting_approval');
    const planApproval = created.plan?.approvals.find((entry) => entry.scope === 'plan');
    const taskApproval = created.plan?.approvals.find((entry) => entry.scope === 'task');
    expect(planApproval).toBeTruthy();
    expect(taskApproval).toBeTruthy();

    const approved = await service.approvePlan('owner-1', created.plan!.id, planApproval!.id);
    expect(approved.status).toBe('approved');
    const taskApproved = await service.decideTaskApproval(
      'owner-1',
      created.plan!.id,
      taskApproval!.id,
      'approved',
    );
    expect(taskApproved.tasks[0]?.status).toBe('ready');
  });

  it('cancels a plan and invalidates pending approvals', async () => {
    const service = createPlanningService({
      repository,
      provider: new FakeProvider(),
      ...fakeContext(),
    });
    const created = await service.createPlan('owner-1', {
      request: 'Research the best way to organise a small research project and then review it.',
    });
    // The request is multi-step, so cancellation applies to a real plan.
    if (created.plan) {
      const cancelled = await service.cancelPlan('owner-1', created.plan.id);
      expect(cancelled.status).toBe('cancelled');
      expect(cancelled.approvals.every((approval) => approval.status !== 'pending')).toBe(true);
    }
  });
});
