// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  buildResearchPlan,
  generateResearchReport,
  validateReportCitations,
} from '@/lib/modules/research';
import type {
  ResearchEvidenceRecord,
  ResearchFindingRecord,
  ResearchProjectRecord,
  ResearchQuestion,
  ResearchSourceRecord,
} from '@/lib/modules/research';

function project(): ResearchProjectRecord {
  const plan = buildResearchPlan('Research Nigerian technology funding programmes.');
  return {
    id: 'research-1',
    ownerId: 'owner',
    title: plan.title,
    objective: plan.objective,
    researchType: plan.researchType,
    mode: plan.mode,
    status: 'completed',
    stage: 'completed',
    scope: plan.scope,
    plan,
    progress: {
      stage: 'completed',
      message: 'done',
      questionsTotal: 1,
      questionsCompleted: 1,
      searchesCompleted: 1,
      searchesFailed: 0,
      sourcesDiscovered: 2,
      sourcesRetrieved: 2,
      sourcesUnavailable: 0,
      evidenceCount: 2,
      conflicts: 0,
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    limitations: plan.limitations,
    provider: null,
    model: null,
    searchProvider: 'test',
    parentResearchId: null,
    correlationId: 'corr',
    idempotencyKey: null,
    reportVersion: 1,
    cancelRequested: false,
    errorCode: null,
    errorDetail: null,
    startedAt: null,
    completedAt: null,
    cancelledAt: null,
    archivedAt: null,
    deletedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function question(): ResearchQuestion {
  return {
    id: 'q1',
    researchId: 'research-1',
    ownerId: 'owner',
    sequence: 1,
    question: 'Which programmes are currently open?',
    rationale: 'Check current status.',
    sourceTypes: ['government'],
    status: 'answered',
    answer: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function source(
  id: string,
  domain: string,
  category: ResearchSourceRecord['category'],
): ResearchSourceRecord {
  return {
    id,
    researchId: 'research-1',
    ownerId: 'owner',
    questionId: 'q1',
    kind: 'web',
    url: `https://${domain}/programme`,
    canonicalUrl: `https://${domain}/programme`,
    title: `${domain} programme`,
    publisher: domain,
    publishedAt: '2026-01-01T00:00:00.000Z',
    sourceUpdatedAt: null,
    retrievedAt: '2026-01-02T00:00:00.000Z',
    verification: 'retrieved',
    category,
    primarySource: category === 'government',
    reliability: category === 'government' ? 'high' : 'moderate',
    staleness: 'fresh',
    suspiciousContent: false,
    assessment: {
      category,
      primarySource: category === 'government',
      reliability: category === 'government' ? 'high' : 'moderate',
      independenceKey: domain,
      staleness: 'fresh',
      suspiciousContent: false,
      rationale: [],
    },
    excerpt: '',
    contentHash: null,
    contentChars: 0,
    state: 'retrieved',
    errorCode: null,
    createdAt: '2026-01-02T00:00:00.000Z',
  };
}

function evidence(id: string, sourceId: string, claim: string): ResearchEvidenceRecord {
  return {
    id,
    researchId: 'research-1',
    ownerId: 'owner',
    sourceId,
    questionId: 'q1',
    claim,
    excerpt: claim,
    location: 'page text',
    extractionMethod: 'sentence_selection_v1',
    verificationState: 'unverified',
    confidence: 'high',
    createdAt: '2026-01-02T00:00:00.000Z',
  };
}

function finding(
  status: ResearchFindingRecord['status'],
  evidenceIds: string[],
  conflict: ResearchFindingRecord['conflict'] = null,
): ResearchFindingRecord {
  return {
    id: 'f1',
    researchId: 'research-1',
    ownerId: 'owner',
    questionId: 'q1',
    statement: 'The programme is open.',
    status,
    confidence: 'high',
    evidenceIds,
    conflict,
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  };
}

describe('research report citations', () => {
  it('preserves source order, citations and evidence excerpts', () => {
    const sources = [
      source('s1', 'agency.gov', 'government'),
      source('s2', 'news.example', 'news'),
    ];
    const evidenceItems = [
      evidence('e1', 's1', 'The programme is open until 30 June 2026.'),
      evidence('e2', 's2', 'The programme is open until 30 June 2026.'),
    ];
    const generated = generateResearchReport({
      project: project(),
      plan: project().plan,
      questions: [question()],
      findings: [finding('corroborated', ['e1', 'e2'])],
      sources,
      evidence: evidenceItems,
      generatedAt: '2026-01-03T00:00:00.000Z',
      searchProviderDetail: 'Test provider (verified)',
      blocker: null,
      limitations: ['Test limitation.'],
    });
    expect(generated.markdown).toContain('[S1]');
    expect(generated.markdown).toContain('[S2]');
    expect(generated.markdown).toContain('corroborated by independent sources');
    expect(generated.sourceOrder.map((entry) => entry.id)).toEqual(['s1', 's2']);
    expect(generated.citationSpecs).toHaveLength(2);
    expect(validateReportCitations(generated.markdown, generated.sourceOrder).ok).toBe(true);
  });

  it('preserves both sides of a conflict and does not pick a winner', () => {
    const sources = [source('s1', 'agency.gov', 'government'), source('s2', 'other.org', 'news')];
    const evidenceItems = [
      evidence('e1', 's1', 'The programme awarded 500 grants in 2025.'),
      evidence('e2', 's2', 'The programme awarded 900 grants in 2025.'),
    ];
    const conflict = {
      reason: 'Claims share context but report different values.',
      leftEvidenceId: 'e1',
      rightEvidenceId: 'e2',
      leftSourceId: 's1',
      rightSourceId: 's2',
    };
    const generated = generateResearchReport({
      project: project(),
      plan: project().plan,
      questions: [question()],
      findings: [finding('conflicting', ['e1', 'e2'], conflict)],
      sources,
      evidence: evidenceItems,
      generatedAt: '2026-01-03T00:00:00.000Z',
      searchProviderDetail: 'Test provider (verified)',
      blocker: null,
      limitations: [],
    });
    expect(generated.markdown).toContain('500 grants');
    expect(generated.markdown).toContain('900 grants');
    expect(generated.markdown).toContain('Both claims are preserved');
  });

  it('does not fabricate a source when no evidence exists', () => {
    const generated = generateResearchReport({
      project: project(),
      plan: project().plan,
      questions: [question()],
      findings: [finding('insufficient', [])],
      sources: [],
      evidence: [],
      generatedAt: '2026-01-03T00:00:00.000Z',
      searchProviderDetail: 'No external search provider',
      blocker: 'External search is unconfigured.',
      limitations: ['No external search provider.'],
    });
    expect(generated.markdown).toContain('No evidence was retrieved');
    expect(generated.markdown).not.toMatch(/\[S\d+\]/);
    expect(generated.citationSpecs).toHaveLength(0);
    expect(validateReportCitations(generated.markdown, []).ok).toBe(true);
  });

  it('rejects a citation that does not map to a source', () => {
    expect(validateReportCitations('A claim [S9]', []).ok).toBe(false);
    expect(validateReportCitations('A claim [S1]', [source('s1', 'a.gov', 'government')]).ok).toBe(
      true,
    );
  });
});
