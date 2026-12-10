import type { ResearchProjectRecord, ResearchRepository, ResearchStageRecord } from '../../types';
import type { InvestigationBudget } from '../budget';
import { planFollowupStage } from '../planner';
import { createFindingForQuestion } from './findings';
import { createInternalSource, runExternalSearch } from './sources';
import {
  iso,
  type Env,
  type InvestigationEngineInput,
  type PageFetcher,
  type SearchStatus,
} from './runtime';

export async function processQuestionStage(input: {
  repository: ResearchRepository;
  project: ResearchProjectRecord;
  stage: ResearchStageRecord;
  runStartedAt: string;
  controller: AbortController;
  budget: InvestigationBudget;
  seenExternal: Set<string>;
  knowledge: InvestigationEngineInput['knowledge'];
  searchProvider: InvestigationEngineInput['searchProvider'];
  pageFetcher: PageFetcher;
  env: Env;
  searchStatus: SearchStatus;
  now: () => Date;
  record: InvestigationEngineInput['record'];
  isStopped: () => Promise<'paused' | 'cancelled' | null>;
}): Promise<{
  status: 'completed' | 'blocked';
  blocker: string | null;
  stopped: 'paused' | 'cancelled' | null;
}> {
  const {
    repository,
    project,
    stage,
    runStartedAt,
    controller,
    budget,
    seenExternal,
    knowledge,
    searchProvider,
    pageFetcher,
    env,
    searchStatus,
    now,
    record,
    isStopped,
  } = input;
  const questions = (await repository.listQuestions(project.ownerId, project.id)).filter(
    (question) => stage.questionIds.includes(question.id),
  );
  let blocker: string | null = null;
  for (const question of questions) {
    const stopped = await isStopped();
    if (stopped) return { status: 'blocked', blocker: stopped, stopped };
    if (budget.exhaustedReason) {
      blocker = budget.exhaustedReason;
      break;
    }
    const already = (await repository.listFindings(project.ownerId, project.id)).some(
      (finding) => finding.questionId === question.id && finding.createdAt >= runStartedAt,
    );
    if (already) continue;
    await repository.updateQuestion(project.ownerId, question.id, { status: 'searching' });
    const result = await knowledge.search(project.ownerId, question.question, {
      sources: ['memory', 'project', 'document', 'drive', 'conversation'],
      limit: 3,
    });
    const seenInternal = new Set<string>();
    for (const hit of result.hits) {
      const key = `${hit.source}:${hit.sourceRef.id}`;
      if (seenInternal.has(key)) continue;
      seenInternal.add(key);
      if (!budget.spend('sources')) {
        blocker = budget.exhaustedReason;
        break;
      }
      await createInternalSource({
        repository,
        project,
        questionId: question.id,
        hit,
        at: iso(now()),
        env,
      });
    }
    if (blocker) break;
    if (project.plan.mode === 'hybrid') {
      if (!searchStatus.available) {
        blocker = `External search is ${searchStatus.state.replaceAll('_', ' ')}. ${searchStatus.detail}`;
      } else {
        const externalBlocker = await runExternalSearch({
          repository,
          project,
          question,
          controller,
          budget,
          seen: seenExternal,
          searchProvider,
          pageFetcher,
          env,
          searchStatus,
          now,
          record,
        });
        if (externalBlocker) blocker = externalBlocker;
      }
    }
    await createFindingForQuestion({
      repository,
      project,
      question,
      runStartedAt,
      stageId: stage.id,
      now,
      record,
    });
    if (budget.exhaustedReason) {
      blocker = budget.exhaustedReason;
      break;
    }
  }
  return { status: blocker ? 'blocked' : 'completed', blocker, stopped: null };
}

