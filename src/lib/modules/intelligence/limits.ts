import { getServerEnv } from '@/lib/platform/env';
import { ConflictError, RateLimitError } from '@/lib/platform/errors';
import { createRateLimiter, type RateLimiter } from '@/lib/platform/rate-limit';

let limiter: RateLimiter | null = null;
let limiterLimit = -1;
let activeGlobal = 0;
const activeBySubject = new Map<string, number>();

function chatLimiter(): RateLimiter {
  const env = getServerEnv();
  const limit = env.A_E_CHAT_RATE_LIMIT ?? env.GEMINI_REQUESTS_PER_MINUTE;
  if (!limiter || limiterLimit !== limit) {
    limiter = createRateLimiter({ limit, windowMs: 60_000 });
    limiterLimit = limit;
  }
  return limiter;
}

export function assertChatRateLimit(subject: string): void {
  const decision = chatLimiter().check(subject);
  if (!decision.allowed) throw new RateLimitError(Math.ceil(decision.retryAfterMs / 1000));
}

/**
 * Bounds concurrent provider work. One active generation per owner keeps
 * accidental double submissions from spending quota twice.
 */
export function acquireGenerationSlot(subject: string): () => void {
  const env = getServerEnv();
  const subjectActive = activeBySubject.get(subject) ?? 0;
  if (subjectActive >= 1) {
    throw new ConflictError('A reply is already being generated for this account.');
  }
  if (activeGlobal >= env.GEMINI_MAX_CONCURRENCY) {
    throw new ConflictError('A E is at its generation concurrency limit. Try again shortly.');
  }

  activeBySubject.set(subject, subjectActive + 1);
  activeGlobal += 1;
  let released = false;

  return () => {
    if (released) return;
    released = true;
    activeGlobal = Math.max(0, activeGlobal - 1);
    const remaining = (activeBySubject.get(subject) ?? 1) - 1;
    if (remaining <= 0) activeBySubject.delete(subject);
    else activeBySubject.set(subject, remaining);
  };
}

export function resetIntelligenceLimitsForTests(): void {
  limiter = null;
  limiterLimit = -1;
  activeGlobal = 0;
  activeBySubject.clear();
}
