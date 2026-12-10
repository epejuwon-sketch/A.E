import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import {
  getResearchService,
  RESEARCH_FRESHNESS,
  RESEARCH_MODES,
  RESEARCH_SOURCE_CATEGORIES,
} from '@/lib/modules/research';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const scopeSchema = z.object({
  geographic: z.string().trim().max(120).nullable().optional(),
  timeRange: z.string().trim().max(120).nullable().optional(),
  freshness: z.enum(RESEARCH_FRESHNESS).optional(),
  sourceCategories: z.array(z.enum(RESEARCH_SOURCE_CATEGORIES)).max(10).optional(),
  notes: z.array(z.string().trim().max(500)).max(20).optional(),
});

const updateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  objective: z.string().trim().min(3).max(2_000).optional(),
  mode: z.enum(RESEARCH_MODES).optional(),
  scope: scopeSchema.optional(),
  questions: z
    .array(
      z.object({
        question: z.string().trim().min(3).max(500),
        rationale: z.string().trim().max(500).optional(),
        sourceTypes: z.array(z.enum(RESEARCH_SOURCE_CATEGORIES)).max(10).optional(),
      }),
    )
    .min(1)
    .max(20)
    .optional(),
});

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const { id: researchId } = await context.params;
    const research = await getResearchService().get(session.subject, researchId);
    return noStoreJson({ research, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('research.read_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: researchId } = await context.params;
    const payload = await readJsonBody(request, updateSchema);
    const research = await getResearchService().update(session.subject, researchId, payload);
    return noStoreJson({ research, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('research.update_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: researchId } = await context.params;
    await getResearchService().remove(session.subject, researchId);
    return noStoreJson({ ok: true, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('research.delete_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
