import { getServerEnv } from '@/lib/platform/env';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';
import { getKnowledgeService, type KnowledgeService } from '@/lib/modules/knowledge';
import {
  createEnvelope,
  WATERFLOW_TOPICS,
  type WaterflowTopic,
} from '@/lib/modules/waterflow/events';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';

import { buildResearchPlan } from './classification';
import { ensureStages, resetStagesForRun, runInvestigation } from './investigation/engine';
import {
  budgetLimitsFromEnv,
  compareReportVersions,
  emptyBudgetUsage,
  InvestigationBudget,
} from './investigation';
import { fetchReadablePage, type FetchedPage } from './fetch';
import { assertResearchRateLimit } from './limits';
import { getSearchProvider, type SearchProvider } from './providers';
import { detailFor, getResearchRepository } from './sqlite-repository';
import { createGeminiResearchSynthesizer, type ResearchSynthesizer } from './synthesis';
import { createTasksFromResearch, type ResearchTaskBridgeOptions } from './tasks';
import type {
  CreateResearchInput,
  ResearchDetail,
  ResearchExport,
  ResearchBudgetRecord,
  ResearchPlan,
  ResearchProjectRecord,
  ResearchRepository,
  ResearchScope,
  ResearchStatusSummary,
  ResearchStatus,
  ResearchTaskConversion,
  ResearchVersionComparison,
  UpdateResearchInput,
} from './types';

export type ResearchPageFetcher = (
  url: string,
  options?: { signal?: AbortSignal },
) => Promise<FetchedPage>;

export interface ResearchService {
  create(ownerId: string, input: CreateResearchInput): Promise<ResearchDetail>;
  get(ownerId: string, researchId: string): Promise<ResearchDetail | null>;
  list(
    ownerId: string,
    options?: { status?: ResearchStatus | null; limit?: number; includeArchived?: boolean },
  ): Promise<{ items: ResearchProjectRecord[]; total: number }>;
  update(ownerId: string, researchId: string, input: UpdateResearchInput): Promise<ResearchDetail>;
  start(ownerId: string, researchId: string): Promise<ResearchDetail>;
  run(ownerId: string, researchId: string): Promise<ResearchDetail>;
  cancel(ownerId: string, researchId: string): Promise<ResearchDetail>;
  archive(ownerId: string, researchId: string): Promise<ResearchDetail>;
  remove(ownerId: string, researchId: string): Promise<void>;
  refresh(ownerId: string, researchId: string): Promise<ResearchDetail>;
  continue(ownerId: string, researchId: string): Promise<ResearchDetail>;
  pause(ownerId: string, researchId: string): Promise<ResearchDetail>;
  resume(ownerId: string, researchId: string): Promise<ResearchDetail>;
  compareVersions(
    ownerId: string,
    researchId: string,
    fromVersion?: number,
    toVersion?: number,
  ): Promise<ResearchVersionComparison>;
  providerStatus(): Promise<Awaited<ReturnType<SearchProvider['status']>>>;
  verifySearchProvider(ownerId: string): Promise<Awaited<ReturnType<SearchProvider['status']>>>;
  exportMarkdown(ownerId: string, researchId: string): Promise<ResearchExport>;
  exportText(ownerId: string, researchId: string): Promise<ResearchExport>;
  createTasks(
    ownerId: string,
    researchId: string,
    options?: ResearchTaskBridgeOptions,
  ): Promise<ResearchTaskConversion>;
  status(ownerId: string): Promise<ResearchStatusSummary>;
}

export interface ResearchServiceOptions {
  repository?: ResearchRepository;
  knowledge?: Pick<KnowledgeService, 'search'>;
  searchProvider?: SearchProvider;
  pageFetcher?: ResearchPageFetcher;
  synthesizer?: ResearchSynthesizer;
  bus?: WaterflowBus;
  now?: () => Date;
}

const TERMINAL_STATUSES: ResearchStatus[] = [
  'completed',
  'failed',
  'cancelled',
  'needs_review',
  'blocked',
  'archived',
];

function iso(value: Date): string {
  return value.toISOString();
}

function isTerminal(status: ResearchStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.trim().length > 0))];
}

function markdownToText(markdown: string): string {
  return markdown
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '- ')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'research-report'
  );
}

