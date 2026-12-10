import { RateLimitError } from '@/lib/platform/errors';
import { createRateLimiter, type RateLimiter } from '@/lib/platform/rate-limit';

let limiter: RateLimiter | null = null;

function emailLimiter(): RateLimiter {
  if (!limiter) {
    const configured = Number(process.env.A_E_EMAIL_RATE_LIMIT ?? 12);
    const limit = Number.isFinite(configured) && configured > 0 ? Math.trunc(configured) : 12;
    limiter = createRateLimiter({ limit, windowMs: 60_000 });
  }
  return limiter;
}

export function assertEmailRateLimit(subject: string): void {
  const decision = emailLimiter().check(`email:${subject}`);
  if (!decision.allowed) throw new RateLimitError(Math.ceil(decision.retryAfterMs / 1000));
}

export function resetEmailLimitsForTests(): void {
  limiter = null;
}
