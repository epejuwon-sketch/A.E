import { requireSession } from '@/lib/identity/request-session';
import { getKnowledgeIntelligenceService } from '@/lib/modules/knowledge';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const query = url.searchParams.get('q')?.trim() ?? '';
    const bundle = await getKnowledgeIntelligenceService().context(session.subject, query, {
      maxRecords: Math.min(30, Math.max(1, Number(url.searchParams.get('limit') ?? 10) || 10)),
      conversationId: url.searchParams.get('conversationId')?.trim() || undefined,
    });
    return noStoreJson({ ...bundle, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('knowledge.context_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
