import { requireSession } from '@/lib/identity/request-session';
import { getJobService } from '@/lib/modules/jobs';
import { scheduleActionSchema } from '@/lib/modules/jobs/validation';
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
    const { id: scheduleId } = await context.params;
    const payload = await readJsonBody(request, scheduleActionSchema);
    const service = getJobService();
    const schedule =
      payload.action === 'pause'
        ? await service.pauseSchedule(session.subject, scheduleId)
        : payload.action === 'resume'
          ? await service.resumeSchedule(session.subject, scheduleId)
          : await service.cancelSchedule(session.subject, scheduleId);
    return noStoreJson({ schedule, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('schedules.action_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
