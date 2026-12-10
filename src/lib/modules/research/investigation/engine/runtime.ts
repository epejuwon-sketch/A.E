import type { KnowledgeService } from '@/lib/modules/knowledge';
import type { getServerEnv } from '@/lib/platform/env';
import type { WaterflowTopic } from '@/lib/modules/waterflow/events';

import type { FetchedPage } from '../../fetch';
import type { SearchProvider } from '../../providers';
import type { ResearchSynthesizer } from '../../synthesis';
import type {
  ResearchBudgetRecord,
  ResearchProjectRecord,
  ResearchQuestion,
  ResearchRepository,
  ResearchStageRecord,
} from '../../types';
import type { InvestigationBudget } from '../budget';
import { planInvestigationStages } from '../planner';

export type Env = ReturnType<typeof getServerEnv>;
export type SearchStatus = Awaited<ReturnType<SearchProvider['status']>>;
export type PageFetcher = (url: string, options?: { signal?: AbortSignal }) => Promise<FetchedPage>;

export interface InvestigationEngineInput {
  ownerId: string;
  researchId: string;
  project: ResearchProjectRecord;
  runStartedAt: string;
  controller: AbortController;
  repository: ResearchRepository;
  knowledge: Pick<KnowledgeService, 'search'>;
  searchProvider: SearchProvider;
  pageFetcher: PageFetcher;
  synthesizer?: ResearchSynthesizer;
  env: Env;
  searchStatus: SearchStatus;
  budget: InvestigationBudget;
  budgetCreatedAt: string;
  now: () => Date;
  getProject: () => Promise<ResearchProjectRecord>;
  record: (
    project: ResearchProjectRecord,
    topic: WaterflowTopic,
    stage: ResearchProjectRecord['stage'],
    payload: Record<string, unknown>,
  ) => Promise<void>;
  updateProgress: (
    stage: ResearchProjectRecord['stage'],
    message: string,
  ) => Promise<ResearchProjectRecord>;
  saveBudget: (budget: InvestigationBudget, createdAt: string) => Promise<ResearchBudgetRecord>;
}

export type InvestigationOutcome = 'completed' | 'paused' | 'cancelled' | 'failed';

export function iso(value: Date): string {
  return value.toISOString();
}

export function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.trim().length > 0))];
}

function sequenceFor(key: string): number {
  if (key === 'comparison') return 900;
  if (key === 'synthesis') return 1_000;
  if (key.startsWith('follow_up_')) return 100 + Number(key.split('_').pop() ?? 0) * 10;
  return (
    ({ landscape: 10, investigation: 20, verification: 30 } as Record<string, number>)[key] ?? 40
  );
}

export async function ensureStages(
  repository: ResearchRepository,
  ownerId: string,
  project: ResearchProjectRecord,
  questions: readonly ResearchQuestion[],
  now: () => Date,
): Promise<ResearchStageRecord[]> {
  const existing = await repository.listStages(ownerId, project.id);
  if (existing.length > 0) return existing;
  const at = iso(now());
  return repository.createStages(
    ownerId,
    project.id,
    planInvestigationStages(project.plan, questions).map((entry) => ({
      id: crypto.randomUUID(),
      researchId: project.id,
      ownerId,
      sequence: sequenceFor(entry.key),
      key: entry.key,
      kind: entry.kind,
      title: entry.title,
      objective: entry.objective,
      status: 'pending' as const,
      dependencies: entry.dependencies,
      questionIds: entry.questionIds,
      createdAt: at,
      updatedAt: at,
    })),
  );
}

export async function resetStagesForRun(
  repository: ResearchRepository,
  ownerId: string,
  researchId: string,
  now: () => Date,
): Promise<void> {
  for (const stage of await repository.listStages(ownerId, researchId)) {
    await repository.updateStage(ownerId, stage.id, {
      status: 'pending',
      startedAt: null,
      completedAt: null,
      errorCode: null,
      errorDetail: null,
      attempt: 0,
      updatedAt: iso(now()),
    });
  }
}

export async function markRemainingSkipped(
  repository: ResearchRepository,
  ownerId: string,
  researchId: string,
  reason: string,
  now: () => Date,
): Promise<void> {
  for (const stage of await repository.listStages(ownerId, researchId)) {
    if (['pending', 'running', 'paused'].includes(stage.status)) {
      await repository.updateStage(ownerId, stage.id, {
        status: 'skipped',
        errorCode: 'budget_exhausted',
        errorDetail: reason,
        completedAt: iso(now()),
        updatedAt: iso(now()),
      });
    }
  }
}