export async function maybeCreateFollowup(input: {
  repository: ResearchRepository;
  project: ResearchProjectRecord;
  budget: InvestigationBudget;
  now: () => Date;
  record: InvestigationEngineInput['record'];
}): Promise<ResearchStageRecord | null> {
  const { repository, project, budget, now, record } = input;
  if (!budget.canSpend('followupRounds')) return null;
  const gaps = (await repository.listGaps(project.ownerId, project.id)).filter(
    (gap) => gap.status === 'open' && gap.importance !== 'low',
  );
  if (gaps.length === 0) return null;
  const questions = await repository.listQuestions(project.ownerId, project.id);
  const alreadyLinked = new Set(questions.map((question) => question.gapId).filter(Boolean));
  const candidates = gaps.filter((gap) => !alreadyLinked.has(gap.id)).slice(0, 3);
  if (candidates.length === 0 || !budget.spend('followupRounds')) return null;
  const round = budget.used.followupRounds;
  const stages = await repository.listStages(project.ownerId, project.id);
  const dependencies = stages
    .filter((stage) => stage.kind !== 'synthesis' && stage.kind !== 'comparison')
    .map((stage) => stage.key);
  const planned = planFollowupStage(
    round,
    dependencies,
    `Resolve ${candidates.length} recorded evidence gap${candidates.length === 1 ? '' : 's'}.`,
  );
  const at = iso(now());
  const created = await repository.createStages(project.ownerId, project.id, [
    {
      id: crypto.randomUUID(),
      researchId: project.id,
      ownerId: project.ownerId,
      sequence: 100 + round * 10,
      key: planned.key,
      kind: planned.kind,
      title: planned.title,
      objective: planned.objective,
      status: 'pending',
      dependencies: planned.dependencies,
      questionIds: [],
      createdAt: at,
      updatedAt: at,
    },
  ]);
  const stage = created[0];
  if (!stage) return null;
  const nextSequence = questions.reduce((max, question) => Math.max(max, question.sequence), 0) + 1;
  const newQuestions: string[] = [];
  for (let index = 0; index < candidates.length; index += 1) {
    const gap = candidates[index];
    if (!gap) continue;
    const parent = questions.find((question) => question.id === gap.questionId);
    const question = await repository.createQuestion({
      id: crypto.randomUUID(),
      researchId: project.id,
      ownerId: project.ownerId,
      sequence: nextSequence + index,
      question: gap.recommendedFollowup,
      rationale: `Generated from an evidence gap: ${gap.reason}`,
      sourceTypes: parent?.sourceTypes ?? project.plan.sourceCategories,
      status: 'pending',
      answer: null,
      stageId: stage.id,
      parentQuestionId: gap.questionId,
      gapId: gap.id,
      followupRound: round,
      createdAt: at,
      updatedAt: at,
    });
    newQuestions.push(question.id);
  }
  await repository.attachStageQuestions(project.ownerId, project.id, stage.id, newQuestions);
  await record(project, 'research.investigation.followup.created', 'planned', {
    stageId: stage.id,
    gapCount: candidates.length,
    round,
  });
  return { ...stage, questionIds: newQuestions };
}

export async function runComparison(input: {
  repository: ResearchRepository;
  project: ResearchProjectRecord;
  runStartedAt: string;
  record: InvestigationEngineInput['record'];
}): Promise<void> {
  const { repository, project, runStartedAt, record } = input;
  const findings = (await repository.listFindings(project.ownerId, project.id)).filter(
    (finding) => finding.createdAt >= runStartedAt,
  );
  const gaps = await repository.listGaps(project.ownerId, project.id);
  const open = gaps.filter((gap) => gap.status === 'open');
  for (const gap of open) {
    await record(project, 'research.investigation.gap.detected', 'comparing', {
      gapId: gap.id,
      kind: gap.kind,
      importance: gap.importance,
    });
  }
  await record(project, 'research.investigation.conflict.updated', 'comparing', {
    findingCount: findings.length,
    conflictCount: findings.filter((finding) => finding.status === 'conflicting').length,
    openGapCount: open.length,
  });
}
