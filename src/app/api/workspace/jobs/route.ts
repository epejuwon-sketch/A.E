import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { jobTypeById } from '@/lib/modules/jobs/registry';
import { getJobService } from '@/lib/modules/jobs';
import { getWorkspaceService } from '@/lib/modules/google-workspace';
import { requireGoogleOwner } from '@/lib/modules/google';
import { workspaceOperation, WorkspaceError } from '@/lib/modules/google-workspace';
import { toPublicError, ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const createSchema = z.object({
  operation: z.string().trim().min(1).max(100),
  input: z.record(z.string(), z.unknown()).default({}),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  scheduledFor: z.iso.datetime().optional(),
});

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const url = new URL(request.url);
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') ?? 20) || 20));
    const result = await getJobService().listJobs(session.subject, { limit: 100, offset: 0 });
    const jobs = result.items.filter((job) => job.jobType.startsWith('google.')).slice(0, limit);
    return noStoreJson({ jobs, total: jobs.length, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('workspace.jobs.list_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const payload = await readJsonBody(request, createSchema, 16 * 1024 * 1024);
    const summary = workspaceOperation(payload.operation);
    if (!summary) throw new ValidationError('Unknown Google Workspace operation.');
    const type = jobTypeById(payload.operation);
    if (!type?.runnable) {
      throw new ValidationError(
        'That Workspace operation is not available as a durable job. Use its direct owner API instead.',
      );
    }
    const workspaceStatus = await getWorkspaceService().status(session.subject);
    const service = workspaceStatus.services.find((entry) => entry.id === summary.serviceId);
    if (!service || service.runtimeAvailability !== 'ready') {
      throw new WorkspaceError({
        code: workspaceStatus.account.connected ? 'forbidden' : 'conflict',
        status: workspaceStatus.account.connected ? 403 : 409,
        message: `${payload.operation} requires a ready ${summary.serviceId} connection.`,
        publicMessage:
          service?.detail ??
          'Connect Google and grant the required Workspace scopes before creating this operation.',
        serviceId: summary.serviceId,
      });
    }
    const result = await getJobService().createJob(session.subject, {
      jobType: payload.operation,
      title: summary.description.slice(0, 140),
      description: summary.description,
      payload: payload.input,
      ...(payload.idempotencyKey ? { idempotencyKey: payload.idempotencyKey } : {}),
      ...(payload.scheduledFor ? { scheduledFor: payload.scheduledFor } : {}),
      approvalRequired: summary.approvalRequired,
    });
    logger.info('workspace.job.created', {
      requestId: id,
      jobId: result.job.id,
      operation: payload.operation,
      deduplicated: result.deduplicated,
    });
    return noStoreJson({ ...result, requestId: id }, { status: result.deduplicated ? 200 : 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('workspace.jobs.create_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
