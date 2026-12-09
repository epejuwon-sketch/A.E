import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { requireGoogleOwner } from '@/lib/modules/google';
import {
  DIGITAL_OPERATIONS,
  digitalOperation,
  getGoogleDigitalService,
} from '@/lib/modules/google-digital';
import { getJobService } from '@/lib/modules/jobs';
import { jobTypeById } from '@/lib/modules/jobs/registry';
import { WorkspaceError } from '@/lib/modules/google-workspace/errors';
import { toPublicError, ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const createSchema = z.object({
  operation: z.string().trim().min(1).max(120),
  input: z.record(z.string(), z.unknown()).default({}),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  scheduledFor: z.iso.datetime().optional(),
});

const digitalJobIds = new Set(DIGITAL_OPERATIONS.map((operation) => operation.operation));

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const url = new URL(request.url);
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') ?? 20) || 20));
    const result = await getJobService().listJobs(session.subject, { limit: 100, offset: 0 });
    const jobs = result.items.filter((job) => digitalJobIds.has(job.jobType)).slice(0, limit);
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
    const payload = await readJsonBody(request, createSchema, 512 * 1024);
    const summary = digitalOperation(payload.operation);
    if (!summary) throw new ValidationError('Unknown Google digital operation.');
    const type = jobTypeById(payload.operation);
    if (!type?.runnable) {
      throw new ValidationError('That Google digital operation is not available as a durable job.');
    }
    const status = await getGoogleDigitalService().status(session.subject);
    const ready = status.readyOperations.some(
      (operation) => operation.operation === payload.operation,
    );
    if (!ready) {
      throw new WorkspaceError({
        code: status.account.connected ? 'forbidden' : 'conflict',
        status: status.account.connected ? 403 : 409,
        message: `${payload.operation} is not ready with the authorised credentials.`,
        publicMessage:
          summary.credential === 'api_key'
            ? 'Configure the server-only Google Maps API key and verify it before creating this job.'
            : summary.credential === 'oauth_developer_token'
              ? 'Configure Google Ads OAuth and an explicit API version before creating this job. Developer tokens are optional.'
              : 'Connect and verify the required Google service before creating this job.',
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
    logger.info('google.digital.job.created', {
      requestId: id,
      jobId: result.job.id,
      operation: payload.operation,
      deduplicated: result.deduplicated,
    });
    return noStoreJson({ ...result, requestId: id }, { status: result.deduplicated ? 200 : 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('google.digital.jobs.create_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
