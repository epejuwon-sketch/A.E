import { compareEvidence, findingStatus, type ComparedEvidence } from '../../extract';
import type {
  ResearchFindingRecord,
  ResearchProjectRecord,
  ResearchQuestion,
  ResearchRepository,
  ResearchSourceRecord,
} from '../../types';
import { assessFindingConfidence, legacyConfidence } from '../confidence';
import { analyzeEvidenceGaps } from '../gaps';
import { assessSourceRelations, independentSourceCount } from '../independence';
import { iso, type InvestigationEngineInput } from './runtime';

export async function createFindingForQuestion(input: {
  repository: ResearchRepository;
  project: ResearchProjectRecord;
  question: ResearchQuestion;
  runStartedAt: string;
  stageId: string;
  now: () => Date;
  record: InvestigationEngineInput['record'];
}): Promise<ResearchFindingRecord | null> {
  const { repository, project, question, runStartedAt, stageId, now, record } = input;
  const existing = (await repository.listFindings(project.ownerId, project.id)).find(
    (finding) => finding.questionId === question.id && finding.createdAt >= runStartedAt,
  );
  if (existing) return existing;

  const evidence = (await repository.listEvidence(project.ownerId, project.id)).filter(
    (item) => item.questionId === question.id && item.createdAt >= runStartedAt,
  );
  const sources = await repository.listSources(project.ownerId, project.id);
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  const compared: ComparedEvidence[] = evidence
    .map((item) => {
      const source = sourceById.get(item.sourceId);
      return source ? { evidence: item, source } : null;
    })
    .filter((entry): entry is ComparedEvidence => entry !== null);
  const usedSourceIds = [...new Set(compared.map((entry) => entry.source.id))];
  const usedSources = usedSourceIds
    .map((id) => sourceById.get(id))
    .filter((source): source is ResearchSourceRecord => source !== undefined);
  const relations = assessSourceRelations(usedSources);
  for (const relation of relations) {
    await repository.createSourceRelation({
      id: crypto.randomUUID(),
      researchId: project.id,
      ownerId: project.ownerId,
      leftSourceId: relation.leftSourceId,
      rightSourceId: relation.rightSourceId,
      relation: relation.relation,
      rationale: relation.rationale,
      createdAt: iso(now()),
    });
  }

  const independence = independentSourceCount(usedSourceIds, relations);
  const comparison = compareEvidence(compared);
  const status = findingStatus({
    evidenceCount: evidence.length,
    independentSources: independence.independent,
    conflictCount: comparison.conflicts.length,
  });
  const firstConflict = comparison.conflicts[0] ?? null;
  const statement =
    status === 'conflicting'
      ? `Sources disagree about: ${question.question}`
      : (evidence[0]?.claim ?? 'No evidence was retrieved for this question.');
  const conflict = firstConflict
    ? {
        reason: firstConflict.reason,
        leftEvidenceId: firstConflict.left.id,
        rightEvidenceId: firstConflict.right.id,
        leftSourceId: firstConflict.left.sourceId,
        rightSourceId: firstConflict.right.sourceId,
      }
    : null;
  const provisional: ResearchFindingRecord = {
    id: 'provisional',
    researchId: project.id,
    ownerId: project.ownerId,
    questionId: question.id,
    statement,
    status,
    confidence: 'unknown',
    evidenceIds: evidence.map((item) => item.id),
    conflict,
    createdAt: iso(now()),
    updatedAt: iso(now()),
  };
  const gapDrafts = analyzeEvidenceGaps({
    project,
    question,
    finding: provisional,
    evidence,
    sources,
  });
  const assessment = assessFindingConfidence({
    status,
    evidence,
    sources,
    independentSources: independence.independent,
    repeatedSources: independence.repeated,
    missingInformation: gapDrafts.map((draft) => draft.kind),
  });
  const finding = await repository.createFinding({
    id: crypto.randomUUID(),
    researchId: project.id,
    ownerId: project.ownerId,
    questionId: question.id,
    statement,
    status,
    confidence: legacyConfidence(assessment.label),
    evidenceIds: evidence.map((item) => item.id),
    conflict,
    confidenceLabel: assessment.label,
    assessment,
    createdAt: iso(now()),
    updatedAt: iso(now()),
  });
  for (const draft of gapDrafts) {
    await repository.upsertGap({
      id: crypto.randomUUID(),
      researchId: project.id,
      ownerId: project.ownerId,
      stageId,
      questionId: question.id,
      findingId: finding.id,
      kind: draft.kind,
      importance: draft.importance,
      status: 'open',
      reason: draft.reason,
      recommendedFollowup: draft.recommendedFollowup,
      evidenceIds: draft.evidenceIds,
      createdAt: iso(now()),
      updatedAt: iso(now()),
    });
  }
  if (question.gapId && status !== 'insufficient') {
    await repository.updateGap(project.ownerId, question.gapId, { status: 'resolved' });
  }
  await repository.updateQuestion(project.ownerId, question.id, {
    status:
      status === 'conflicting'
        ? 'conflicting'
        : status === 'insufficient'
          ? 'insufficient'
          : 'answered',
    answer: statement,
  });
  if (firstConflict) {
    await record(project, 'research.conflict.detected', 'comparing', {
      questionId: question.id,
      leftSourceId: firstConflict.left.sourceId,
      rightSourceId: firstConflict.right.sourceId,
    });
  }
  await record(project, 'research.evidence.verified', 'comparing', {
    questionId: question.id,
    findingId: finding.id,
    status,
    confidenceLabel: assessment.label,
    stageId,
  });
  return finding;
}