function mergeScope(base: ResearchScope, patch: Partial<ResearchScope> | undefined): ResearchScope {
  if (!patch) return base;
  return {
    geographic: patch.geographic === undefined ? base.geographic : patch.geographic,
    timeRange: patch.timeRange === undefined ? base.timeRange : patch.timeRange,
    freshness: patch.freshness ?? base.freshness,
    sourceCategories: patch.sourceCategories ?? base.sourceCategories,
    notes: patch.notes ?? base.notes,
  };
}

function questionsFromPlan(plan: ResearchPlan, researchId: string, ownerId: string, at: string) {
  return plan.questions.map((question, index) => ({
    id: crypto.randomUUID(),
    researchId,
    ownerId,
    sequence: index + 1,
    question: question.question,
    rationale: question.rationale,
    sourceTypes: question.sourceTypes,
    status: 'pending' as const,
    answer: null,
    createdAt: at,
    updatedAt: at,
  }));
}

function searchErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return 'search_failed';
}

export function createResearchService(options: ResearchServiceOptions = {}): ResearchService {
  const repository = options.repository ?? getResearchRepository();
  const knowledge = options.knowledge ?? getKnowledgeService();
  const searchProvider = options.searchProvider ?? getSearchProvider();
  const pageFetcher: ResearchPageFetcher =
    options.pageFetcher ?? ((url, fetchOptions) => fetchReadablePage(url, fetchOptions));
  const synthesizer = options.synthesizer ?? createGeminiResearchSynthesizer();
  const bus = options.bus ?? waterflow;
  const now = options.now ?? (() => new Date());
  const env = getServerEnv();
  const active = new Map<string, AbortController>();

  function publish(topic: WaterflowTopic, payload: Record<string, unknown>): void {
    void bus.publish(createEnvelope(topic, 'research.service', payload));
  }

  async function record(
    project: ResearchProjectRecord,
    topic: WaterflowTopic,
    stage: ResearchProjectRecord['stage'],
    payload: Record<string, unknown> = {},
  ): Promise<void> {
    const at = iso(now());
    await repository.appendEvent({
      id: crypto.randomUUID(),
      researchId: project.id,
      ownerId: project.ownerId,
      topic,
      stage,
      payload,
      correlationId: project.correlationId,
      createdAt: at,
    });
    publish(topic, {
      researchId: project.id,
      stage,
      ...payload,
    });
  }

  async function updateProgress(
    ownerId: string,
    researchId: string,
    stage: ResearchProjectRecord['stage'],
    message: string,
  ): Promise<ResearchProjectRecord> {
    const [questions, searches, sources, evidence, findings] = await Promise.all([
      repository.listQuestions(ownerId, researchId),
      repository.listSearches(ownerId, researchId),
      repository.listSources(ownerId, researchId),
      repository.listEvidence(ownerId, researchId),
      repository.listFindings(ownerId, researchId),
    ]);
    return repository.updateProject(ownerId, researchId, {
      stage,
      progress: {
        stage,
        message,
        questionsTotal: questions.length,
        questionsCompleted: questions.filter((question) =>
          ['answered', 'insufficient', 'conflicting'].includes(question.status),
        ).length,
        searchesCompleted: searches.filter((search) => search.status === 'completed').length,
        searchesFailed: searches.filter((search) => search.status === 'failed').length,
        sourcesDiscovered: sources.length,
        sourcesRetrieved: sources.filter((source) => source.state === 'retrieved').length,
        sourcesUnavailable: sources.filter((source) => source.state === 'unavailable').length,
        evidenceCount: evidence.length,
        conflicts: findings.filter((finding) => finding.status === 'conflicting').length,
        updatedAt: iso(now()),
      },
    });
  }

  async function getOrThrow(ownerId: string, researchId: string): Promise<ResearchProjectRecord> {
    const project = await repository.getProject(ownerId, researchId);
    if (!project) throw new NotFoundError('Research project not found.');
    return project;
  }

  async function detailOrThrow(ownerId: string, researchId: string): Promise<ResearchDetail> {
    const detail = await detailFor(repository, ownerId, researchId);
    if (!detail) throw new NotFoundError('Research project not found.');
    return detail;
  }

  async function searchStatusDetail(): Promise<Awaited<ReturnType<SearchProvider['status']>>> {
    return searchProvider.status();
  }

  async function execute(
    ownerId: string,
    researchId: string,
    controller: AbortController,
  ): Promise<void> {
    const project = await getOrThrow(ownerId, researchId);
    const runStartedAt = project.startedAt ?? iso(now());
    const { budget, createdAt: budgetCreatedAt } = await loadBudget(
      ownerId,
      researchId,
      runStartedAt,
    );
    try {
      const result = await runInvestigation({
        ownerId,
        researchId,
        project,
        runStartedAt,
        controller,
        repository,
        knowledge,
        searchProvider,
        pageFetcher,
        synthesizer,
        env,
        searchStatus: await searchStatusDetail(),
        budget,
        budgetCreatedAt,
        now,
        getProject: () => getOrThrow(ownerId, researchId),
        record,
        updateProgress: (stage, message) => updateProgress(ownerId, researchId, stage, message),
        saveBudget: (nextBudget, createdAt) =>
          saveBudget(ownerId, researchId, nextBudget, createdAt),
      });
      if (result.outcome === 'cancelled') {
        await finishCancelled(ownerId, researchId);
      } else if (result.outcome === 'paused') {
        await finishPaused(ownerId, researchId);
      }
    } catch (error) {
      const latest = await repository.getProject(ownerId, researchId);
      if (controller.signal.aborted || latest?.cancelRequested) {
        await finishCancelled(ownerId, researchId);
        return;
      }
      logger.error('research.execution_failed', { researchId, error });
      const at = iso(now());
      const failed = await repository.updateProject(ownerId, researchId, {
        status: 'failed',
        stage: 'failed',
        errorCode: 'research_failed',
        errorDetail: 'The research run failed. Inspect the recorded events and retry.',
        completedAt: at,
        updatedAt: at,
      });
      await record(failed, WATERFLOW_TOPICS.researchFailed, 'failed', {
        reason: 'research_failed',
      });
      await updateProgress(ownerId, researchId, 'failed', 'Research failed.');
    } finally {
      active.delete(researchId);
    }
  }

  async function loadBudget(
    ownerId: string,
    researchId: string,
    startedAt: string | null,
  ): Promise<{ budget: InvestigationBudget; createdAt: string }> {
    const record = await repository.getBudget(ownerId, researchId);
    const at = record?.createdAt ?? iso(now());
    return {
      budget: new InvestigationBudget(record, new Date(startedAt ?? at).getTime()),
      createdAt: at,
    };
  }

  async function saveBudget(
    ownerId: string,
    researchId: string,
    budget: InvestigationBudget,
    createdAt: string,
  ): Promise<ResearchBudgetRecord> {
    return repository.saveBudget({
      researchId,
      ownerId,
      limits: budget.limits,
      used: budget.snapshot(),
      exhaustedReason: budget.exhaustedReason,
      createdAt,
      updatedAt: iso(now()),
    });
  }

  async function finishPaused(ownerId: string, researchId: string): Promise<void> {
    const at = iso(now());
    for (const stage of await repository.listStages(ownerId, researchId)) {
      if (stage.status === 'running') {
        await repository.updateStage(ownerId, stage.id, {
          status: 'paused',
          errorCode: 'owner_paused',
          errorDetail: 'Paused by the owner.',
          updatedAt: at,
        });
      }
    }
    const paused = await repository.updateProject(ownerId, researchId, {
      status: 'paused',
      pauseRequested: true,
      updatedAt: at,
    });
    await record(paused, WATERFLOW_TOPICS.researchInvestigationPaused, 'planned', {
      reason: 'owner_paused',
    });
    await updateProgress(ownerId, researchId, 'planned', 'Investigation paused by the owner.');
  }

  async function finishCancelled(ownerId: string, researchId: string): Promise<void> {
    const at = iso(now());
    const cancelled = await repository.updateProject(ownerId, researchId, {
      status: 'cancelled',
      stage: 'cancelled',
      cancelRequested: true,
      cancelledAt: at,
      completedAt: at,
    });
    await record(cancelled, WATERFLOW_TOPICS.researchCancelled, 'cancelled', {
      reason: 'owner_cancelled',
    });
    await updateProgress(ownerId, researchId, 'cancelled', 'Research cancelled by the owner.');
  }

  async function create(ownerId: string, input: CreateResearchInput): Promise<ResearchDetail> {
    assertResearchRateLimit(ownerId);
    const objective = input.objective.trim();
    if (objective.length < 3) throw new ValidationError('A research objective is required.');
    if (objective.length > 2_000) throw new ValidationError('The research objective is too long.');
    if (input.idempotencyKey) {
      const existing = await repository.listProjects(ownerId, {
        limit: 100,
        includeArchived: true,
      });
      const match = existing.items.find(
        (project) => project.idempotencyKey === input.idempotencyKey,
      );
      if (match) return detailOrThrow(ownerId, match.id);
    }
    const plan = buildResearchPlan(objective);
    if (input.mode) plan.mode = input.mode;
    if (input.scope) plan.scope = mergeScope(plan.scope, input.scope);
    if (input.discoveryKind) plan.discoveryKind = input.discoveryKind;
    if (input.title?.trim()) plan.title = input.title.trim().slice(0, 200);
    const searchStatus = await searchStatusDetail();
    const limitations = unique([
      ...plan.limitations,
      ...(plan.mode === 'hybrid' && !searchStatus.available
        ? [`External search is not available: ${searchStatus.detail}`]
        : []),
    ]);
    const at = iso(now());
    const project = await repository.createProject({
      id: crypto.randomUUID(),
      ownerId,
      title: plan.title,
      objective,
      researchType: plan.researchType,
      mode: plan.mode,
      status: plan.requiresClarification ? 'draft' : 'planned',
      stage: 'planned',
      scope: plan.scope,
      plan,
      limitations,
      provider: null,
      model: null,
      searchProvider: searchStatus.id,
      parentResearchId: input.parentResearchId ?? null,
      correlationId: crypto.randomUUID(),
      idempotencyKey: input.idempotencyKey ?? null,
      createdAt: at,
      updatedAt: at,
    });
    await repository.replaceQuestions(
      ownerId,
      project.id,
      questionsFromPlan(plan, project.id, ownerId, at),
    );
    await record(project, WATERFLOW_TOPICS.researchCreated, 'planned', {
      researchType: plan.researchType,
      mode: plan.mode,
      questionCount: plan.questions.length,
    });
    await record(project, WATERFLOW_TOPICS.researchPlanned, 'planned', {
      questionCount: plan.questions.length,
      searchProvider: searchStatus.id,
    });
    return detailOrThrow(ownerId, project.id);
  }

  async function update(
    ownerId: string,
    researchId: string,
    input: UpdateResearchInput,
  ): Promise<ResearchDetail> {
    const project = await getOrThrow(ownerId, researchId);
    if (project.status === 'running') {
      throw new ConflictError('Cancel or wait for the running research before editing it.');
    }
    if (project.status === 'archived')
      throw new ConflictError('Archived research cannot be edited.');
    if (project.status === 'completed') {
      throw new ConflictError('Completed research is preserved. Continue it to start a new run.');
    }
    const objective = input.objective?.trim() ?? project.objective;
    if (objective.length < 3) throw new ValidationError('A research objective is required.');
    const rebuilt = input.objective !== undefined ? buildResearchPlan(objective) : project.plan;
    const plan: ResearchPlan = {
      ...rebuilt,
      title: input.title?.trim() || project.title,
      mode: input.mode ?? project.mode,
      scope: mergeScope(rebuilt.scope, input.scope),
    };
    if (input.mode) plan.mode = input.mode;
    const questions = input.questions
      ? input.questions.map((question, index) => ({
          id: crypto.randomUUID(),
          researchId,
          ownerId,
          sequence: index + 1,
          question: question.question.trim(),
          rationale: question.rationale?.trim() || 'Owner-edited research question.',
          sourceTypes: question.sourceTypes ?? plan.sourceCategories,
          status: 'pending' as const,
          answer: null,
          createdAt: iso(now()),
          updatedAt: iso(now()),
        }))
      : questionsFromPlan(plan, researchId, ownerId, iso(now()));
    if (questions.some((question) => question.question.length < 3)) {
      throw new ValidationError('Each research question must contain at least three characters.');
    }
    plan.questions = questions.map((question) => ({
      question: question.question,
      rationale: question.rationale,
      sourceTypes: question.sourceTypes,
    }));
    const updated = await repository.updateProject(ownerId, researchId, {
      title: plan.title,
      objective,
      mode: plan.mode,
      status: plan.requiresClarification ? 'draft' : 'planned',
      stage: 'planned',
      scope: plan.scope,
      plan,
      limitations: plan.limitations,
      completedAt: null,
      errorCode: null,
      errorDetail: null,
    });
    await repository.replaceQuestions(ownerId, researchId, questions);
    await record(updated, WATERFLOW_TOPICS.researchPlanned, 'planned', {
      questionCount: questions.length,
      edited: true,
    });
    return detailOrThrow(ownerId, researchId);
  }

  async function beginRun(
    ownerId: string,
    researchId: string,
    awaitCompletion: boolean,
  ): Promise<ResearchDetail> {
    assertResearchRateLimit(ownerId);
    const project = await getOrThrow(ownerId, researchId);
    if (project.status === 'running' || active.has(researchId)) {
      throw new ConflictError('This research is already running.');
    }
    if (project.status === 'archived') throw new ConflictError('Archived research cannot run.');
    if (project.status === 'completed') {
      throw new ConflictError('Completed research is preserved. Use Refresh or Continue.');
    }
    if (project.plan.requiresClarification) {
      throw new ValidationError(
        project.plan.clarificationQuestion ?? 'The research objective needs clarification.',
      );
    }
    const at = iso(now());
    const running = await repository.updateProject(ownerId, researchId, {
      status: 'running',
      stage: 'planned',
      startedAt: at,
      completedAt: null,
      cancelledAt: null,
      cancelRequested: false,
      pauseRequested: false,
      errorCode: null,
      errorDetail: null,
      updatedAt: at,
    });
    await resetStagesForRun(repository, ownerId, researchId, now);
    const questions = await repository.listQuestions(ownerId, researchId);
    await ensureStages(repository, ownerId, running, questions, now);
    await repository.saveBudget({
      researchId,
      ownerId,
      limits: budgetLimitsFromEnv(),
      used: emptyBudgetUsage(),
      exhaustedReason: null,
      createdAt: at,
      updatedAt: at,
    });
    await record(running, WATERFLOW_TOPICS.researchStarted, 'planned', {
      questionCount: questions.length,
    });
    const controller = new AbortController();
    active.set(researchId, controller);
    if (awaitCompletion) {
      await execute(ownerId, researchId, controller);
      return detailOrThrow(ownerId, researchId);
    }
    void execute(ownerId, researchId, controller).catch((error: unknown) => {
      logger.error('research.background_failed', { researchId, error });
    });
    return detailOrThrow(ownerId, researchId);
  }

  async function resumeRun(ownerId: string, researchId: string): Promise<ResearchDetail> {
    assertResearchRateLimit(ownerId);
    const project = await getOrThrow(ownerId, researchId);
    if (project.status === 'completed' || project.status === 'archived') {
      throw new ConflictError('Completed or archived research cannot be resumed.');
    }
    if (active.has(researchId)) throw new ConflictError('This research is already running.');
    const at = iso(now());
    const stages = await repository.listStages(ownerId, researchId);
    for (const stage of stages) {
      if (stage.status === 'running' || stage.status === 'paused') {
        await repository.updateStage(ownerId, stage.id, {
          status: 'pending',
          errorCode: null,
          errorDetail: null,
          updatedAt: at,
        });
      }
    }
    const running = await repository.updateProject(ownerId, researchId, {
      status: 'running',
      stage: 'planned',
      startedAt: project.startedAt ?? at,
      completedAt: null,
      cancelledAt: null,
      cancelRequested: false,
      pauseRequested: false,
      errorCode: null,
      errorDetail: null,
      updatedAt: at,
    });
    await record(running, WATERFLOW_TOPICS.researchInvestigationResumed, 'planned', {
      resumeCount: (running.progress as unknown as { resumeCount?: number }).resumeCount ?? 0,
    });
    const controller = new AbortController();
    active.set(researchId, controller);
    void execute(ownerId, researchId, controller).catch((error: unknown) => {
      logger.error('research.background_failed', { researchId, error });
    });
    return detailOrThrow(ownerId, researchId);
  }

  async function followUp(
    ownerId: string,
    researchId: string,
    startImmediately: boolean,
  ): Promise<ResearchDetail> {
    const parent = await detailOrThrow(ownerId, researchId);
    const child = await create(ownerId, {
      title: `${parent.title} (continued)`,
      objective: parent.objective,
      mode: parent.mode,
      scope: parent.scope,
      parentResearchId: parent.id,
      idempotencyKey: crypto.randomUUID(),
    });
    if (parent.questions.length > 0) {
      const at = iso(now());
      const questions = parent.questions.map((question, index) => ({
        id: crypto.randomUUID(),
        researchId: child.id,
        ownerId,
        sequence: index + 1,
        question: question.question,
        rationale: question.rationale,
        sourceTypes: question.sourceTypes,
        status: 'pending' as const,
        answer: null,
        createdAt: at,
        updatedAt: at,
      }));
      await repository.replaceQuestions(ownerId, child.id, questions);
      await repository.updateProject(ownerId, child.id, {
        plan: {
          ...child.plan,
          questions: questions.map((question) => ({
            question: question.question,
            rationale: question.rationale,
            sourceTypes: question.sourceTypes,
          })),
        },
      });
      await record(child, WATERFLOW_TOPICS.researchPlanned, 'planned', {
        questionCount: questions.length,
        continuedFrom: parent.id,
      });
    }
    await record(child, WATERFLOW_TOPICS.researchRefreshed, 'planned', {
      parentResearchId: parent.id,
      refresh: startImmediately,
    });
    if (startImmediately) return beginRun(ownerId, child.id, false);
    return detailOrThrow(ownerId, child.id);
  }

  return {
    create,
    get: (ownerId, researchId) => detailFor(repository, ownerId, researchId),
    list: (ownerId, listOptions) => repository.listProjects(ownerId, listOptions),

    update,

    start: (ownerId, researchId) => beginRun(ownerId, researchId, false),

    run: (ownerId, researchId) => beginRun(ownerId, researchId, true),

    async cancel(ownerId, researchId) {
      const project = await getOrThrow(ownerId, researchId);
      if (
        isTerminal(project.status) &&
        project.status !== 'needs_review' &&
        project.status !== 'blocked'
      ) {
        return detailOrThrow(ownerId, researchId);
      }
      const controller = active.get(researchId);
      controller?.abort(new Error('Cancelled by the owner.'));
      active.delete(researchId);
      const at = iso(now());
      const cancelled = await repository.updateProject(ownerId, researchId, {
        status: 'cancelled',
        stage: 'cancelled',
        cancelRequested: true,
        cancelledAt: at,
        completedAt: at,
      });
      await record(cancelled, WATERFLOW_TOPICS.researchCancelled, 'cancelled', {
        reason: 'owner_cancelled',
      });
      await updateProgress(ownerId, researchId, 'cancelled', 'Research cancelled by the owner.');
      return detailOrThrow(ownerId, researchId);
    },

    async archive(ownerId, researchId) {
      const project = await getOrThrow(ownerId, researchId);
      if (project.status === 'running') {
        throw new ConflictError('Cancel the running research before archiving it.');
      }
      const archived = await repository.updateProject(ownerId, researchId, {
        status: 'archived',
        archivedAt: iso(now()),
      });
      await record(archived, WATERFLOW_TOPICS.researchProgressUpdated, 'completed', {
        status: 'archived',
      });
      return detailOrThrow(ownerId, researchId);
    },

    async remove(ownerId, researchId) {
      await getOrThrow(ownerId, researchId);
      await repository.updateProject(ownerId, researchId, {
        deletedAt: iso(now()),
        status: 'cancelled',
      });
    },

    refresh: (ownerId, researchId) => followUp(ownerId, researchId, true),

    continue: (ownerId, researchId) => followUp(ownerId, researchId, false),

    async pause(ownerId, researchId) {
      const project = await getOrThrow(ownerId, researchId);
      if (
        isTerminal(project.status) &&
        project.status !== 'needs_review' &&
        project.status !== 'blocked'
      ) {
        return detailOrThrow(ownerId, researchId);
      }
      const at = iso(now());
      const paused = await repository.updateProject(ownerId, researchId, {
        status: 'paused',
        pauseRequested: true,
        updatedAt: at,
      });
      for (const stage of await repository.listStages(ownerId, researchId)) {
        if (stage.status === 'running') {
          await repository.updateStage(ownerId, stage.id, {
            status: 'paused',
            errorCode: 'owner_paused',
            errorDetail: 'Paused by the owner.',
            updatedAt: at,
          });
        }
      }
      await record(paused, WATERFLOW_TOPICS.researchInvestigationPaused, 'planned', {
        reason: 'owner_paused',
      });
      await updateProgress(ownerId, researchId, 'planned', 'Investigation paused by the owner.');
      return detailOrThrow(ownerId, researchId);
    },

    resume: (ownerId, researchId) => resumeRun(ownerId, researchId),

    async compareVersions(ownerId, researchId, fromVersion, toVersion) {
      for (const value of [fromVersion, toVersion]) {
        if (value !== undefined && (!Number.isInteger(value) || value < 1)) {
          throw new ValidationError('Report versions must be positive integers.');
        }
      }
      const detail = await detailOrThrow(ownerId, researchId);
      if (detail.reports.length < 2) {
        throw new ValidationError('At least two report versions are required for a comparison.');
      }
      const latest = detail.reports[0];
      const targetVersion = toVersion ?? latest?.version;
      const sourceVersion = fromVersion ?? Math.max(1, (targetVersion ?? 1) - 1);
      if (!targetVersion) throw new ValidationError('No report version is available.');
      return compareReportVersions({
        researchId,
        reports: detail.reports,
        sources: detail.sources,
        fromVersion: sourceVersion,
        toVersion: targetVersion,
      });
    },

    providerStatus: searchStatusDetail,

    async verifySearchProvider(ownerId) {
      assertResearchRateLimit(ownerId);
      const current = await searchStatusDetail();
      if (!current.configured) return current;
      try {
        return await searchProvider.verify();
      } catch (error) {
        logger.warn('research.search_verification_failed', {
          provider: current.id,
          code: searchErrorCode(error),
        });
        return searchStatusDetail();
      }
    },

    async exportMarkdown(ownerId, researchId) {
      const detail = await detailOrThrow(ownerId, researchId);
      if (!detail.latestReport)
        throw new NotFoundError('No research report has been generated yet.');
      return {
        filename: `${slug(detail.title)}-v${detail.latestReport.version}.md`,
        markdown: detail.latestReport.markdown,
        format: 'markdown',
      };
    },

    async exportText(ownerId, researchId) {
      const detail = await detailOrThrow(ownerId, researchId);
      if (!detail.latestReport)
        throw new NotFoundError('No research report has been generated yet.');
      return {
        filename: `${slug(detail.title)}-v${detail.latestReport.version}.txt`,
        markdown: detail.latestReport.markdown,
        format: 'txt',
        text: markdownToText(detail.latestReport.markdown),
      };
    },

    async createTasks(ownerId, researchId, bridgeOptions) {
      assertResearchRateLimit(ownerId);
      const detail = await detailOrThrow(ownerId, researchId);
      return createTasksFromResearch(ownerId, detail, bridgeOptions);
    },

    async status(ownerId) {
      const [storage, provider] = await Promise.all([
        repository.describe(ownerId),
        searchStatusDetail(),
      ]);
      const projects = await repository.listProjects(ownerId, {
        limit: 100,
        includeArchived: true,
      });
      return {
        storage,
        searchProvider: provider,
        active: projects.items.filter((project) => project.status === 'running').length,
        completed: projects.items.filter((project) => project.status === 'completed').length,
        needsReview: projects.items.filter((project) => project.status === 'needs_review').length,
        blocked: projects.items.filter((project) => project.status === 'blocked').length,
        total: projects.items.length,
      };
    },
  };
}

let service: ResearchService | null = null;

export function getResearchService(): ResearchService {
  service ??= createResearchService();
  return service;
}

export function resetResearchServiceForTests(): void {
  service = null;
}
