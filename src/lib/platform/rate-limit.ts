export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export interface RateLimiter {
  check(key: string): RateLimitDecision;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimiterOptions {
  limit: number;
  windowMs: number;
  now?: () => number;
}

/**
 * Fixed-window limiter held in process memory. Adequate for a single-instance
 * personal deployment; swap for a shared store before horizontal scaling.
 */
export function createRateLimiter({
  limit,
  windowMs,
  now = Date.now,
}: RateLimiterOptions): RateLimiter {
  const buckets = new Map<string, Bucket>();

  return {
    check(key: string): RateLimitDecision {
      const at = now();
      const bucket = buckets.get(key);

      if (!bucket || bucket.resetAt <= at) {
        buckets.set(key, { count: 1, resetAt: at + windowMs });
        if (buckets.size > 10_000) {
          for (const [staleKey, stale] of buckets) {
            if (stale.resetAt <= at) buckets.delete(staleKey);
          }
        }
        return { allowed: true, remaining: limit - 1, retryAfterMs: 0 };
      }

      bucket.count += 1;
      const allowed = bucket.count <= limit;
      return {
        allowed,
        remaining: Math.max(0, limit - bucket.count),
        retryAfterMs: allowed ? 0 : bucket.resetAt - at,
      };
    },
  };
}
