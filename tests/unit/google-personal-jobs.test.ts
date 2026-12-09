import { describe, expect, it, vi } from 'vitest';

import { listCapabilities } from '@/lib/modules/capabilities/registry';
import type { ProviderStatus } from '@/lib/modules/intelligence';
import { PERSONAL_OPERATIONS } from '@/lib/modules/google-personal';
import { createPersonalExecutionAdapters } from '@/lib/modules/google-personal/execution';
import { createJobHandlers } from '@/lib/modules/jobs/handlers';
import { JobExecutionError } from '@/lib/modules/jobs';
import type { JobRecord } from '@/lib/modules/jobs/types';
import type { PersonalService } from '@/lib/modules/google-personal';
import { requireJobType } from '@/lib/modules/jobs/registry';

const provider = { state: 'connected' } as ProviderStatus;

describe('Google personal job registry', () => {
  it('registers every personal operation as a runnable durable job', () => {
    for (const operation of PERSONAL_OPERATIONS) {
      const type = requireJobType(operation.operation);
      expect(type.runnable).toBe(true);
      expect(type.implementationState).toBe('implemented');
      expect(type.approvalPolicy).toBe(operation.approvalRequired ? 'required' : 'none');
      expect(type.capabilityIds).toContain(operation.operation);
    }
  });

  it('accepts a valid Gmail send payload and rejects an invalid recipient', () => {
    const schema = requireJobType('google.gmail.send').payloadSchema;
    expect(
      schema.safeParse({
        to: ['owner@example.com'],
        subject: 'Approved',
        body: 'Exact body',
      }).success,
    ).toBe(true);
    expect(
      schema.safeParse({
        to: ['not-an-email'],
        subject: 'Approved',
        body: 'Exact body',
      }).success,
    ).toBe(false);
  });

  it('requires a complete calendar event and bounds recurrence lines', () => {
    const schema = requireJobType('google.calendar.event.create').payloadSchema;
    expect(
      schema.safeParse({
        summary: 'Review',
        start: { dateTime: '2026-12-09T09:00:00Z' },
        end: { dateTime: '2026-12-09T10:00:00Z' },
      }).success,
    ).toBe(true);
    expect(schema.safeParse({ summary: 'Review' }).success).toBe(false);
    expect(
      schema.safeParse({
        summary: 'Review',
        start: { dateTime: '2026-12-09T09:00:00Z' },
        end: { dateTime: '2026-12-09T10:00:00Z' },
        recurrence: Array.from({ length: 11 }, () => 'RRULE:FREQ=WEEKLY'),
      }).success,
    ).toBe(false);
  });

  it('requires a name or email for contact creation', () => {
    const schema = requireJobType('google.contacts.create').payloadSchema;
    expect(schema.safeParse({}).success).toBe(false);
    expect(schema.safeParse({ emails: [{ value: 'ada@example.com' }] }).success).toBe(true);
  });
});

describe('Google personal execution contracts', () => {
  it('exposes approval policies and honest risk for sensitive operations', () => {
    const adapters = createPersonalExecutionAdapters();
    const send = adapters.find((adapter) => adapter.capabilityId === 'google.gmail.send');
    const search = adapters.find((adapter) => adapter.capabilityId === 'google.gmail.search');
    const calendar = adapters.find(
      (adapter) => adapter.capabilityId === 'google.calendar.event.create',
    );
    expect(send).toMatchObject({ approvalPolicy: 'task', risk: 'high' });
    expect(search).toMatchObject({ approvalPolicy: 'none', risk: 'low' });
    expect(calendar).toMatchObject({ approvalPolicy: 'task', risk: 'high' });
  });

  it('reports capabilities operational only when the required service is ready and verified', () => {
    const capabilities = listCapabilities({
      provider,
      storageReady: true,
      personal: {
        readyServiceIds: ['gmail'],
        verifiedServiceIds: ['gmail'],
      },
    });
    expect(capabilities.find((entry) => entry.id === 'google.gmail.search')).toMatchObject({
      status: 'operational',
      runnable: true,
      approvalPolicy: 'none',
    });
    expect(capabilities.find((entry) => entry.id === 'google.gmail.send')).toMatchObject({
      status: 'operational',
      runnable: true,
      approvalPolicy: 'task',
      risk: 'high',
    });
    expect(capabilities.find((entry) => entry.id === 'google.calendar.event.create')).toMatchObject(
      {
        status: 'unavailable',
        runnable: false,
      },
    );
  });
});

describe('Google personal approval gate', () => {
  const job = (approved: boolean): JobRecord =>
    ({
      id: 'job-1',
      ownerId: 'owner-1',
      jobType: 'google.gmail.send',
      title: 'Gmail send',
      description: 'Send an approved message',
      payload: { to: ['owner@example.com'], subject: 'Hello', body: 'Body' },
      status: approved ? 'queued' : 'awaiting_approval',
      priority: 0,
      scheduledFor: '2026-12-08T00:00:00.000Z',
      availableAt: '2026-12-08T00:00:00.000Z',
      expiresAt: null,
      startedAt: null,
      completedAt: null,
      failedAt: null,
      cancelledAt: null,
      pausedAt: null,
      pausedFromStatus: null,
      attemptCount: 0,
      maxRetries: 0,
      timeoutMs: 120_000,
      lastErrorCode: null,
      lastErrorDetail: null,
      resultSummary: null,
      result: null,
      conversationId: null,
      projectId: null,
      requiredPermissions: ['google.gmail.send'],
      dependsOn: [],
      approvalRequired: true,
      approvalStatus: approved ? 'approved' : 'pending',
      approvalHash: null,
      approvalRequestedAt: null,
      approvalDecidedAt: null,
      approvalExpiresAt: null,
      approvalReason: null,
    }) as unknown as JobRecord;

  it('refuses to execute a sensitive personal action without approval', async () => {
    const executeMock = vi.fn();
    const personal = { execute: executeMock } as unknown as PersonalService;
    const handler = createJobHandlers({ personal }).get('google.gmail.send');
    expect(handler).toBeDefined();
    await expect(
      handler!.execute({
        ownerId: 'owner-1',
        job: job(false),
        signal: new AbortController().signal,
        reportProgress: () => Promise.resolve(),
      }),
    ).rejects.toBeInstanceOf(JobExecutionError);
    expect(executeMock).not.toHaveBeenCalled();
  });

  it('executes an approved personal action and preserves verification state', async () => {
    const executeMock = vi.fn(() =>
      Promise.resolve({
        status: 'completed' as const,
        operation: 'google.gmail.send',
        serviceId: 'gmail' as const,
        verified: true,
        resourceId: 'message-1',
        resourceUrl: null,
        detail: 'Gmail confirmed message message-1 in the SENT state.',
        output: { message: { id: 'message-1' } },
      }),
    );
    const personal = { execute: executeMock } as unknown as PersonalService;
    const handler = createJobHandlers({ personal }).get('google.gmail.send');
    const result = await handler!.execute({
      ownerId: 'owner-1',
      job: job(true),
      signal: new AbortController().signal,
      reportProgress: () => Promise.resolve(),
    });
    expect(result).toMatchObject({ status: 'completed', externalState: 'confirmed' });
    expect(executeMock).toHaveBeenCalledOnce();
  });
});
