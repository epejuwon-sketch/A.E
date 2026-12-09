import { requireSession } from '@/lib/identity/request-session';
import { requireOwnerSession } from '@/lib/modules/account';
import { getSkillforgeService } from '@/lib/modules/skillforge';
import { gapRequestSchema } from '@/lib/modules/skillforge/api-schemas';
import { getOwnerCapabilityRecords } from '@/lib/modules/skillforge/context';
import { assertSkillforgeRateLimit } from '@/lib/modules/skillforge/limits';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireOwnerSession(session);
    const reports = await getSkillforgeService().listGaps(session.subject, 20);
    return noStoreJson({ reports, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('skillforge.gaps.list_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireOwnerSession(session);
    assertSkillforgeRateLimit(session.subject);
    const payload = await readJsonBody(request, gapRequestSchema, 16 * 1024);
    const capabilities = await getOwnerCapabilityRecords(session.subject);
    const report = await getSkillforgeService().detectGaps(
      session.subject,
      payload.request,
      capabilities,
    );
    return noStoreJson({ report, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('skillforge.gaps.detect_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
