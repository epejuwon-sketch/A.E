import { getServerEnv } from '@/lib/platform/env';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';
import {
  getKnowledgeService,
  type KnowledgeHit,
  type KnowledgeService,
} from '@/lib/modules/knowledge';
import {
  createEnvelope,
  WATERFLOW_TOPICS,
  type WaterflowTopic,
} from '@/lib/modules/waterflow/events';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';

import { buildResearchPlan } from './classification';
import {
  assessSource,
  compareEvidence,
  extractEvidence,
  findingConfidence,
  findingStatus,
  sourceConfidence,
  type ComparedEvidence,
} from './extract';
import { fetchReadablePage, validateHttpUrl, type FetchedPage } from './fetch';
import { assertResearchRateLimit } from './limits';
import { getSearchProvider, type SearchProvider } from './providers';
import { generateResearchReport, validateReportCitations } from './report';
import { detailFor, getResearchRepository } from './sqlite-repository';
import type {
  CreateResearchInput,
  ResearchDetail,
  ResearchExport,
  ResearchFindingRecord,
  ResearchPlan,
  ResearchProjectRecord,
  ResearchQuestion,
  ResearchRepository,
  ResearchScope,
  ResearchSourceAssessment,
  ResearchSourceKind,
  ResearchSourceRecord,
  ResearchSourceVerification,
  ResearchStatusSummary,
  ResearchStatus,
  ResearchType,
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
  providerStatus(): Promise<Awaited<ReturnType<SearchProvider['status']>>>;
  verifySearchProvider(ownerId: string): Promise<Awaited<ReturnType<SearchProvider['status']>>>;
  exportMarkdown(ownerId: string, researchId: string): Promise<ResearchExport>;
  status(ownerId: string): Promise<ResearchStatusSummary>;
}

export interface ResearchServiceOptions {
  repository?: ResearchRepository;
  knowledge?: Pick<KnowledgeService, 'search'>;
  searchProvider?: SearchProvider;
  pageFetcher?: ResearchPageFetcher;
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

function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'research-report'
  );
}

function internalAssessment(
  hit: KnowledgeHit,
  researchType: ResearchType,
): ResearchSourceAssessment {
  const reliability =
    hit.verification === 'assistant_unverified'
      ? 'limited'
      : hit.verification === 'document'
        ? 'moderate'
        : 'owner_verified';
  return {
    category: 'internal',
    primarySource: false,
    reliability,
    independenceKey: `internal:${hit.source}:${hit.sourceRef.id}`,
    staleness: researchType === 'internal_project' ? 'not_applicable' : 'unknown',
    suspiciousContent: false,
    rationale: [
      hit.verification === 'assistant_unverified'
        ? 'Unverified conversation content. It is a lead, not a verified research finding.'
        : 'Owner-scoped internal knowledge. It is not independent external evidence.',
      'Internal information may be historical. Check freshness before presenting it as current.',
    ],
  };
}

function verificationFor(hit: KnowledgeHit): ResearchSourceVerification {
  switch (hit.verification) {
    case 'owner_approved':
      return 'owner_approved';
    case 'owner_stated':
      return 'owner_stated';
    case 'document':
      return 'document';
    case 'assistant_unverified':
      return 'assistant_unverified';
    default:
      return 'internal';
  }
}

