import { getServerEnv } from '@/lib/platform/env';
import { RateLimitError } from '@/lib/platform/errors';
import { createRateLimiter, type RateLimiter } from '@/lib/platform/rate-limit';

let limiter: RateLimiter | null = null;
let limiterLimit = -1;

function researchLimiter(): RateLimiter {
  const limit = getServerEnv().A_E_RESEARCH_RATE_LIMIT;
  if (!limiter || limiterLimit !== limit) {
    limiter = createRateLimiter({ limit, windowMs: 60_000 });
    limiterLimit = limit;
  }
  return limiter;
}

export function assertResearchRateLimit(subject: string): void {
  const decision = researchLimiter().check(subject);
  if (!decision.allowed) throw new RateLimitError(Math.ceil(decision.retryAfterMs / 1000));
}

export function resetResearchLimitsForTests(): void {
  limiter = null;
  limiterLimit = -1;
}
