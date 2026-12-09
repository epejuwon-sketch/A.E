// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  InvestigationBudget,
  analyzeEvidenceGaps,
  assessFindingConfidence,
  assessSourceRelations,
  compareReportVersions,
  planFollowupStage,
  planInvestigationStages,
} from '@/lib/modules/research';
import type {
  ResearchEvidenceRecord,
  ResearchFindingRecord,
  ResearchPlan,
  ResearchProjectRecord,
  ResearchQuestion,
  ResearchReportRecord,
  ResearchSourceRecord,
} from '@/lib/modules/research';

const plan = {
  objective: 'Research funding programmes for Nigerian technology startups.',
  researchType: 'general',
  scope: { geographic: 'Nigeria', timeRange: '2025-2026', freshness: 'current' },
  sourceCategories: ['official', 'news'],
  mode: 'internal',
  questions: [],
  limitations: [],
} as unknown as ResearchPlan;

function question(id: string, text: string): ResearchQuestion {
  return {
    id,
    researchId: 'r1',
    ownerId: 'o1',
    sequence: 1,
    question: text,
    rationale: 'Because the objective requires it.',
    sourceTypes: ['official'],
    status: 'pending',
    answer: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as unknown as ResearchQuestion;
}

function source(id: string, overrides: Partial<ResearchSourceRecord> = {}): ResearchSourceRecord {
  return {
    id,
    researchId: 'r1',
    ownerId: 'o1',
    questionId: 'q1',
    kind: 'web',
    url: `https://${id}.example/page`,
    canonicalUrl: `https://${id}.example/page`,
    title: `Independent report ${id}`,
    publisher: id,
    publishedAt: '2026-01-01T00:00:00.000Z',
    sourceUpdatedAt: null,
    retrievedAt: '2026-01-02T00:00:00.000Z',
    verification: 'retrieved',
    assessment: {
      category: 'news',
      primarySource: false,
      reliability: 'high',
      independenceKey: id,
      staleness: 'fresh',
      suspiciousContent: false,
      rationale: [],
    },
    excerpt: 'Evidence excerpt.',
    category: 'news',
    reliability: 'high',
    staleness: 'fresh',
    contentHash: `hash-${id}`,
    contentChars: 16,
    state: 'retrieved',
    errorCode: null,
    createdAt: '2026-01-02T00:00:00.000Z',
    ...overrides,
  } as ResearchSourceRecord;
}

function evidence(id: string, sourceId: string): ResearchEvidenceRecord {
  return {
    id,
    researchId: 'r1',
    ownerId: 'o1',
    sourceId,
    questionId: 'q1',
    claim: 'A factual claim.',
    excerpt: 'A factual claim.',
    location: 'page text',
    extractionMethod: 'sentence_selection_v1',
    verificationState: 'unverified',
    confidence: 'moderate',
    createdAt: '2026-01-02T00:00:00.000Z',
  };
}

function finding(status: ResearchFindingRecord['status']): ResearchFindingRecord {
  return {
    id: 'f1',
    researchId: 'r1',
    ownerId: 'o1',
    questionId: 'q1',
    statement: 'A finding.',
    status,
    confidence: 'moderate',
    evidenceIds: [],
    conflict: null,
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  };
}

const project = {
  id: 'r1',
  ownerId: 'o1',
  objective: plan.objective,
  researchType: 'general',
  plan,
  limitations: [],
} as unknown as ResearchProjectRecord;

describe('multi-stage investigation planning', () => {
  it('creates dependent stages from actual questions, not a fixed script', () => {
    const stages = planInvestigationStages(plan, [
      question('q1', 'Which official programmes exist?'),
      question('q2', 'What are the eligibility rules?'),
      question('q3', 'What are the deadlines?'),
      question('q4', 'What do independent evaluators say?'),
    ]);
    expect(stages.map((stage) => stage.kind)).toEqual([
      'landscape',
      'investigation',
      'verification',
      'comparison',
      'synthesis',
    ]);
    expect(stages.flatMap((stage) => stage.questionIds)).toEqual(['q1', 'q2', 'q3', 'q4']);
    expect(stages.find((stage) => stage.kind === 'synthesis')?.dependencies).toEqual([
      'comparison',
    ]);
  });

  it('creates follow-up stages linked to the prior stage graph', () => {
    const followup = planFollowupStage(1, ['landscape', 'investigation'], 'Resolve two gaps.');
    expect(followup.kind).toBe('follow_up');
    expect(followup.key).toBe('follow_up_1');
    expect(followup.dependencies).toEqual(['landscape', 'investigation']);
    expect(followup.objective).toContain('Resolve two gaps');
  });
});

describe('evidence gap analysis', () => {
  it('records a high-importance gap when no evidence exists', () => {
    const gaps = analyzeEvidenceGaps({
      project,
      question: question('q1', 'What funding is available?'),
      finding: finding('insufficient'),
      evidence: [],
      sources: [],
    });
    expect(gaps.some((gap) => gap.kind === 'no_evidence' && gap.importance === 'high')).toBe(true);
    expect(gaps[0]?.recommendedFollowup).toContain('authoritative evidence');
  });

  it('records a single-source gap and does not invent corroboration', () => {
    const gaps = analyzeEvidenceGaps({
      project,
      question: question('q1', 'What funding is available?'),
      finding: { ...finding('single_source'), evidenceIds: ['e1'] },
      evidence: [evidence('e1', 's1')],
      sources: [source('s1')],
    });
    expect(gaps.some((gap) => gap.kind === 'single_source')).toBe(true);
  });

  it('records a conflict gap without choosing a winner', () => {
    const gaps = analyzeEvidenceGaps({
      project,
      question: question('q1', 'What funding is available?'),
      finding: {
        ...finding('conflicting'),
        evidenceIds: ['e1', 'e2'],
        conflict: {
          reason: 'Different amounts.',
          leftEvidenceId: 'e1',
          rightEvidenceId: 'e2',
          leftSourceId: 's1',
          rightSourceId: 's2',
        },
      },
      evidence: [evidence('e1', 's1'), evidence('e2', 's2')],
      sources: [source('s1'), source('s2')],
    });
    expect(gaps.some((gap) => gap.kind === 'conflicting' && gap.importance === 'high')).toBe(true);
  });
});

describe('source independence and confidence', () => {
  it('treats two URLs on one publisher as repeated, not independent', () => {
    const left = source('a', {
      assessment: { ...source('a').assessment, independenceKey: 'publisher-one' },
    });
    const right = source('b', {
      assessment: { ...source('b').assessment, independenceKey: 'publisher-one' },
    });
    const relation = assessSourceRelations([left, right])[0];
    expect(relation?.relation).toBe('repeated_publication');
  });

  it('uses conservative confidence labels rather than invented percentages', () => {
    const sources = [source('a'), source('b')];
    const strong = assessFindingConfidence({
      status: 'corroborated',
      evidence: [evidence('e1', 'a'), evidence('e2', 'b')],
      sources,
      independentSources: 2,
      repeatedSources: 0,
      missingInformation: [],
    });
    expect(strong.label).toBe('strongly_supported');
    expect(strong.reasons.length).toBeGreaterThan(0);
    const insufficient = assessFindingConfidence({
      status: 'insufficient',
      evidence: [],
      sources: [],
      independentSources: 0,
      repeatedSources: 0,
      missingInformation: ['no_evidence'],
    });
    expect(insufficient.label).toBe('insufficient');
    const conflicting = assessFindingConfidence({
      status: 'conflicting',
      evidence: [evidence('e1', 'a'), evidence('e2', 'b')],
      sources,
      independentSources: 2,
      repeatedSources: 0,
      missingInformation: ['conflicting'],
    });
    expect(conflicting.label).toBe('conflicting');
  });
});

describe('investigation budget and version comparison', () => {
  it('stops at configured limits and preserves a reason', () => {
    const budget = new InvestigationBudget(null, 0);
    const limits = {
      maxQueries: 1,
      maxSources: 1,
      maxRetrievals: 1,
      maxStages: 1,
      maxExecutionMs: 1_000,
      maxConcurrent: 1,
      maxFollowupRounds: 0,
      maxContentChars: 10,
      maxRetries: 0,
    };
    const scoped = new InvestigationBudget(
      {
        researchId: 'r1',
        ownerId: 'o1',
        limits,
        used: {
          queries: 0,
          sources: 0,
          retrievals: 0,
          stagesStarted: 0,
          contentChars: 0,
          followupRounds: 0,
          retries: 0,
          elapsedMs: 0,
        },
        exhaustedReason: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      Date.now(),
    );
    expect(scoped.spend('queries')).toBe(true);
    expect(scoped.spend('queries')).toBe(false);
    expect(scoped.exhaustedReason).toContain('maxQueries');
    expect(budget.limits.maxStages).toBeGreaterThan(0);
  });

  it('compares preserved versions and reports new sources and conflicts', () => {
    const baseFinding = { ...finding('corroborated'), id: 'f1', questionId: 'q1' };
    const conflictFinding = {
      ...finding('conflicting'),
      id: 'f1',
      questionId: 'q1',
      statement: 'Sources disagree.',
    };
    const citation = (sourceId: string) => ({
      id: `c-${sourceId}`,
      researchId: 'r1',
      ownerId: 'o1',
      evidenceId: 'e1',
      sourceId,
      claim: 'A claim.',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const report = (
      version: number,
      findings: ResearchFindingRecord[],
      sourceIds: string[],
    ): ResearchReportRecord => ({
      id: `rep-${version}`,
      researchId: 'r1',
      ownerId: 'o1',
      version,
      markdown: '# Report',
      findings,
      limitations: [],
      citations: sourceIds.map(citation),
      generatedAt: '2026-01-01T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const comparison = compareReportVersions({
      researchId: 'r1',
      reports: [
        report(1, [baseFinding], ['s1']),
        report(2, [baseFinding, conflictFinding], ['s1', 's2']),
      ],
      sources: [source('s1'), source('s2')],
      fromVersion: 1,
      toVersion: 2,
    });
    expect(comparison.newSources.map((entry) => entry.id)).toEqual(['s2']);
    expect(comparison.newConflicts).toHaveLength(1);
    expect(comparison.removedSources).toHaveLength(0);
  });
});
