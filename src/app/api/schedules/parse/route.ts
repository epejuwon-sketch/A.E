import { requireSession } from '@/lib/identity/request-session';
import { getOwnerService } from '@/lib/modules/account';
import { parseScheduleIntent } from '@/lib/modules/jobs/intent';
import { intentSchema } from '@/lib/modules/jobs/validation';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    await requireSession();
    const payload = await readJsonBody(request, intentSchema);
    let timeZone = payload.timezone;
    if (!timeZone) {
      try {
        timeZone = (await getOwnerService().getProfile())?.timeZone ?? 'UTC';
      } catch {
        timeZone = process.env.A_E_OWNER_TIME_ZONE ?? 'UTC';
      }
    }
    const result = parseScheduleIntent(payload.text, { now: new Date(), timeZone });
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('schedules.parse_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
