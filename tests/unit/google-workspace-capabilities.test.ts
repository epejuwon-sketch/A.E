import { describe, expect, it, vi } from 'vitest';

import { capabilityCatalogue } from '@/lib/modules/planning/capabilities';
import { createJobHandlers, JobExecutionError } from '@/lib/modules/jobs/handlers';
import { jobTypeById, listRegisteredJobTypes } from '@/lib/modules/jobs/registry';
import type { ProviderStatus } from '@/lib/modules/intelligence';

const provider: ProviderStatus = {
  state: 'unconfigured',
  configured: false,
  usable: false,
  detail: 'Gemini is not configured in this test.',
  model: 'gemini-test',
} as unknown as ProviderStatus;

describe('Google Workspace capabilities and jobs', () => {
  it('registers the operational job types with approval and retry policies', () => {
    const types = listRegisteredJobTypes();
    for (const id of [
      'google.drive.search',
      'google.drive.upload',
      'google.drive.organise',
      'google.docs.create',
      'google.docs.update',
      'google.sheets.read',
      'google.sheets.update',
      'google.slides.create',
      'google.slides.update',
      'google.forms.create',
      'google.forms.update',
      'google.forms.responses',
      'google.workspace.verify',
    ]) {
      expect(
        types.some((type) => type.id === id && type.runnable),
        id,
      ).toBe(true);
    }
    expect(jobTypeById('google.docs.create')).toMatchObject({
      approvalPolicy: 'required',
      defaultMaxRetries: 1,
    });
    expect(jobTypeById('google.docs.update')).toMatchObject({
      approvalPolicy: 'required',
      defaultMaxRetries: 0,
    });
    expect(jobTypeById('google.drive.search')).toMatchObject({
      approvalPolicy: 'none',
      implementationState: 'implemented',
    });
  });

  it('keeps Workspace capabilities unavailable without a ready connection', () => {
    const capabilities = capabilityCatalogue({
      provider,
      storageReady: true,
      workspace: { readyServiceIds: [], verifiedServiceIds: [] },
    });
    const docs = capabilities.find((capability) => capability.id === 'google.docs.create');
    expect(docs).toMatchObject({ status: 'unavailable', runnable: false });
  });

  it('marks ready and verified capabilities honestly', () => {
    const capabilities = capabilityCatalogue({
      provider,
      storageReady: true,
      workspace: {
        readyServiceIds: ['google-drive', 'google-docs'],
        verifiedServiceIds: ['google-docs'],
      },
    });
    expect(
      capabilities.find((capability) => capability.id === 'google.drive.search'),
    ).toMatchObject({
      status: 'configured_unverified',
      runnable: true,
    });
    expect(capabilities.find((capability) => capability.id === 'google.docs.create')).toMatchObject(
      {
        status: 'operational',
        runnable: true,
        risk: 'medium',
        approvalPolicy: 'task',
      },
    );
    expect(
      capabilities.find((capability) => capability.id === 'google.sheets.update'),
    ).toMatchObject({
      status: 'unavailable',
      runnable: false,
    });
    expect(
      capabilities.find((capability) => capability.id === 'google.workspace.verify'),
    ).toMatchObject({
      status: 'operational',
      runnable: true,
    });
  });
});

describe('Workspace job approval boundary', () => {
  function job(overrides: Record<string, unknown> = {}) {
    return {
      id: 'job-1',
      ownerId: 'owner-1',
      jobType: 'google.docs.create',
      status: 'running',
      approvalRequired: true,
      approvalStatus: 'approved',
      payload: { title: 'Proposal' },
      idempotencyKey: null,
      attemptCount: 0,
      maxRetries: 1,
      timeoutMs: 120_000,
      ...overrides,
    } as never;
  }

  function context(overrides: Record<string, unknown> = {}) {
    return {
      ownerId: 'owner-1',
      job: job(overrides),
      signal: new AbortController().signal,
      reportProgress: vi.fn(() => Promise.resolve()),
    };
  }

  it('blocks a mutating Workspace job that lost its approval flag', async () => {
    const execute = vi.fn();
    const handlers = createJobHandlers({ workspace: { execute } as never });
    const handler = handlers.get('google.docs.create');
    expect(handler).toBeDefined();
    await expect(
      handler!.execute(context({ approvalRequired: false, approvalStatus: 'not_required' })),
    ).rejects.toMatchObject({ code: 'approval_required' });
    expect(execute).not.toHaveBeenCalled();
  });

  it('runs an approved mutating Workspace job through the shared service', async () => {
    const execute = vi.fn(() =>
      Promise.resolve({
        verified: true,
        detail: 'Google Docs confirmed the document.',
        output: { verified: true },
        resourceId: 'doc-1',
      }),
    );
    const handlers = createJobHandlers({ workspace: { execute } as never });
    const result = await handlers.get('google.docs.create')!.execute(context());
    expect(execute).toHaveBeenCalledWith(
      'owner-1',
      'google.docs.create',
      { title: 'Proposal' },
      { idempotencyKey: 'job:job-1' },
    );
    expect(result.summary).toBe('Google Docs confirmed the document.');
  });

  it('allows a read-only Workspace job without approval', async () => {
    const execute = vi.fn(() => Promise.resolve({ verified: true, summary: 'Found 1 file' }));
    const handlers = createJobHandlers({ workspace: { execute } as never });
    await handlers.get('google.drive.search')!.execute(
      context({
        jobType: 'google.drive.search',
        approvalRequired: false,
        approvalStatus: 'not_required',
        payload: { query: 'proposal' },
      }),
    );
    expect(execute).toHaveBeenCalled();
  });

  it('uses a non-retryable execution error for the approval guard', () => {
    expect(new JobExecutionError('approval_required', 'needs approval', false).retryable).toBe(
      false,
    );
  });
});
