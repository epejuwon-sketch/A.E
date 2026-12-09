import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { requireOwnerSession } from '@/lib/modules/account';
import { getSkillforgeService } from '@/lib/modules/skillforge';
import { assertSkillforgeRateLimit } from '@/lib/modules/skillforge/limits';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const validateSchema = z.object({
  version: z.number().int().min(1).max(100_000).optional(),
});

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireOwnerSession(session);
    assertSkillforgeRateLimit(session.subject);
    const { id: skillId } = await context.params;
    const payload = await readJsonBody(request, validateSchema, 4 * 1024);
    const validation = await getSkillforgeService().validate(
      session.subject,
      skillId,
      payload.version,
    );
    return noStoreJson({ validation, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('skillforge.skill.validate_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
