import { requireSession } from '@/lib/identity/request-session';
import { requireOwnerSession } from '@/lib/modules/account';
import { getSkillforgeService } from '@/lib/modules/skillforge';
import { generateDraftSchema } from '@/lib/modules/skillforge/api-schemas';
import { assertSkillforgeRateLimit } from '@/lib/modules/skillforge/limits';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireOwnerSession(session);
    assertSkillforgeRateLimit(session.subject);
    const payload = await readJsonBody(request, generateDraftSchema, 32 * 1024);
    const draft = await getSkillforgeService().generateDraft(session.subject, payload);
    return noStoreJson({ draft, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('skillforge.draft.generate_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
