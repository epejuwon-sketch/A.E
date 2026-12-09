import { requireSession } from '@/lib/identity/request-session';
import { requireOwnerSession } from '@/lib/modules/account';
import { getSkillforgeService } from '@/lib/modules/skillforge';
import { researchActionSchema } from '@/lib/modules/skillforge/api-schemas';
import { assertSkillforgeRateLimit } from '@/lib/modules/skillforge/limits';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireOwnerSession(session);
    assertSkillforgeRateLimit(session.subject);
    const { id: skillId } = await context.params;
    const payload = await readJsonBody(request, researchActionSchema, 16 * 1024);
    if (payload.action === 'import') {
      const skill = await getSkillforgeService().importResearch(
        session.subject,
        skillId,
        payload.researchId,
      );
      return noStoreJson({ skill, requestId: id });
    }
    const result = await getSkillforgeService().startResearch(
      session.subject,
      skillId,
      payload.objective,
    );
    return noStoreJson({ result, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('skillforge.skill.research_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
