import type { KnowledgeHit } from '@/lib/modules/knowledge';
import type { WaterflowTopic } from '@/lib/modules/waterflow/events';

import { assessSource, extractEvidence, sourceConfidence } from '../../extract';
import { validateHttpUrl } from '../../fetch';
import { discoverySearchOptions } from '../../discovery';
import type { SearchProvider } from '../../providers';
import type {
  ResearchProjectRecord,
  ResearchQuestion,
  ResearchRepository,
  ResearchSourceAssessment,
  ResearchSourceRecord,
} from '../../types';
import type { InvestigationBudget } from '../budget';
import { iso, type Env, type PageFetcher, type SearchStatus } from './runtime';

type RecordFn = (
  project: ResearchProjectRecord,
  topic: WaterflowTopic,
  stage: ResearchProjectRecord['stage'],
  payload: Record<string, unknown>,
) => Promise<void>;

export async function createInternalSource(input: {
  repository: ResearchRepository;
  project: ResearchProjectRecord;
  questionId: string | null;
  hit: KnowledgeHit;
  at: string;
  env: Env;
}): Promise<ResearchSourceRecord> {
  const { repository, project, questionId, hit, at, env } = input;
  const researchKind =
    hit.source === 'research' || hit.source === 'research_evidence'
      ? 'research_report'
      : hit.source;
  const assessment = assessSource({
    id: hit.id,
    kind: researchKind,
    url: hit.sourceRef.url ?? null,
    publisher: hit.provenance,
    publishedAt: hit.updatedAt,
    updatedAt: hit.updatedAt,
    text: hit.excerpt,
    freshness: project.plan.scope.freshness,
    now: new Date(at),
    staleDays: env.A_E_RESEARCH_STALE_DAYS,
  });
  const source = await repository.createSource({
    id: crypto.randomUUID(),
    researchId: project.id,
    ownerId: project.ownerId,
    questionId,
    kind: researchKind,
    url: hit.sourceRef.url ?? null,
    canonicalUrl: hit.sourceRef.url ?? null,
    title: hit.title,
    publisher: hit.provenance,
    publishedAt: hit.updatedAt,
    sourceUpdatedAt: hit.updatedAt,
    retrievedAt: at,
    verification: 'internal',
    assessment,
    excerpt: hit.excerpt,
    contentHash: null,
    contentChars: hit.excerpt.length,
    state: 'internal',
    errorCode: null,
    createdAt: at,
  });
  await repository.createEvidence({
    id: crypto.randomUUID(),
    researchId: project.id,
    ownerId: project.ownerId,
    sourceId: source.id,
    questionId,
    claim: hit.excerpt.slice(0, 400),
    excerpt: hit.excerpt.slice(0, 400),
    location: 'internal knowledge excerpt',
    extractionMethod: 'knowledge_excerpt_v1',
    verificationState: 'internal',
    confidence: sourceConfidence(assessment.reliability),
    createdAt: at,
  });
  return source;
}

