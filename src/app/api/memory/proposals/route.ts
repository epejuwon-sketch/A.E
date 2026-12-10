import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import {
  getMemoryRepository,
  getMemoryService,
  MEMORY_CATEGORIES,
  MEMORY_DETAIL_CATEGORIES,
} from '@/lib/modules/memory';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({
  category: z.enum(MEMORY_CATEGORIES),
  categoryDetail: z.enum(MEMORY_DETAIL_CATEGORIES).nullable().optional(),
  title: z.string().trim().min(1).max(120).optional(),
  content: z.string().trim().min(1).max(4_000),
  attributes: z.record(z.string(), z.unknown()).optional(),
  provenance: z.string().trim().max(500).optional(),
  confidence: z.number().min(0).max(1).optional(),
  importance: z.number().min(0).max(1).optional(),
  sourceReliability: z.number().min(0).max(1).optional(),
  retention: z.enum(['durable', 'until', 'ephemeral']).optional(),
  expiresAt: z.iso.datetime().nullable().optional(),
});

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const result = await getMemoryRepository().list(session.subject, {
      status: 'pending',
      includePending: true,
      limit: 100,
    });
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('memory.proposals_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readJsonBody(request, schema);
    const result = await getMemoryService().create(session.subject, {
      ...payload,
      sourceType: 'manual',
      provenance: payload.provenance ?? 'Owner-proposed memory; awaiting approval',
      verificationState: 'inferred',
      approvalState: 'pending',
    });
    return noStoreJson({ ...result, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('memory.proposal_create_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
