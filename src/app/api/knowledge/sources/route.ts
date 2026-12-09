import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getDriveService } from '@/lib/modules/google-drive';
import { getKnowledgeService } from '@/lib/modules/knowledge';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({
  sourceType: z.literal('drive'),
  sourceId: z.string().trim().min(1).max(300),
});

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const status = await getKnowledgeService().status(session.subject);
    return noStoreJson({ ...status, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('knowledge.sources_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readJsonBody(request, schema);
    const result = await getDriveService().indexFile(session.subject, payload.sourceId);
    return noStoreJson({ ...result, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('knowledge.source_index_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
