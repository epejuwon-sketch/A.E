import { describe, expect, it } from 'vitest';

import { normaliseAuditEvent, normaliseOutboxEvent } from '@/lib/modules/vigil/events';
import {
  redactSecurityValue,
  sanitiseEvidence,
  sanitiseSecurityText,
} from '@/lib/modules/vigil/redaction';

describe('VIGIL evidence redaction', () => {
  it('removes credential-shaped keys and values before evidence is exposed', () => {
    const evidence = sanitiseEvidence({
      safe: 'Authentication failure',
      token: 'plain-token',
      nested: {
        password: 'correct horse battery staple',
        sessionId: 'session-123',
        authorization: 'Bearer abcdefghijklmnop',
        kept: 'visible',
      },
      apiKey: 'AIzaabcdefghijklmnopqrstuvwxyz1234567890',
      note: 'Request used Bearer abcdefghijklmnop and failed.',
    });

    expect(evidence.safe).toBe('Authentication failure');
    expect(evidence.token).toBe('[redacted]');
    expect(evidence.apiKey).toBe('[redacted]');
    const nested = evidence.nested as Record<string, unknown>;
    expect(nested.password).toBe('[redacted]');
    expect(nested.sessionId).toBe('[redacted]');
    expect(nested.authorization).toBe('[redacted]');
    expect(nested.kept).toBe('visible');
    expect(evidence.note).toContain('[redacted]');
  });

  it('bounds depth and array size instead of serialising unbounded evidence', () => {
    const deep = { a: { b: { c: { d: { e: { f: 'too deep' } } } } } };
    const redacted = redactSecurityValue(deep) as Record<string, unknown>;
    expect(JSON.stringify(redacted)).toContain('[truncated]');
    const array = redactSecurityValue(Array.from({ length: 40 }, (_, index) => index)) as number[];
    expect(array).toHaveLength(25);
  });

  it('redacts credentials in short security summaries and normalised event payloads', () => {
    expect(sanitiseSecurityText('Bad Bearer abcdefghijklmnop in request')).toBe(
      'Bad [redacted] in request',
    );
    const audit = normaliseAuditEvent({
      id: 'event-1',
      eventType: 'vigil.security.event',
      outcome: 'failure',
      requestId: null,
      createdAt: '2026-12-08T12:00:00.000Z',
      metadata: {
        eventType: 'vigil.authentication.failed',
        category: 'authentication',
        severity: 'medium',
        sourceModule: 'auth',
        outcome: 'failure',
        summary: 'Failed with Bearer abcdefghijklmnop',
        evidence: { token: 'not-visible', reason: 'invalid_credentials' },
      },
    });
    expect(audit?.summary).not.toContain('abcdefghijklmnop');
    expect(audit?.evidence.token).toBe('[redacted]');
    expect(audit?.evidence.reason).toBe('invalid_credentials');

    const outbox = normaliseOutboxEvent({
      eventId: 'event-2',
      topic: 'job.approval.requested',
      source: 'jobs',
      occurredAt: '2026-12-08T12:00:00.000Z',
      payload: { jobId: 'job-1', accessToken: 'secret-value', safe: 'kept' },
    });
    expect(outbox?.evidence.accessToken).toBe('[redacted]');
    expect(outbox?.evidence.safe).toBe('kept');
  });
});
