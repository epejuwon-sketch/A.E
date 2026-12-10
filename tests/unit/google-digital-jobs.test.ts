import { describe, expect, it } from 'vitest';

import { DIGITAL_OPERATIONS } from '@/lib/modules/google-digital';
import { jobTypeById, REGISTERED_JOB_TYPES } from '@/lib/modules/jobs/registry';

describe('Google digital job registry', () => {
  it('registers every digital operation exactly once', () => {
    const registered = REGISTERED_JOB_TYPES.filter((job) =>
      DIGITAL_OPERATIONS.some((operation) => operation.operation === job.id),
    );
    expect(registered).toHaveLength(DIGITAL_OPERATIONS.length);
    expect(new Set(registered.map((job) => job.id)).size).toBe(DIGITAL_OPERATIONS.length);
  });

  it('requires exact approval and disables retries for every mutation', () => {
    for (const operation of DIGITAL_OPERATIONS.filter((entry) => entry.mutating)) {
      const job = jobTypeById(operation.operation);
      expect(job?.approvalPolicy).toBe('required');
      expect(job?.defaultMaxRetries).toBe(0);
      expect(job?.runnable).toBe(true);
    }
  });

  it('keeps read reports retryable and non-mutating', () => {
    const report = jobTypeById('google.digital.website.report');
    expect(report?.approvalPolicy).toBe('none');
    expect(report?.defaultMaxRetries).toBe(1);
    expect(report?.implementationState).toBe('implemented');
  });

  it('rejects an Ads budget payload with a non-integer amount', () => {
    const job = jobTypeById('google.ads.budget.update');
    expect(job).not.toBeNull();
    const result = job!.payloadSchema.safeParse({
      customerId: '1234567890',
      budgetResourceName: 'customers/1234567890/campaignBudgets/999',
      amountMicros: '5.5',
    });
    expect(result.success).toBe(false);
  });

  it('rejects a report payload without a date range', () => {
    const job = jobTypeById('google.digital.youtube.report');
    const result = job!.payloadSchema.safeParse({ channelId: 'UC123' });
    expect(result.success).toBe(false);
  });

  it('accepts an exact Maps text-search payload', () => {
    const job = jobTypeById('google.maps.places.search');
    const result = job!.payloadSchema.safeParse({ query: 'coffee near Lagos', maxResultCount: 5 });
    expect(result.success).toBe(true);
  });
});
