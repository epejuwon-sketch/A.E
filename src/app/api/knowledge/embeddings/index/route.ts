import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getKnowledgeIntelligenceService } from '@/lib/modules/knowledge';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({ maxChunks: z.number().int().min(1).max(500).optional() });

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readJsonBody(request, schema);
    const result = await getKnowledgeIntelligenceService().indexEmbeddings(
      session.subject,
      payload.maxChunks,
    );
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('knowledge.embedding_index_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
