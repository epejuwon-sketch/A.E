import { describe, expect, it, vi } from 'vitest';

import { createJobHandlers } from '@/lib/modules/jobs/handlers';

function job(overrides: Record<string, unknown> = {}) {
  return {
    id: 'job-1',
    ownerId: 'owner-1',
    jobType: 'google.cloud.run.deploy',
    title: 'Deploy Cloud Run service',
    description: 'Deploy an approved image',
    payload: {
      projectId: 'demo-project',
      region: 'us-central1',
      serviceName: 'demo',
      image: 'us-docker.pkg.dev/demo/repo/image:tag',
    },
    status: 'queued',
    priority: 0,
    idempotencyKey: null,
    attemptCount: 0,
    maxRetries: 0,
    timeoutMs: 120_000,
    approvalRequired: true,
    approvalStatus: 'approved',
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

function handlers(execute: ReturnType<typeof vi.fn>) {
  return createJobHandlers({
    cloud: { execute } as never,
    notifications: {
      create: vi.fn(() => Promise.resolve({ id: 'notification-1' })),
    } as never,
  });
}

describe('Google Cloud job handlers', () => {
  it('refuses a Cloud mutation that lost its exact approval', async () => {
    const execute = vi.fn();
    const handler = handlers(execute).get('google.cloud.run.deploy');
    expect(handler).toBeDefined();
    await expect(
      handler!.execute(context({ approvalRequired: false, approvalStatus: 'not_required' })),
    ).rejects.toMatchObject({ code: 'approval_required' });
    expect(execute).not.toHaveBeenCalled();
  });

  it('treats a failed mutation as non-retryable to avoid blind repeats', async () => {
    const execute = vi.fn(() => Promise.reject(new Error('provider failure after submission')));
    const handler = handlers(execute).get('google.cloud.run.deploy');
    await expect(handler!.execute(context())).rejects.toMatchObject({
      code: 'cloud_mutation_failed',
      retryable: false,
    });
  });

  it('runs an approved mutation and preserves read-back verification', async () => {
    const execute = vi.fn(() =>
      Promise.resolve({
        status: 'completed',
        operation: 'google.cloud.run.deploy',
        serviceId: 'google-cloud-run',
        mutating: true,
        verified: true,
        resourceId: 'demo',
        resourceUrl: 'https://demo.example.run.app',
        detail: 'Cloud Run reported demo with a ready revision demo-00002.',
        output: { readinessObserved: true },
      }),
    );
    const handler = handlers(execute).get('google.cloud.run.deploy');
    const result = await handler!.execute(context());
    expect(execute).toHaveBeenCalledWith(
      'owner-1',
      'google.cloud.run.deploy',
      {
        projectId: 'demo-project',
        region: 'us-central1',
        serviceName: 'demo',
        image: 'us-docker.pkg.dev/demo/repo/image:tag',
      },
      { idempotencyKey: 'job:job-1' },
    );
    expect(result).toMatchObject({ status: 'completed', externalState: 'confirmed' });
  });

  it('runs a read operation without approval and does not claim external mutation', async () => {
    const execute = vi.fn(() =>
      Promise.resolve({
        status: 'completed',
        operation: 'google.cloud.resources.inspect',
        serviceId: 'google-cloud',
        mutating: false,
        verified: true,
        resourceId: null,
        resourceUrl: null,
        detail: 'Observed 0 resource records.',
        output: {},
      }),
    );
    const handler = handlers(execute).get('google.cloud.resources.inspect');
    const result = await handler!.execute(
      context({
        jobType: 'google.cloud.resources.inspect',
        approvalRequired: false,
        approvalStatus: 'not_required',
        payload: { projectId: 'demo-project', region: 'us-central1' },
      }),
    );
    expect(execute).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ status: 'completed', externalState: 'not_attempted' });
  });

  it('reports an unverified mutation as unknown rather than confirmed', async () => {
    const execute = vi.fn(() =>
      Promise.resolve({
        status: 'completed',
        operation: 'google.cloud.run.deploy',
        serviceId: 'google-cloud-run',
        mutating: true,
        verified: false,
        resourceId: 'demo',
        resourceUrl: null,
        detail: 'Cloud Run accepted the request, but readiness is not yet verified.',
        output: {},
      }),
    );
    const result = await handlers(execute).get('google.cloud.run.deploy')!.execute(context());
    expect(result.externalState).toBe('unknown');
  });
});
