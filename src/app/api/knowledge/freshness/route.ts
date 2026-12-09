import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getKnowledgeIntelligenceService } from '@/lib/modules/knowledge';
import { NotFoundError, toPublicError, ValidationError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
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

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const parsedKind = sourceKind.safeParse(url.searchParams.get('sourceKind') ?? '');
    if (!parsedKind.success) {
      throw new ValidationError('Invalid knowledge source kind.', {
        issues: parsedKind.error.issues,
      });
    }
    const kind = parsedKind.data;
    const sourceId = url.searchParams.get('id')?.trim() ?? '';
    if (!sourceId) throw new NotFoundError('A knowledge source id is required.');
    const result = await getKnowledgeIntelligenceService().freshness(
      session.subject,
      kind,
      sourceId,
    );
    if (!result) throw new NotFoundError('Knowledge source not found.');
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('knowledge.freshness_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
