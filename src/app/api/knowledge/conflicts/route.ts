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
    const statusValue = url.searchParams.get('status');
    const status =
      statusValue === 'open' || statusValue === 'resolved' || statusValue === 'dismissed'
        ? statusValue
        : undefined;
    const conflicts = await getKnowledgeIntelligenceService().conflicts(session.subject, {
      status,
      limit: Math.min(200, Math.max(1, Number(url.searchParams.get('limit') ?? 100) || 100)),
    });
    return noStoreJson({ conflicts, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('knowledge.conflicts_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
