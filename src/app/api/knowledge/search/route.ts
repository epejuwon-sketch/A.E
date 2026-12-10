import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getKnowledgeService } from '@/lib/modules/knowledge';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const sourceSchema = z.enum([
  'memory',
  'project',
  'document',
  'drive',
  'conversation',
  'research',
  'research_evidence',
]);

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const query = url.searchParams.get('q')?.trim() ?? '';
    const sourceParams = url.searchParams.getAll('source');
    const sources = sourceParams
      .map((value) => sourceSchema.safeParse(value))
      .filter(
        (result): result is { success: true; data: z.infer<typeof sourceSchema> } => result.success,
      )
      .map((result) => result.data);
    const limit = Math.min(30, Math.max(1, Number(url.searchParams.get('limit') ?? 12) || 12));
    const result = await getKnowledgeService().search(session.subject, query, {
      sources: sources.length > 0 ? sources : undefined,
      project: url.searchParams.get('project')?.trim() || undefined,
      category: url.searchParams.get('category')?.trim() || undefined,
      limit,
      excludeConversationId: url.searchParams.get('excludeConversationId')?.trim() || undefined,
    });
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('knowledge.search_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
