// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { closeDatabase, getDatabase, resetDatabaseForTests } from '@/lib/db';
import {
  createGeminiResearchSynthesizer,
  createResearchService,
  resetResearchLimitsForTests,
  resetResearchRepositoryForTests,
  resetResearchServiceForTests,
  type SearchProvider,
  type SearchProviderStatus,
} from '@/lib/modules/research';
import type { KnowledgeHit, KnowledgeSearchResult } from '@/lib/modules/knowledge';
import type { WaterflowEnvelope } from '@/lib/modules/waterflow';
import type { IntelligenceProvider, ProviderStatus } from '@/lib/modules/intelligence';

const OWNER = 'owner-synthesis';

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
    missing: ['A_E_SEARCH_PROVIDER'],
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
  getDatabase();
});

afterEach(() => {
  closeDatabase();
});

describe('research synthesis', () => {
  it('adds a clearly labelled, citation-validated analysis and text export', async () => {
    const service = createResearchService({
      knowledge: knowledgeWith([
        hit('m1', 'A E is a personal AI assistant with a clean mobile-first interface.'),
      ]),
      searchProvider: provider(),
      bus,
      synthesizer: {
        synthesize: () =>
          Promise.resolve({
            contribution: {
              markdown:
                'The recorded evidence identifies A E as a personal AI assistant [S1]. The interface claim is supported by the same source [S1].',
              provider: 'gemini',
              model: 'gemini-test',
            },
            limitation: null,
          }),
      },
    });
    const created = await service.create(OWNER, {
      objective: 'What is A E?',
      mode: 'internal',
      idempotencyKey: crypto.randomUUID(),
    });
    const result = await service.run(OWNER, created.id);
    expect(result.latestReport?.markdown).toContain('## AI-assisted synthesis');
    expect(result.latestReport?.markdown).toContain('This is analysis, not a quotation');
    expect(result.latestReport?.markdown).toContain('[S1]');
    expect(result.provider).toBe('gemini');
    expect(result.model).toBe('gemini-test');

    const exported = await service.exportText(OWNER, created.id);
    expect(exported.format).toBe('txt');
    expect(exported.filename.endsWith('.txt')).toBe(true);
    expect(exported.text).not.toContain('# AI-assisted synthesis');
    expect(exported.text).toContain('AI-assisted synthesis');
  });

  it('rejects an analysis with invalid source labels instead of presenting it as grounded', async () => {
    const status: ProviderStatus = {
      id: 'gemini',
      displayName: 'Gemini',
      state: 'connected',
      verified: true,
      usable: true,
      detail: 'Test provider.',
      model: 'gemini-test',
      checkedAt: '2026-01-01T00:00:00.000Z',
      lastVerifiedAt: '2026-01-01T00:00:00.000Z',
      lastFailure: null,
    };
    const fake = {
      id: 'gemini',
      displayName: 'Gemini',
      status: () => Promise.resolve(status),
      verify: () => Promise.resolve({ status, latencyMs: 1 }),
      stream: async function* () {},
      generate: () =>
        Promise.resolve({
          text: 'A claim that cites a source that does not exist [S99].',
          provider: 'gemini',
          model: 'gemini-test',
          usage: null,
          finishReason: 'stop',
        }),
    } as unknown as IntelligenceProvider;
    const synthesizer = createGeminiResearchSynthesizer(() => fake);
    const outcome = await synthesizer.synthesize({
      project: {
        id: 'r1',
        ownerId: OWNER,
        title: 'Test',
        objective: 'What is A E?',
      } as never,
      plan: { objective: 'What is A E?' } as never,
      questions: [{ question: 'What is A E?' } as never],
      findings: [
        {
          id: 'f1',
          statement: 'A E is an assistant.',
          status: 'single_source',
          confidence: 'medium',
          confidenceLabel: 'tentative',
          evidenceIds: ['e1'],
        } as never,
      ],
      evidence: [{ id: 'e1', sourceId: 's1', excerpt: 'A E is an assistant.' } as never],
      sourceOrder: [{ id: 's1', title: 'Source', publisher: 'Example' } as never],
    });
    expect(outcome.contribution).toBeNull();
    expect(outcome.limitation).toContain('without valid evidence citations');
  });
});
