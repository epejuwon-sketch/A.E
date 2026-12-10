import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { requireGoogleOwner } from '@/lib/modules/google';
import {
  CLOUD_OPERATIONS,
  cloudOperation,
  getGoogleCloudService,
} from '@/lib/modules/google-cloud';
import { getJobService } from '@/lib/modules/jobs';
import { jobTypeById } from '@/lib/modules/jobs/registry';
import { WorkspaceError } from '@/lib/modules/google-workspace/errors';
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

const cloudJobIds = new Set(CLOUD_OPERATIONS.map((operation) => operation.operation));

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const url = new URL(request.url);
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') ?? 20) || 20));
    const result = await getJobService().listJobs(session.subject, { limit: 100, offset: 0 });
    const jobs = result.items.filter((job) => cloudJobIds.has(job.jobType)).slice(0, limit);
    return noStoreJson({ jobs, total: jobs.length, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const payload = await readJsonBody(request, createSchema, 4 * 1024 * 1024);
    const summary = cloudOperation(payload.operation);
    if (!summary) throw new ValidationError('Unknown Google Cloud operation.');
    const type = jobTypeById(payload.operation);
    if (!type?.runnable) {
      throw new ValidationError('That Cloud operation is not available as a durable job.');
    }
    const cloudStatus = await getGoogleCloudService().status(session.subject);
    const ready = cloudStatus.readyOperations.some(
      (operation) => operation.operation === payload.operation,
    );
    if (!ready) {
      throw new WorkspaceError({
        code: cloudStatus.account.connected ? 'forbidden' : 'conflict',
        status: cloudStatus.account.connected ? 403 : 409,
        message: `${payload.operation} is not ready with the authorised credentials.`,
        publicMessage:
          summary.credential === 'service_account'
            ? 'This mutation requires the server-side Cloud operations service account. Configure it and retry.'
            : 'Connect and verify the required Google Cloud service before creating this operation.',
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
    logger.info('cloud.job.created', {
      requestId: id,
      jobId: result.job.id,
      operation: payload.operation,
      deduplicated: result.deduplicated,
    });
    return noStoreJson({ ...result, requestId: id }, { status: result.deduplicated ? 200 : 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('cloud.jobs.create_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