export async function runExternalSearch(input: {
  repository: ResearchRepository;
  project: ResearchProjectRecord;
  question: ResearchQuestion;
  controller: AbortController;
  budget: InvestigationBudget;
  seen: Set<string>;
  searchProvider: SearchProvider;
  pageFetcher: PageFetcher;
  env: Env;
  searchStatus: SearchStatus;
  now: () => Date;
  record: RecordFn;
}): Promise<string | null> {
  const {
    repository,
    project,
    question,
    controller,
    budget,
    seen,
    searchProvider,
    pageFetcher,
    env,
    now,
    record,
  } = input;
  if (!budget.spend('queries')) return budget.exhaustedReason ?? 'Query budget exhausted.';
  const at = iso(now());
  const search = await repository.createSearch({
    id: crypto.randomUUID(),
    researchId: project.id,
    ownerId: project.ownerId,
    questionId: question.id,
    query: question.question,
    provider: searchProvider.id,
    status: 'running',
    resultCount: 0,
    errorCode: null,
    startedAt: at,
    completedAt: null,
    createdAt: at,
  });
  await record(project, 'research.search.started', 'searching', {
    questionId: question.id,
  });
  let results: Awaited<ReturnType<SearchProvider['search']>> = [];
  let attempts = 0;
  for (;;) {
    try {
      results = await searchProvider.search(
        question.question,
        discoverySearchOptions({
          project,
          maxResults: env.A_E_RESEARCH_MAX_RESULTS_PER_QUERY,
          signal: controller.signal,
          now: now(),
        }),
      );
      await repository.updateSearch(project.ownerId, search.id, {
        status: 'completed',
        resultCount: results.length,
        completedAt: iso(now()),
      });
      await record(project, 'research.search.completed', 'searching', {
        questionId: question.id,
        resultCount: results.length,
      });
      break;
    } catch (error) {
      attempts += 1;
      const code = error instanceof Error && 'code' in error ? String(error.code) : 'search_failed';
      if (
        (code === 'search_failed' || code === 'search_rate_limited') &&
        attempts <= budget.limits.maxRetries &&
        budget.spend('retries') &&
        !controller.signal.aborted
      ) {
        continue;
      }
      await repository.updateSearch(project.ownerId, search.id, {
        status: controller.signal.aborted ? 'cancelled' : 'failed',
        errorCode: code,
        completedAt: iso(now()),
      });
      await record(project, 'research.search.failed', 'searching', {
        questionId: question.id,
        code,
      });
      return code === 'search_rate_limited' || code === 'search_authentication_failed'
        ? `External search stopped: ${code.replaceAll('_', ' ')}.`
        : null;
    }
  }
  for (const result of results) {
    if (controller.signal.aborted) break;
    let canonical: string;
    try {
      canonical = validateHttpUrl(result.url).toString();
    } catch {
      await record(project, 'research.source.rejected', 'retrieving', {
        reason: 'unsafe_url',
      });
      continue;
    }
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    if (!budget.spend('sources') || !budget.spend('retrievals')) return budget.exhaustedReason;
    await record(project, 'research.source.discovered', 'retrieving', {
      questionId: question.id,
      url: canonical,
    });
    try {
      const page = await pageFetcher(canonical, { signal: controller.signal });
      if (!budget.spend('contentChars', page.contentChars)) return budget.exhaustedReason;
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
        researchId: project.id,
        ownerId: project.ownerId,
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
        await record(project, 'research.source.rejected', 'extracting', {
          questionId: question.id,
          sourceId: source.id,
          reason: 'prompt_injection_suspected',
        });
        continue;
      }
      await record(project, 'research.source.retrieved', 'retrieving', {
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
          researchId: project.id,
          ownerId: project.ownerId,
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
        await record(project, 'research.evidence.extracted', 'extracting', {
          questionId: question.id,
          sourceId: source.id,
        });
      }
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? String(error.code) : 'fetch_failed';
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
        researchId: project.id,
        ownerId: project.ownerId,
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
      await record(project, 'research.source.rejected', 'retrieving', {
        questionId: question.id,
        reason: code,
      });
    }
  }
  return null;
}

export async function createPreviousReportSources(input: {
  repository: ResearchRepository;
  project: ResearchProjectRecord;
  questionId: string | null;
  at: string;
  env: Env;
}): Promise<void> {
  const { repository, project, questionId, at, env } = input;
  if (!project.parentResearchId) return;
  const reports = await repository.searchReports(project.ownerId, project.objective, 5);
  const report = reports.find((entry) => entry.researchId === project.parentResearchId);
  if (!report) return;
  const reportText = report.markdown
    .replace(/\[S\d+\]/g, '')
    .slice(0, env.A_E_RESEARCH_MAX_CONTENT_CHARS);
  const excerpt = reportText.replace(/\s+/g, ' ').slice(0, 800);
  const assessment: ResearchSourceAssessment = {
    category: 'internal',
    primarySource: false,
    reliability: 'owner_verified',
    independenceKey: `internal:research_report:${report.researchId}`,
    staleness:
      project.plan.scope.freshness === 'current' &&
      Date.now() - new Date(report.generatedAt).getTime() > env.A_E_RESEARCH_STALE_DAYS * 86_400_000
        ? 'stale'
        : 'not_applicable',
    suspiciousContent: false,
    rationale: [
      'A previous A E research report. It is owner-scoped internal knowledge, not independent external evidence.',
      'Check its retrieval and publication dates before treating it as current.',
    ],
  };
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
  await repository.createEvidence({
    id: crypto.randomUUID(),
    researchId: project.id,
    ownerId: project.ownerId,
    sourceId: source.id,
    questionId,
    claim: excerpt.slice(0, 400),
    excerpt: excerpt.slice(0, 400),
    location: 'previous research report',
    extractionMethod: 'research_report_excerpt_v1',
    verificationState: 'internal',
    confidence: sourceConfidence(assessment.reliability),
    createdAt: at,
  });
}
