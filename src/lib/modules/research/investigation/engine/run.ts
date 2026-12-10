import {
  ensureStages,
  iso,
  markRemainingSkipped,
  type InvestigationEngineInput,
  type InvestigationOutcome,
} from './runtime';
import { maybeCreateFollowup, processQuestionStage, runComparison } from './stages';
import { createPreviousReportSources } from './sources';
import { synthesize } from './synthesis';

export async function runInvestigation(
  input: InvestigationEngineInput,
): Promise<{ outcome: InvestigationOutcome; blocker: string | null }> {
  const {
    repository,
    ownerId,
    researchId,
    project,
    runStartedAt,
    controller,
    budget,
    now,
    record,
    getProject,
    updateProgress,
  } = input;
  let blocker: string | null = null;
  const questions = await repository.listQuestions(ownerId, researchId);
  await ensureStages(repository, ownerId, project, questions, now);
  if (project.parentResearchId) {
    await createPreviousReportSources({
      repository,
      project,
      questionId: questions[0]?.id ?? null,
      at: iso(now()),
      env: input.env,
    });
  }
  const seenExternal = new Set<string>();

  for (let guard = 0; guard < 30; guard += 1) {
    const current = await getProject();
    if (controller.signal.aborted || current.cancelRequested) {
      return { outcome: 'cancelled', blocker };
    }
    if (current.pauseRequested) return { outcome: 'paused', blocker };
    const stages = await repository.listStages(ownerId, researchId);
    const next = stages.find((stage) => ['pending', 'running', 'paused'].includes(stage.status));
    if (!next) break;
    if (!budget.checkTime()) {
      await markRemainingSkipped(
        repository,
        ownerId,
        researchId,
        budget.exhaustedReason ?? 'Budget exhausted.',
        now,
      );
      break;
    }
    const dependencyBlocked = next.dependencies.some((key) => {
      const dependency = stages.find((stage) => stage.key === key);
      return (
        dependency !== undefined && ['pending', 'running', 'paused'].includes(dependency.status)
      );
    });
    if (dependencyBlocked) {
      await repository.updateStage(ownerId, next.id, {
        status: 'skipped',
        errorCode: 'dependency_incomplete',
        errorDetail: 'A dependency did not complete before this stage was reached.',
        completedAt: iso(now()),
        updatedAt: iso(now()),
      });
      continue;
    }
    if (!budget.spend('stagesStarted')) {
      await markRemainingSkipped(
        repository,
        ownerId,
        researchId,
        budget.exhaustedReason ?? 'Budget exhausted.',
        now,
      );
      break;
    }
    await repository.updateStage(ownerId, next.id, {
      status: 'running',
      startedAt: iso(now()),
      attempt: next.attempt + 1,
      errorCode: null,
      errorDetail: null,
      updatedAt: iso(now()),
    });
    await record(current, 'research.investigation.stage.started', 'planned', {
      stageId: next.id,
      stageKey: next.key,
      stageKind: next.kind,
    });

    if (next.kind === 'synthesis') {
      await synthesize({
        repository,
        project: current,
        runStartedAt,
        blocker,
        budget,
        stageId: next.id,
        searchStatus: input.searchStatus,
        synthesizer: input.synthesizer,
        signal: controller.signal,
        now,
        record,
        updateProgress,
        getProject,
      });
    } else if (next.kind === 'comparison') {
      await runComparison({ repository, project: current, runStartedAt, record });
      await repository.updateStage(ownerId, next.id, {
        status: 'completed',
        completedAt: iso(now()),
        updatedAt: iso(now()),
      });
      await record(current, 'research.investigation.stage.completed', 'comparing', {
        stageId: next.id,
        stageKey: next.key,
      });
    } else {
      const result = await processQuestionStage({
        repository,
        project: current,
        stage: next,
        runStartedAt,
        controller,
        budget,
        seenExternal,
        knowledge: input.knowledge,
        searchProvider: input.searchProvider,
        pageFetcher: input.pageFetcher,
        env: input.env,
        searchStatus: input.searchStatus,
        now,
        record,
        isStopped: async () => {
          const latest = await getProject();
          if (controller.signal.aborted || latest.cancelRequested) return 'cancelled';
          if (latest.pauseRequested) return 'paused';
          return null;
        },
      });
      if (result.stopped) return { outcome: result.stopped, blocker };
      if (result.blocker) blocker = result.blocker;
      await repository.updateStage(ownerId, next.id, {
        status: result.status === 'blocked' ? 'blocked' : 'completed',
        completedAt: iso(now()),
        errorCode: result.status === 'blocked' ? 'stage_blocked' : null,
        errorDetail: result.blocker,
        updatedAt: iso(now()),
      });
      await record(
        current,
        result.status === 'blocked'
          ? 'research.investigation.stage.failed'
          : 'research.investigation.stage.completed',
        result.status === 'blocked' ? 'blocked' : 'completed',
        { stageId: next.id, stageKey: next.key, blocker: result.blocker },
      );
    }

    const after = await repository.listStages(ownerId, researchId);
    const pendingQuestionStage = after.some(
      (stage) =>
        ['landscape', 'investigation', 'verification', 'follow_up'].includes(stage.kind) &&
        ['pending', 'running', 'paused'].includes(stage.status),
    );
    const comparisonDone = after.some(
      (stage) => stage.kind === 'comparison' && stage.status === 'completed',
    );
    if (!pendingQuestionStage && !comparisonDone) {
      await maybeCreateFollowup({ repository, project: current, budget, now, record });
    }
    await input.saveBudget(budget, input.budgetCreatedAt);
  }

  const final = await getProject();
  if (final.status === 'running') {
    if (budget.exhaustedReason) {
      blocker = budget.exhaustedReason;
      const stages = await repository.listStages(ownerId, researchId);
      const synthesis = stages.find((stage) => stage.kind === 'synthesis');
      if (synthesis) {
        await synthesize({
          repository,
          project: final,
          runStartedAt,
          blocker,
          budget,
          stageId: synthesis.id,
          searchStatus: input.searchStatus,
          synthesizer: input.synthesizer,
          signal: controller.signal,
          now,
          record,
          updateProgress,
          getProject,
        });
      }
    } else {
      await repository.updateProject(ownerId, researchId, {
        status: 'needs_review',
        stage: 'completed',
        completedAt: iso(now()),
        errorDetail: 'The investigation ended without a synthesis stage.',
        updatedAt: iso(now()),
      });
    }
  }
  await input.saveBudget(budget, input.budgetCreatedAt);
  return { outcome: 'completed', blocker };
}
