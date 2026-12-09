import { getServerEnv } from '@/lib/platform/env';

import type {
  ResearchBudgetLimits,
  ResearchBudgetRecord,
  ResearchBudgetUsage,
} from '@/lib/modules/research/types';

export function budgetLimitsFromEnv(): ResearchBudgetLimits {
  const env = getServerEnv();
  return {
    maxQueries: env.A_E_INVESTIGATION_MAX_QUERIES,
    maxSources: env.A_E_INVESTIGATION_MAX_SOURCES,
    maxRetrievals: env.A_E_INVESTIGATION_MAX_RETRIEVALS,
    maxStages: env.A_E_INVESTIGATION_MAX_STAGES,
    maxExecutionMs: env.A_E_INVESTIGATION_MAX_EXECUTION_MS,
    maxConcurrent: env.A_E_INVESTIGATION_MAX_CONCURRENCY,
    maxFollowupRounds: env.A_E_INVESTIGATION_MAX_FOLLOWUP_ROUNDS,
    maxContentChars: env.A_E_INVESTIGATION_MAX_CONTENT_CHARS,
    maxRetries: env.A_E_INVESTIGATION_MAX_RETRIES,
  };
}

export function emptyBudgetUsage(): ResearchBudgetUsage {
  return {
    queries: 0,
    sources: 0,
    retrievals: 0,
    stagesStarted: 0,
    contentChars: 0,
    followupRounds: 0,
    retries: 0,
    elapsedMs: 0,
  };
}

type UsageKey =
  | 'queries'
  | 'sources'
  | 'retrievals'
  | 'stagesStarted'
  | 'contentChars'
  | 'followupRounds'
  | 'retries';

const LIMIT_KEY: Record<UsageKey, keyof ResearchBudgetLimits> = {
  queries: 'maxQueries',
  sources: 'maxSources',
  retrievals: 'maxRetrievals',
  stagesStarted: 'maxStages',
  contentChars: 'maxContentChars',
  followupRounds: 'maxFollowupRounds',
  retries: 'maxRetries',
};

export class InvestigationBudget {
  readonly limits: ResearchBudgetLimits;
  readonly used: ResearchBudgetUsage;
  exhaustedReason: string | null;
  readonly startedAt: number;

  constructor(record: ResearchBudgetRecord | null, now = Date.now()) {
    this.limits = record?.limits ?? budgetLimitsFromEnv();
    this.used = record?.used ?? emptyBudgetUsage();
    this.exhaustedReason = record?.exhaustedReason ?? null;
    this.startedAt = now;
  }

  private exhaust(reason: string): false {
    this.exhaustedReason ??= reason;
    return false;
  }

  checkTime(now = Date.now()): boolean {
    this.used.elapsedMs = Math.max(0, now - this.startedAt);
    if (this.used.elapsedMs > this.limits.maxExecutionMs) {
      return this.exhaust(
        `The investigation exceeded its ${this.limits.maxExecutionMs} ms execution budget.`,
      );
    }
    return true;
  }

  spend(key: UsageKey, amount = 1, now = Date.now()): boolean {
    if (!this.checkTime(now)) return false;
    const limit = this.limits[LIMIT_KEY[key]];
    if (this.used[key] + amount > limit) {
      return this.exhaust(
        `The investigation reached its ${LIMIT_KEY[key]} budget (${limit}). Completed work is preserved.`,
      );
    }
    this.used[key] += amount;
    return true;
  }

  canSpend(key: UsageKey, amount = 1, now = Date.now()): boolean {
    if (!this.checkTime(now)) return false;
    return this.used[key] + amount <= this.limits[LIMIT_KEY[key]];
  }

  remaining(key: UsageKey): number {
    return Math.max(0, this.limits[LIMIT_KEY[key]] - this.used[key]);
  }

  snapshot(now = Date.now()): ResearchBudgetUsage {
    this.checkTime(now);
    return { ...this.used };
  }
}
