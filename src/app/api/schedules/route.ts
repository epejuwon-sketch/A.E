import { requireSession } from '@/lib/identity/request-session';
import { getJobService } from '@/lib/modules/jobs';
import { scheduleCreateSchema } from '@/lib/modules/jobs/validation';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const schedules = await getJobService().listSchedules(session.subject);
    return noStoreJson({ schedules, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('schedules.list_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readJsonBody(request, scheduleCreateSchema);
    const schedule = await getJobService().createSchedule(session.subject, payload);
    logger.info('schedules.created', {
      requestId: id,
      scheduleId: schedule.id,
      jobType: schedule.jobType,
      nextRunAt: schedule.nextRunAt,
    });
    return noStoreJson({ schedule, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('schedules.create_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
