import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import {
  getResearchService,
  RESEARCH_DISCOVERY_KINDS,
  RESEARCH_FRESHNESS,
  RESEARCH_MODES,
  RESEARCH_SOURCE_CATEGORIES,
  RESEARCH_STATUSES,
} from '@/lib/modules/research';
import { toPublicError, ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const scopeSchema = z.object({
  geographic: z.string().trim().max(120).nullable().optional(),
  timeRange: z.string().trim().max(120).nullable().optional(),
  freshness: z.enum(RESEARCH_FRESHNESS).optional(),
  sourceCategories: z.array(z.enum(RESEARCH_SOURCE_CATEGORIES)).max(10).optional(),
  notes: z.array(z.string().trim().max(500)).max(20).optional(),
});

const createSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  objective: z.string().trim().min(3).max(2_000),
  mode: z.enum(RESEARCH_MODES).optional(),
  discoveryKind: z.enum(RESEARCH_DISCOVERY_KINDS).optional(),
  scope: scopeSchema.optional(),
  idempotencyKey: z.uuid().optional(),
});

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const params = new URL(request.url).searchParams;
    const status = params.get('status');
    if (status && !RESEARCH_STATUSES.includes(status as (typeof RESEARCH_STATUSES)[number])) {
      throw new ValidationError('Unknown research status filter.');
    }
    const result = await getResearchService().list(session.subject, {
      status: status ? (status as (typeof RESEARCH_STATUSES)[number]) : undefined,
      includeArchived: params.get('includeArchived') === 'true',
      limit: 50,
    });
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('research.list_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readJsonBody(request, createSchema);
    const result = await getResearchService().create(session.subject, payload);
    return noStoreJson({ research: result, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('research.create_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
