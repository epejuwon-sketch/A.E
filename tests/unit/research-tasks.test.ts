// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { closeDatabase, getDatabase, resetDatabaseForTests } from '@/lib/db';
import {
  createResearchService,
  resetResearchLimitsForTests,
  resetResearchRepositoryForTests,
  resetResearchServiceForTests,
  type SearchProvider,
  type SearchProviderStatus,
} from '@/lib/modules/research';
import { resetPlanRepositoryForTests, resetPlanningLimitsForTests } from '@/lib/modules/planning';
import type { KnowledgeHit, KnowledgeSearchResult } from '@/lib/modules/knowledge';
import type { WaterflowEnvelope } from '@/lib/modules/waterflow';

const OWNER = 'owner-tasks';

function hit(id: string, content: string): KnowledgeHit {
  return {
    id,
    source: 'memory',
    title: 'Project status',
    excerpt: content,
    score: 1,
    verification: 'owner_approved',
    provenance: 'Owner-approved project memory',
    updatedAt: '2026-01-01T00:00:00.000Z',
    project: 'A E',
    category: 'project',
    sourceRef: { kind: 'memory', id, url: '/settings#memory' },
  };
}

function knowledgeWith(hits: KnowledgeHit[]) {
  return {
    search(): Promise<KnowledgeSearchResult> {
      return Promise.resolve({
        query: 'q',
        hits,
        conflicts: [],
        sources: [],
        embeddings: { operational: false, detail: 'not configured' },
        total: hits.length,
      });
    },
  };
}

function providerStatus(): SearchProviderStatus {
  return {
    id: 'none',
    displayName: 'No external search provider',
    state: 'unconfigured',
    configured: false,
    verified: false,
    available: false,
    detail: 'External search is not configured.',
    missing: [],
    limits: { maxResultsPerQuery: 5, timeoutMs: 5_000 },
  };
}

function provider(): SearchProvider {
  return {
    id: 'none',
    displayName: 'No external search provider',
    status: () => Promise.resolve(providerStatus()),
    verify: () => Promise.resolve(providerStatus()),
    search: () => Promise.resolve([]),
  };
}

const bus = {
  publish: (_envelope: WaterflowEnvelope) => Promise.resolve(true),
  subscribe: () => () => undefined,
  listenerCount: () => 0,
};

beforeEach(() => {
  resetDatabaseForTests();
  resetResearchRepositoryForTests();
  resetResearchServiceForTests();
  resetResearchLimitsForTests();
  resetPlanRepositoryForTests();
  resetPlanningLimitsForTests();
  getDatabase();
});

afterEach(() => {
  closeDatabase();
});

describe('research to tasks', () => {
  it('creates an approval-gated plan idempotently from cited findings', async () => {
    const service = createResearchService({
      knowledge: knowledgeWith([
        hit('m1', 'A E is a personal AI assistant with a clean mobile-first interface.'),
      ]),
      searchProvider: provider(),
      bus,
    });
    const created = await service.create(OWNER, {
      objective: 'What is A E?',
      mode: 'internal',
      idempotencyKey: crypto.randomUUID(),
    });
    const result = await service.run(OWNER, created.id);
    expect(result.findings.some((finding) => finding.status !== 'insufficient')).toBe(true);

    const conversion = await service.createTasks(OWNER, created.id);
    expect(conversion.planStatus).toBe('awaiting_approval');
    expect(conversion.tasks).toHaveLength(5);
    expect(conversion.approvalsRequired).toBe(1);
    expect(conversion.tasks.some((task) => task.approvalRequired && task.risk === 'high')).toBe(
      true,
    );
    expect(conversion.disclaimer).toContain('not permission');

    const again = await service.createTasks(OWNER, created.id);
    expect(again.planId).toBe(conversion.planId);
  });

  it('refuses to create tasks when no evidence-backed finding exists', async () => {
    const service = createResearchService({
      knowledge: knowledgeWith([]),
      searchProvider: provider(),
      bus,
    });
    const created = await service.create(OWNER, {
      objective: 'What is A E?',
      mode: 'internal',
      idempotencyKey: crypto.randomUUID(),
    });
    const result = await service.run(OWNER, created.id);
    expect(result.status).not.toBe('completed');
    await expect(service.createTasks(OWNER, created.id)).rejects.toThrow('no evidence-backed');
  });
});
