import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import {
  getMemoryRepository,
  getMemoryService,
  MEMORY_CATEGORIES,
  MEMORY_DETAIL_CATEGORIES,
} from '@/lib/modules/memory';
import { getKnowledgeIntelligenceRepository } from '@/lib/modules/knowledge';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const updateSchema = z.object({
  category: z.enum(MEMORY_CATEGORIES).optional(),
  categoryDetail: z.enum(MEMORY_DETAIL_CATEGORIES).nullable().optional(),
  title: z.string().trim().min(1).max(120).optional(),
  content: z.string().trim().min(1).max(4_000).optional(),
  attributes: z.record(z.string(), z.unknown()).optional(),
  confidence: z.number().min(0).max(1).optional(),
  importance: z.number().min(0).max(1).optional(),
  sourceReliability: z.number().min(0).max(1).optional(),
  verificationState: z.enum(['explicit', 'inferred', 'unverified', 'corrected']).optional(),
  approvalState: z.enum(['approved', 'pending', 'rejected']).optional(),
  retention: z.enum(['durable', 'until', 'ephemeral']).optional(),
  expiresAt: z.iso.datetime().nullable().optional(),
  archived: z.boolean().optional(),
  reason: z.string().trim().max(500).optional(),
});

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const { id: memoryId } = await context.params;
    const memory = await getMemoryRepository().get(session.subject, memoryId);
    if (!memory || memory.deletedAt) throw new NotFoundError('Memory not found.');
    const revisions = await getMemoryRepository().revisions(session.subject, memoryId);
    const conflicts = await getMemoryRepository().findConflicts(session.subject, memoryId);
    return noStoreJson({ memory, revisions, conflicts, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('memory.read_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: memoryId } = await context.params;
    const payload = await readJsonBody(request, updateSchema);
    const memory = await getMemoryService().update(session.subject, memoryId, payload);
    if (!memory) throw new NotFoundError('Memory not found.');
    return noStoreJson({ memory, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('memory.update_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: memoryId } = await context.params;
    const removed = await getMemoryService().remove(session.subject, memoryId);
    if (!removed) throw new NotFoundError('Memory not found.');
    for (const kind of ['memory', 'project'] as const) {
      try {
        await getKnowledgeIntelligenceRepository().markEmbeddingStale(session.subject, {
          kind,
          id: memoryId,
        });
      } catch (error) {
        logger.warn('memory.embedding_stale_failed', { requestId: id, error });
      }
    }
    return noStoreJson({ removed: true, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('memory.delete_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
