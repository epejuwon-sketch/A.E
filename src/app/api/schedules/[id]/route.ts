import { requireSession } from '@/lib/identity/request-session';
import { getJobService } from '@/lib/modules/jobs';
import { scheduleCreateSchema } from '@/lib/modules/jobs/validation';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const { id: scheduleId } = await context.params;
    const schedule = await getJobService().getSchedule(session.subject, scheduleId);
    if (!schedule) throw new NotFoundError('Schedule not found.');
    return noStoreJson({ schedule, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('schedules.read_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: scheduleId } = await context.params;
    const payload = await readJsonBody(request, scheduleCreateSchema);
    const schedule = await getJobService().updateSchedule(session.subject, scheduleId, payload);
    return noStoreJson({ schedule, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('schedules.update_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: scheduleId } = await context.params;
    const schedule = await getJobService().cancelSchedule(session.subject, scheduleId);
    return noStoreJson({ schedule, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('schedules.cancel_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
