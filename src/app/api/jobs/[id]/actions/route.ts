import { requireSession } from '@/lib/identity/request-session';
import { getJobService } from '@/lib/modules/jobs';
import { jobActionSchema } from '@/lib/modules/jobs/validation';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: jobId } = await context.params;
    const payload = await readJsonBody(request, jobActionSchema);
    const service = getJobService();
    const job =
      payload.action === 'cancel'
        ? await service.cancelJob(session.subject, jobId)
        : payload.action === 'pause'
          ? await service.pauseJob(session.subject, jobId)
          : payload.action === 'resume'
            ? await service.resumeJob(session.subject, jobId)
            : payload.action === 'retry'
              ? await service.retryJob(session.subject, jobId)
              : payload.action === 'approve'
                ? await service.approveJob(session.subject, jobId)
                : await service.rejectJob(session.subject, jobId, payload.reason ?? null);
    logger.info('jobs.action', { requestId: id, jobId, action: payload.action });
    return noStoreJson({ job, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('jobs.action_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
