import { RateLimitError } from '@/lib/platform/errors';
import { createRateLimiter, type RateLimiter } from '@/lib/platform/rate-limit';
import { getServerEnv } from '@/lib/platform/env';

let limiter: RateLimiter | null = null;
let limiterLimit = -1;

function planningLimiter(): RateLimiter {
  const limit = getServerEnv().A_E_PLAN_RATE_LIMIT ?? 12;
  if (!limiter || limiterLimit !== limit) {
    limiter = createRateLimiter({ limit, windowMs: 60_000 });
    limiterLimit = limit;
  }
  return limiter;
}

export function assertPlanningRateLimit(subject: string): void {
  const decision = planningLimiter().check(subject);
  if (!decision.allowed) throw new RateLimitError(Math.ceil(decision.retryAfterMs / 1000));
}

export function resetPlanningLimitsForTests(): void {
  limiter = null;
  limiterLimit = -1;
}
