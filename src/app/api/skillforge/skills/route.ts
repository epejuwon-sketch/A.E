import { requireSession } from '@/lib/identity/request-session';
import { requireOwnerSession } from '@/lib/modules/account';
import {
  getSkillforgeService,
  SKILL_CATEGORIES,
  SKILL_LIFECYCLE_STATUSES,
} from '@/lib/modules/skillforge';
import { createSkillSchema } from '@/lib/modules/skillforge/api-schemas';
import { assertSkillforgeRateLimit } from '@/lib/modules/skillforge/limits';
import { toPublicError, ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireOwnerSession(session);
    const params = new URL(request.url).searchParams;
    const category = params.get('category');
    const status = params.get('status');
    if (category && !SKILL_CATEGORIES.includes(category as (typeof SKILL_CATEGORIES)[number])) {
      throw new ValidationError('Unknown skill category.');
    }
    if (
      status &&
      !SKILL_LIFECYCLE_STATUSES.includes(status as (typeof SKILL_LIFECYCLE_STATUSES)[number])
    ) {
      throw new ValidationError('Unknown skill lifecycle status.');
    }
    const result = await getSkillforgeService().list(session.subject, {
      query: params.get('query')?.trim() ?? undefined,
      category: category ? (category as (typeof SKILL_CATEGORIES)[number]) : null,
      status: status ? (status as (typeof SKILL_LIFECYCLE_STATUSES)[number]) : null,
      limit: 200,
    });
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('skillforge.skills.list_failed', { requestId: id, error });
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
    const payload = await readJsonBody(request, createSkillSchema, 128 * 1024);
    const skill = await getSkillforgeService().createDraft(session.subject, payload);
    return noStoreJson({ skill, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('skillforge.skills.create_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
