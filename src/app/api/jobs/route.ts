import { requireSession } from '@/lib/identity/request-session';
import { getJobService } from '@/lib/modules/jobs';
import { jobCreateSchema, jobStatusSchema } from '@/lib/modules/jobs/validation';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const statusParam = url.searchParams.get('status');
    const status = statusParam ? jobStatusSchema.safeParse(statusParam) : null;
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') ?? 25) || 25));
    const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0) || 0);
    const result = await getJobService().listJobs(session.subject, {
      status: status?.success ? status.data : undefined,
      jobType: url.searchParams.get('jobType') ?? undefined,
      query: url.searchParams.get('q') ?? undefined,
      limit,
      offset,
    });
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('jobs.list_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readJsonBody(request, jobCreateSchema);
    const result = await getJobService().createJob(session.subject, payload);
    logger.info('jobs.created', {
      requestId: id,
      jobId: result.job.id,
      jobType: result.job.jobType,
      deduplicated: result.deduplicated,
    });
    return noStoreJson({ ...result, requestId: id }, { status: result.deduplicated ? 200 : 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('jobs.create_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
