import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getDocumentRepository } from '@/lib/modules/documents';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const ingestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(120),
  content: z.string().min(1).max(30_000),
  sourceId: z.string().trim().min(1).max(200).optional(),
});

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const [list, description] = await Promise.all([
      getDocumentRepository().list(session.subject, 100),
      getDocumentRepository().describe(),
    ]);
    return noStoreJson({ ...list, storage: description, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('documents.list_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readJsonBody(request, ingestSchema);
    const result = await getDocumentRepository().ingest({
      ownerId: session.subject,
      sourceType: 'upload',
      sourceId: payload.sourceId ?? `upload-${crypto.randomUUID()}`,
      name: payload.name,
      mimeType: payload.mimeType,
      bytes: new TextEncoder().encode(payload.content),
      provenance: 'Owner-uploaded text document',
    });
    return noStoreJson({ ...result, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('documents.ingest_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
