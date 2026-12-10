import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getMemoryService, MEMORY_CATEGORIES } from '@/lib/modules/memory';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const schema = z.object({
  category: z.enum(MEMORY_CATEGORIES),
  content: z.string().trim().min(1).max(4_000),
  attributes: z.record(z.string(), z.unknown()).optional(),
  provenance: z.string().trim().max(500).optional(),
  confidence: z.number().min(0).max(1).optional(),
  reason: z.string().trim().min(1).max(500),
});

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: memoryId } = await context.params;
    const payload = await readJsonBody(request, schema);
    const result = await getMemoryService().supersede(session.subject, memoryId, {
      ...payload,
      sourceType: 'manual',
      provenance: payload.provenance ?? 'Owner correction in Memory settings',
      approvalState: 'approved',
      verificationState: 'corrected',
      retention: 'durable',
    });
    if (!result) throw new NotFoundError('Memory not found or already superseded.');
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('memory.supersede_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
