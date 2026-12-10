import { generateResearchReport, validateReportCitations } from '../../report';
import type { ResearchSynthesizer } from '../../synthesis';
import type { ResearchProjectRecord, ResearchStatus } from '../../types';
import type { InvestigationBudget } from '../budget';
import { iso, unique, type InvestigationEngineInput, type SearchStatus } from './runtime';

export async function synthesize(input: {
  repository: InvestigationEngineInput['repository'];
  project: ResearchProjectRecord;
  runStartedAt: string;
  blocker: string | null;
  budget: InvestigationBudget;
  stageId: string;
  searchStatus: SearchStatus;
  synthesizer?: ResearchSynthesizer;
  signal?: AbortSignal;
  now: () => Date;
  record: InvestigationEngineInput['record'];
  updateProgress: InvestigationEngineInput['updateProgress'];
  getProject: InvestigationEngineInput['getProject'];
}): Promise<void> {
  const {
    repository,
    project,
    runStartedAt,
    blocker,
    budget,
    stageId,
    searchStatus,
    synthesizer,
    signal,
    now,
    record,
    updateProgress,
    getProject,
  } = input;
  const questions = await repository.listQuestions(project.ownerId, project.id);
  const evidence = (await repository.listEvidence(project.ownerId, project.id)).filter(
    (item) => item.createdAt >= runStartedAt,
  );
  const sources = (await repository.listSources(project.ownerId, project.id)).filter(
    (source) => source.createdAt >= runStartedAt,
  );
  const findings = (await repository.listFindings(project.ownerId, project.id)).filter(
    (finding) => finding.createdAt >= runStartedAt,
  );
  const stages = await repository.listStages(project.ownerId, project.id);
  const gaps = await repository.listGaps(project.ownerId, project.id);
  const budgetReason = budget.exhaustedReason;
  const limitations = unique([
    ...project.limitations,
    ...project.plan.limitations,
    ...(blocker ? [blocker] : []),
    ...(budgetReason ? [budgetReason] : []),
    ...(gaps.some((gap) => gap.status === 'open')
      ? ['Some evidence gaps remain open; see the gap list.']
      : []),
  ]);
  const allInsufficient =
    findings.length === 0 || findings.every((finding) => finding.status === 'insufficient');
  const finalStatus: ResearchStatus = budgetReason
    ? 'needs_review'
    : blocker
      ? evidence.length > 0
        ? 'needs_review'
        : 'blocked'
      : allInsufficient
        ? 'needs_review'
        : 'completed';
  let generated = generateResearchReport({
    project: { ...project, status: finalStatus },
    plan: project.plan,
    questions,
    findings,
    sources,
    evidence,
    generatedAt: iso(now()),
    searchProviderDetail: `${searchStatus.displayName} (${searchStatus.state})`,
    blocker,
    limitations,
    stages,
    gaps,
    budget: budget.snapshot(),
    budgetLimits: budget.limits,
  });
  let synthesis: {
    markdown: string;
    provider: string;
    model: string | null;
  } | null = null;
  let synthesisLimitation: string | null = null;
  if (
    synthesizer &&
    evidence.length > 0 &&
    findings.some((finding) => finding.status !== 'insufficient')
  ) {
    const outcome = await synthesizer.synthesize({
      project,
      plan: project.plan,
      questions,
      findings,
      evidence,
      sourceOrder: generated.sourceOrder,
      signal,
    });
    synthesis = outcome.contribution;
    synthesisLimitation = outcome.limitation;
    if (synthesisLimitation) limitations.push(synthesisLimitation);
    generated = generateResearchReport({
      project: { ...project, status: finalStatus },
      plan: project.plan,
      questions,
      findings,
      sources,
      evidence,
      generatedAt: iso(now()),
      searchProviderDetail: `${searchStatus.displayName} (${searchStatus.state})`,
      blocker,
      limitations,
      stages,
      gaps,
      budget: budget.snapshot(),
      budgetLimits: budget.limits,
      synthesis,
      synthesisLimitation,
    });
  }
  const validation = validateReportCitations(generated.markdown, generated.sourceOrder);
  if (!validation.ok) {
    throw new Error(`Report contains invalid citations: ${validation.invalid.join(', ')}`);
  }
  const citations = [];
  for (const spec of generated.citationSpecs) {
    citations.push(
      await repository.createCitation({
        id: crypto.randomUUID(),
        researchId: project.id,
        ownerId: project.ownerId,
        evidenceId: spec.evidenceId,
        sourceId: spec.sourceId,
        claim: spec.claim,
        createdAt: iso(now()),
      }),
    );
  }
  const version = project.reportVersion + 1;
  await repository.createReport({
    id: crypto.randomUUID(),
    researchId: project.id,
    ownerId: project.ownerId,
    version,
    markdown: generated.markdown,
    findings,
    limitations,
    citations,
    generatedAt: iso(now()),
    createdAt: iso(now()),
  });
  await repository.updateProject(project.ownerId, project.id, {
    status: finalStatus,
    stage: finalStatus === 'blocked' ? 'blocked' : 'completed',
    reportVersion: version,
    limitations,
    provider: synthesis?.provider ?? project.provider,
    model: synthesis?.model ?? project.model,
    completedAt: iso(now()),
    errorCode: blocker || budgetReason ? 'search_unavailable' : null,
    errorDetail: blocker ?? budgetReason,
    updatedAt: iso(now()),
  });
  await repository.updateStage(project.ownerId, stageId, {
    status: 'completed',
    completedAt: iso(now()),
    errorCode: blocker || budgetReason ? 'limited' : null,
    errorDetail: blocker ?? budgetReason,
    updatedAt: iso(now()),
  });
  const finalProject = await getProject();
  await updateProgress(
    finalStatus === 'blocked' ? 'blocked' : 'completed',
    finalStatus === 'blocked'
      ? 'Research is blocked because no external search provider is available and no internal evidence was found.'
      : 'Research report generated.',
  );
  await record(finalProject, 'research.report.completed', finalProject.stage, {
    reportVersion: version,
    status: finalStatus,
    sourceCount: generated.sourceOrder.length,
    findingCount: findings.length,
    aiSynthesis: Boolean(synthesis),
  });
  await record(finalProject, 'research.investigation.synthesis.completed', 'completed', {
    reportVersion: version,
    status: finalStatus,
    stageCount: stages.length,
    gapCount: gaps.length,
  });
}
