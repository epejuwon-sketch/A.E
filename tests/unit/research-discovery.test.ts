// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { discoveryKindFor, discoverySearchOptions, searchDaysFor } from '@/lib/modules/research';
import type { ResearchProjectRecord } from '@/lib/modules/research';

function project(overrides: Partial<ResearchProjectRecord> = {}): ResearchProjectRecord {
  return {
    id: 'r1',
    ownerId: 'owner',
    title: 'Test',
    objective: 'Track funding news',
    researchType: 'funding',
    mode: 'hybrid',
    status: 'planned',
    stage: 'planned',
    scope: {
      geographic: null,
      timeRange: null,
      freshness: 'unspecified',
      sourceCategories: [],
      notes: [],
    },
    plan: {
      objective: 'Track funding news',
      title: 'Test',
      researchType: 'funding',
      discoveryKind: 'funding',
      mode: 'hybrid',
      scope: {
        geographic: null,
        timeRange: null,
        freshness: 'unspecified',
        sourceCategories: [],
        notes: [],
      },
      questions: [],
      requiredEvidence: [],
      limitations: [],
      requiresClarification: false,
      clarificationQuestion: null,
    },
    limitations: [],
    provider: null,
    model: null,
    searchProvider: 'none',
    parentResearchId: null,
    correlationId: 'c1',
    idempotencyKey: null,
    progress: {
      questionsTotal: 0,
      questionsCompleted: 0,
      searchesCompleted: 0,
      sourcesRetrieved: 0,
      evidenceCount: 0,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    completedAt: null,
    archivedAt: null,
    ...overrides,
  } as unknown as ResearchProjectRecord;
}

describe('research discovery', () => {
  it('classifies explicit discovery kinds without inventing capabilities', () => {
    expect(discoveryKindFor('Track funding announcements', 'funding')).toBe('funding');
    expect(discoveryKindFor('Find API documentation', 'technical')).toBe('documentation');
    expect(discoveryKindFor('Latest AI news', 'factual')).toBe('news');
    expect(discoveryKindFor('Review the peer reviewed paper', 'scientific')).toBe('academic');
    expect(discoveryKindFor('General overview', 'general')).toBe('general');
  });

  it('translates relative and absolute recency into bounded provider days', () => {
    expect(
      searchDaysFor({
        geographic: null,
        timeRange: 'last 30 days',
        freshness: 'unspecified',
        sourceCategories: [],
        notes: [],
      }),
    ).toBe(30);
    expect(
      searchDaysFor(
        {
          geographic: null,
          timeRange: '2026',
          freshness: 'unspecified',
          sourceCategories: [],
          notes: [],
        },
        new Date('2026-06-01T00:00:00.000Z'),
      ),
    ).toBe(365);
    expect(
      searchDaysFor({
        geographic: null,
        timeRange: null,
        freshness: 'current',
        sourceCategories: [],
        notes: [],
      }),
    ).toBe(365);
  });

  it('sends news topics and recency to the search provider', () => {
    const options = discoverySearchOptions({
      project: project({
        plan: {
          ...project().plan,
          discoveryKind: 'news',
          scope: {
            geographic: null,
            timeRange: 'last 7 days',
            freshness: 'current',
            sourceCategories: [],
            notes: [],
          },
        },
      }),
      maxResults: 5,
    });
    expect(options.topic).toBe('news');
    expect(options.days).toBe(7);
    expect(options.maxResults).toBe(5);
  });
});
