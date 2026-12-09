import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import {
  getKnowledgeIntelligenceService,
  KNOWLEDGE_RELATIONSHIP_TYPES,
} from '@/lib/modules/knowledge';
import { toPublicError, ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const sourceKind = z.enum([
  'memory',
  'project',
  'document',
  'drive',
  'conversation',
  'research',
  'research_evidence',
]);
const refSchema = z.object({ kind: sourceKind, id: z.string().trim().min(1).max(300) });
const createSchema = z.object({
  source: refSchema,
  target: refSchema,
  relationshipType: z.enum(KNOWLEDGE_RELATIONSHIP_TYPES),
  provenance: z.string().trim().min(3).max(500),
  verificationState: z.enum(['inferred', 'confirmed']).optional(),
  evidence: z.array(z.string().max(1_000)).max(10).optional(),
});

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const sourceKindValue = url.searchParams.get('sourceKind');
    const sourceId = url.searchParams.get('sourceId');
    const targetKindValue = url.searchParams.get('targetKind');
    const targetId = url.searchParams.get('targetId');
    const parsedSourceKind = sourceKindValue ? sourceKind.safeParse(sourceKindValue) : null;
    const parsedTargetKind = targetKindValue ? sourceKind.safeParse(targetKindValue) : null;
    if (parsedSourceKind && !parsedSourceKind.success) {
      throw new ValidationError('Invalid source kind.');
    }
    if (parsedTargetKind && !parsedTargetKind.success) {
      throw new ValidationError('Invalid target kind.');
    }
    const relationships = await getKnowledgeIntelligenceService().relationships(session.subject, {
      source:
        parsedSourceKind?.success && sourceId
          ? { kind: parsedSourceKind.data, id: sourceId }
          : undefined,
      target:
        parsedTargetKind?.success && targetId
          ? { kind: parsedTargetKind.data, id: targetId }
          : undefined,
      relationshipType: KNOWLEDGE_RELATIONSHIP_TYPES.find(
        (type) => type === url.searchParams.get('type'),
      ),
      limit: Math.min(200, Math.max(1, Number(url.searchParams.get('limit') ?? 100) || 100)),
    });
    return noStoreJson({ relationships, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('knowledge.relationships_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readJsonBody(request, createSchema);
    const relationship = await getKnowledgeIntelligenceService().createRelationship(
      session.subject,
      payload,
    );
    return noStoreJson({ relationship, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500)
      logger.error('knowledge.relationship_create_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