function mapInternalKind(hit: KnowledgeHit): ResearchSourceKind {
  return hit.source;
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

  async function createInternalSource(input: {
    project: ResearchProjectRecord;
    questionId: string | null;
    hit: KnowledgeHit;
    at: string;
  }): Promise<ResearchSourceRecord> {
    const assessment = internalAssessment(input.hit, input.project.researchType);
    const source = await repository.createSource({
      id: crypto.randomUUID(),
      researchId: input.project.id,
      ownerId: input.project.ownerId,
      questionId: input.questionId,
      kind: mapInternalKind(input.hit),
      url: input.hit.sourceRef.url ?? null,
      canonicalUrl: null,
      title: input.hit.title,
      publisher: 'A E internal knowledge',
      publishedAt: null,
      sourceUpdatedAt: input.hit.updatedAt,
      retrievedAt: input.at,
      verification: verificationFor(input.hit),
      assessment,
      excerpt: input.hit.excerpt,
      contentHash: null,
      contentChars: input.hit.excerpt.length,
      state: 'internal',
      errorCode: null,
      createdAt: input.at,
    });
    await repository.createEvidence({
      id: crypto.randomUUID(),
      researchId: input.project.id,
      ownerId: input.project.ownerId,
      sourceId: source.id,
      questionId: input.questionId,
      claim: input.hit.excerpt.slice(0, 400),
      excerpt: input.hit.excerpt.slice(0, 400),
      location: 'internal knowledge excerpt',
      extractionMethod: 'knowledge_excerpt_v1',
      verificationState: 'internal',
      confidence: sourceConfidence(assessment.reliability),
      createdAt: input.at,
    });
    await record(input.project, WATERFLOW_TOPICS.researchEvidenceExtracted, 'internal_knowledge', {
      questionId: input.questionId,
      sourceId: source.id,
      kind: source.kind,
    });
    return source;
  }

  async function createPreviousReportSources(
    project: ResearchProjectRecord,
    questionId: string | null,
    at: string,
  ): Promise<void> {
    const reports = await repository.searchReports(project.ownerId, project.objective, 5);
    const report = reports.find((entry) => entry.researchId === project.parentResearchId);
    if (!report) return;
    {
      const assessment: ResearchSourceAssessment = {
        category: 'internal',
        primarySource: false,
        reliability: 'owner_verified',
        independenceKey: `internal:research_report:${report.researchId}`,
        staleness:
          project.plan.scope.freshness === 'current'
            ? now().getTime() - new Date(report.generatedAt).getTime() >
              env.A_E_RESEARCH_STALE_DAYS * 86_400_000
              ? 'stale'
              : 'fresh'
            : 'not_applicable',
        suspiciousContent: false,
        rationale: [
          'A previous A E research report. It is owner-scoped internal knowledge, not independent external evidence.',
          'Check its retrieval and publication dates before treating it as current.',
        ],
      };
      const reportText = report.markdown.replace(/\[S\d+\]/g, '').slice(0, 12_000);
      const excerpt = reportText.replace(/\s+/g, ' ').slice(0, 800);
      const source = await repository.createSource({
        id: crypto.randomUUID(),
        researchId: project.id,
        ownerId: project.ownerId,
        questionId,
        kind: 'research_report',
        url: `/research/${report.researchId}`,
        canonicalUrl: null,
        title: `Previous research report ${report.researchId}`,
        publisher: 'A E previous research',
        publishedAt: report.generatedAt,
        sourceUpdatedAt: report.generatedAt,
        retrievedAt: at,
        verification: 'internal',
        assessment,
        excerpt,
        contentHash: null,
        contentChars: excerpt.length,
        state: 'internal',
        errorCode: null,
        createdAt: at,
      });
      const extracted = extractEvidence({
        text: reportText,
        query: project.objective,
        max: env.A_E_RESEARCH_MAX_EVIDENCE_PER_SOURCE,
      });
      for (const evidence of extracted) {
        await repository.createEvidence({
          id: crypto.randomUUID(),
          researchId: project.id,
          ownerId: project.ownerId,
          sourceId: source.id,
          questionId,
          claim: evidence.claim,
          excerpt: evidence.excerpt,
          location: 'previous research report',
          extractionMethod: evidence.extractionMethod,
          verificationState: 'internal',
          confidence: sourceConfidence(assessment.reliability),
          createdAt: at,
        });
      }
      await record(project, WATERFLOW_TOPICS.researchSourceRetrieved, 'internal_knowledge', {
        sourceId: source.id,
        kind: 'research_report',
        stale: assessment.staleness === 'stale',
      });
    }
  }

  async function execute(
    ownerId: string,
    researchId: string,
    controller: AbortController,
  ): Promise<void> {
    let project = await getOrThrow(ownerId, researchId);
    const startedAt = project.startedAt ?? iso(now());
    let blocker: string | null = null;
    try {
      project = await updateProgress(
        ownerId,
        researchId,
        'internal_knowledge',
        'Searching approved internal knowledge.',
      );
      const questions = await repository.listQuestions(ownerId, researchId);
      const seenInternal = new Set<string>();
      const internalQuestionId = questions[0]?.id ?? null;

      if (project.parentResearchId) {
        await createPreviousReportSources(project, internalQuestionId, iso(now()));
      }

      for (const question of questions) {
        if (
          controller.signal.aborted ||
          (await repository.getProject(ownerId, researchId))?.cancelRequested
        ) {
          await finishCancelled(ownerId, researchId);
          return;
        }
        await repository.updateQuestion(ownerId, question.id, { status: 'searching' });
        const result = await knowledge.search(ownerId, question.question, {
          sources: ['memory', 'project', 'document', 'drive', 'conversation'],
          limit: 3,
        });
        for (const hit of result.hits) {
          const key = `${hit.source}:${hit.sourceRef.id}`;
          if (seenInternal.has(key)) continue;
          seenInternal.add(key);
          await createInternalSource({
            project,
            questionId: question.id,
            hit,
            at: iso(now()),
          });
        }
        if (result.hits.length === 0) {
          await repository.updateQuestion(ownerId, question.id, { status: 'pending' });
        }
      }

      const searchStatus = await searchStatusDetail();
      project = await repository.updateProject(ownerId, researchId, {
        searchProvider: searchStatus.id,
      });
      if (project.plan.mode === 'hybrid') {
        if (!searchStatus.available) {
          blocker = `External search is ${searchStatus.state.replaceAll('_', ' ')}. ${searchStatus.detail}`;
          await record(project, WATERFLOW_TOPICS.researchSearchFailed, 'searching', {
            provider: searchStatus.id,
            state: searchStatus.state,
            reason: 'provider_unavailable',
          });
        } else {
          blocker = await runExternalSearches(ownerId, researchId, project, questions, controller);
        }
      }

      if (controller.signal.aborted) {
        await finishCancelled(ownerId, researchId);
        return;
      }

      project = await updateProgress(
        ownerId,
        researchId,
        'comparing',
        'Comparing evidence and checking for conflicts.',
      );
      const runEvidence = (await repository.listEvidence(ownerId, researchId)).filter(
        (evidence) => evidence.createdAt >= startedAt,
      );
      const runSources = await repository.listSources(ownerId, researchId);
      const sourceById = new Map(runSources.map((source) => [source.id, source]));
      const findings: ResearchFindingRecord[] = [];
      for (const question of questions) {
        const questionEvidence = runEvidence.filter(
          (evidence) => evidence.questionId === question.id,
        );
        const compared: ComparedEvidence[] = questionEvidence
          .map((evidence) => {
            const source = sourceById.get(evidence.sourceId);
            return source ? { evidence, source } : null;
          })
          .filter((entry): entry is ComparedEvidence => entry !== null);
        const comparison = compareEvidence(compared);
        const independentSources = new Set(
          compared.map((entry) => entry.source.assessment.independenceKey),
        ).size;
        const status = findingStatus({
          evidenceCount: questionEvidence.length,
          independentSources,
          conflictCount: comparison.conflicts.length,
        });
        const firstConflict = comparison.conflicts[0] ?? null;
        const statement =
          status === 'conflicting'
            ? `Sources disagree about: ${question.question}`
            : (questionEvidence[0]?.claim ?? 'No evidence was retrieved for this question.');
        const confidence = findingConfidence({
          status,
          reliabilities: compared.map((entry) => entry.source.reliability),
        });
        const finding = await repository.createFinding({
          id: crypto.randomUUID(),
          researchId,
          ownerId,
          questionId: question.id,
          statement,
          status,
          confidence,
          evidenceIds: questionEvidence.map((evidence) => evidence.id),
          conflict: firstConflict
            ? {
                reason: firstConflict.reason,
                leftEvidenceId: firstConflict.left.id,
                rightEvidenceId: firstConflict.right.id,
                leftSourceId: firstConflict.left.sourceId,
                rightSourceId: firstConflict.right.sourceId,
              }
            : null,
          createdAt: iso(now()),
          updatedAt: iso(now()),
        });
        findings.push(finding);
        await repository.updateQuestion(ownerId, question.id, {
          status:
            status === 'conflicting'
              ? 'conflicting'
              : status === 'insufficient'
                ? 'insufficient'
                : 'answered',
          answer: statement,
        });
        if (firstConflict) {
          await record(project, WATERFLOW_TOPICS.researchConflictDetected, 'comparing', {
            questionId: question.id,
            leftSourceId: firstConflict.left.sourceId,
            rightSourceId: firstConflict.right.sourceId,
          });
        }
        await record(project, WATERFLOW_TOPICS.researchEvidenceVerified, 'comparing', {
          questionId: question.id,
          findingId: finding.id,
          status,
        });
      }

      if (controller.signal.aborted) {
        await finishCancelled(ownerId, researchId);
        return;
      }

      project = await updateProgress(
        ownerId,
        researchId,
        'synthesizing',
        'Generating a cited research report.',
      );
      await record(project, WATERFLOW_TOPICS.researchSynthesisStarted, 'synthesizing', {
        findingCount: findings.length,
      });
      const limitations = unique([
        ...project.limitations,
        ...project.plan.limitations,
        ...(blocker ? [blocker] : []),
      ]);
      const allInsufficient =
        findings.length === 0 || findings.every((finding) => finding.status === 'insufficient');
      const finalStatus: ResearchStatus = blocker
        ? runEvidence.length > 0
          ? 'needs_review'
          : 'blocked'
        : allInsufficient
          ? 'needs_review'
          : 'completed';
      const generated = generateResearchReport({
        project: { ...project, status: finalStatus },
        plan: project.plan,
        questions,
        findings,
        sources: runSources,
        evidence: runEvidence,
        generatedAt: iso(now()),
        searchProviderDetail: `${searchStatus.displayName} (${searchStatus.state})`,
        blocker,
        limitations,
      });
      const validation = validateReportCitations(generated.markdown, generated.sourceOrder);
      if (!validation.ok) {
        throw new Error(`Report contains invalid citations: ${validation.invalid.join(', ')}`);
      }
      const citations = [];
      for (const spec of generated.citationSpecs) {
        citations.push(
          await repository.createCitation({
            id: crypto.randomUUID(),
            researchId,
            ownerId,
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
        researchId,
        ownerId,
        version,
        markdown: generated.markdown,
        findings,
        limitations,
        citations,
        generatedAt: iso(now()),
        createdAt: iso(now()),
      });
      await repository.updateProject(ownerId, researchId, {
        status: finalStatus,
        stage: finalStatus === 'blocked' ? 'blocked' : 'completed',
        reportVersion: version,
        limitations,
        completedAt: iso(now()),
        errorCode: blocker ? 'search_unavailable' : null,
        errorDetail: blocker,
      });
      const finalProject = await getOrThrow(ownerId, researchId);
      await updateProgress(
        ownerId,
        researchId,
        finalStatus === 'blocked' ? 'blocked' : 'completed',
        finalStatus === 'blocked'
          ? 'Research is blocked because no external search provider is available and no internal evidence was found.'
          : 'Research report generated.',
      );
      await record(finalProject, WATERFLOW_TOPICS.researchReportCompleted, finalProject.stage, {
        reportVersion: version,
        status: finalStatus,
        sourceCount: generated.sourceOrder.length,
        findingCount: findings.length,
      });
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
      });
      await record(failed, WATERFLOW_TOPICS.researchFailed, 'failed', {
        reason: 'research_failed',
      });
      await updateProgress(ownerId, researchId, 'failed', 'Research failed.');
    } finally {
      active.delete(researchId);
    }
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

  async function runExternalSearches(
    ownerId: string,
    researchId: string,
    project: ResearchProjectRecord,
    questions: readonly ResearchQuestion[],
    controller: AbortController,
  ): Promise<string | null> {
    const seen = new Set<string>();
    let searches = 0;
    let sources = 0;
    let blocker: string | null = null;
    for (const question of questions) {
      if (searches >= env.A_E_RESEARCH_MAX_QUERIES) break;
      if (sources >= env.A_E_RESEARCH_MAX_SOURCES) break;
      if (controller.signal.aborted) break;
      searches += 1;
      const search = await repository.createSearch({
        id: crypto.randomUUID(),
        researchId,
        ownerId,
        questionId: question.id,
        query: question.question,
        provider: searchProvider.id,
        status: 'running',
        resultCount: 0,
        errorCode: null,
        startedAt: iso(now()),
        completedAt: null,
        createdAt: iso(now()),
      });
      await record(project, WATERFLOW_TOPICS.researchSearchStarted, 'searching', {
        questionId: question.id,
        queryIndex: searches,
      });
      let results;
      try {
        results = await searchProvider.search(question.question, {
          maxResults: env.A_E_RESEARCH_MAX_RESULTS_PER_QUERY,
          signal: controller.signal,
        });
        await repository.updateSearch(ownerId, search.id, {
          status: 'completed',
          resultCount: results.length,
          completedAt: iso(now()),
        });
        await record(project, WATERFLOW_TOPICS.researchSearchCompleted, 'searching', {
          questionId: question.id,
          resultCount: results.length,
        });
      } catch (error) {
        const code = searchErrorCode(error);
        await repository.updateSearch(ownerId, search.id, {
          status: controller.signal.aborted ? 'cancelled' : 'failed',
          errorCode: code,
          completedAt: iso(now()),
        });
        await record(project, WATERFLOW_TOPICS.researchSearchFailed, 'searching', {
          questionId: question.id,
          code,
        });
        if (code === 'search_rate_limited' || code === 'search_authentication_failed') {
          blocker = `External search stopped: ${code.replaceAll('_', ' ')}.`;
          break;
        }
        continue;
      }

      for (const result of results) {
        if (sources >= env.A_E_RESEARCH_MAX_SOURCES) break;
        if (controller.signal.aborted) break;
        let canonical: string;
        try {
          canonical = validateHttpUrl(result.url).toString();
        } catch {
          await record(project, WATERFLOW_TOPICS.researchSourceRejected, 'retrieving', {
            reason: 'unsafe_url',
          });
          continue;
        }
        if (seen.has(canonical)) continue;
        seen.add(canonical);
        sources += 1;
        await record(project, WATERFLOW_TOPICS.researchSourceDiscovered, 'retrieving', {
          questionId: question.id,
          url: canonical,
        });
        try {
          const page = await pageFetcher(canonical, { signal: controller.signal });
          const assessment = assessSource({
            id: crypto.randomUUID(),
            kind: 'web',
            url: page.finalUrl,
            publisher: page.publisher,
            publishedAt: page.publishedAt ?? result.publishedAt,
            updatedAt: page.updatedAt,
            text: page.text,
            freshness: project.plan.scope.freshness,
            now: now(),
            staleDays: env.A_E_RESEARCH_STALE_DAYS,
          });
          let safeCanonical: string | null = null;
          if (page.canonicalUrl) {
            try {
              safeCanonical = validateHttpUrl(page.canonicalUrl).toString();
            } catch {
              safeCanonical = null;
            }
          }
          const source = await repository.createSource({
            id: crypto.randomUUID(),
            researchId,
            ownerId,
            questionId: question.id,
            kind: 'web',
            url: page.finalUrl,
            canonicalUrl: safeCanonical ?? page.finalUrl,
            title: page.title,
            publisher: page.publisher,
            publishedAt: page.publishedAt ?? result.publishedAt,
            sourceUpdatedAt: page.updatedAt,
            retrievedAt: page.retrievedAt,
            verification: assessment.suspiciousContent ? 'unavailable' : 'retrieved',
            assessment,
            excerpt: page.excerpt,
            contentHash: page.contentHash,
            contentChars: page.contentChars,
            state: assessment.suspiciousContent ? 'rejected' : 'retrieved',
            errorCode: assessment.suspiciousContent ? 'prompt_injection_suspected' : null,
            createdAt: iso(now()),
          });
          if (assessment.suspiciousContent) {
            await record(project, WATERFLOW_TOPICS.researchSourceRejected, 'extracting', {
              questionId: question.id,
              sourceId: source.id,
              reason: 'prompt_injection_suspected',
            });
            continue;
          }
          await record(project, WATERFLOW_TOPICS.researchSourceRetrieved, 'retrieving', {
            questionId: question.id,
            sourceId: source.id,
            category: assessment.category,
            stale: assessment.staleness === 'stale',
          });
          const extracted = extractEvidence({
            text: page.text,
            query: question.question,
            max: env.A_E_RESEARCH_MAX_EVIDENCE_PER_SOURCE,
          });
          for (const evidence of extracted) {
            await repository.createEvidence({
              id: crypto.randomUUID(),
              researchId,
              ownerId,
              sourceId: source.id,
              questionId: question.id,
              claim: evidence.claim,
              excerpt: evidence.excerpt,
              location: evidence.location,
              extractionMethod: evidence.extractionMethod,
              verificationState: 'unverified',
              confidence: sourceConfidence(assessment.reliability),
              createdAt: iso(now()),
            });
            await record(project, WATERFLOW_TOPICS.researchEvidenceExtracted, 'extracting', {
              questionId: question.id,
              sourceId: source.id,
            });
          }
        } catch (error) {
          const code =
            error instanceof Error && 'code' in error ? String(error.code) : 'fetch_failed';
          const assessment: ResearchSourceAssessment = {
            category: 'unknown',
            primarySource: false,
            reliability: 'unknown',
            independenceKey: new URL(canonical).hostname.replace(/^www\./, ''),
            staleness: 'unknown',
            suspiciousContent: false,
            rationale: ['The source could not be retrieved; no claim was extracted from it.'],
          };
          await repository.createSource({
            id: crypto.randomUUID(),
            researchId,
            ownerId,
            questionId: question.id,
            kind: 'web',
            url: canonical,
            canonicalUrl: canonical,
            title: result.title || new URL(canonical).hostname,
            publisher: result.publisher,
            publishedAt: result.publishedAt,
            sourceUpdatedAt: null,
            retrievedAt: iso(now()),
            verification: 'unavailable',
            assessment,
            excerpt: '',
            contentHash: null,
            contentChars: 0,
            state: 'unavailable',
            errorCode: code,
            createdAt: iso(now()),
          });
          await record(project, WATERFLOW_TOPICS.researchSourceRejected, 'retrieving', {
            questionId: question.id,
            reason: code,
          });
        }
      }
    }
    return blocker;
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
      errorCode: null,
      errorDetail: null,
    });
    await record(running, WATERFLOW_TOPICS.researchStarted, 'planned', {
      questionCount: (await repository.listQuestions(ownerId, researchId)).length,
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
      };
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
