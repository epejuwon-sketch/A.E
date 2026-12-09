import { requireSession } from '@/lib/identity/request-session';
import { requireOwnerSession } from '@/lib/modules/account';
import { getSkillforgeService } from '@/lib/modules/skillforge';
import { assertSkillforgeRateLimit } from '@/lib/modules/skillforge/limits';
import { updateSkillSchema } from '@/lib/modules/skillforge/api-schemas';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireOwnerSession(session);
    const { id: skillId } = await context.params;
    const skill = await getSkillforgeService().get(session.subject, skillId);
    if (!skill) throw new NotFoundError('Skill not found.');
    return noStoreJson({ skill, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('skillforge.skill.read_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireOwnerSession(session);
    assertSkillforgeRateLimit(session.subject);
    const { id: skillId } = await context.params;
    const payload = await readJsonBody(request, updateSkillSchema, 96 * 1024);
    const skill = await getSkillforgeService().updateDraft(session.subject, skillId, payload);
    return noStoreJson({ skill, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('skillforge.skill.update_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
