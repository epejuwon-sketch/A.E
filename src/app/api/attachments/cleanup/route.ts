import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getAttachmentRepository } from '@/lib/modules/attachments';
import { toPublicError } from '@/lib/platform/errors';
import {
  assertSameOrigin,
  noStoreJson,
  readOptionalJsonBody,
  requestId,
} from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z
  .object({
    audioRetentionDays: z.number().int().min(1).max(3_650).optional(),
    maxAttempts: z.number().int().min(1).max(20).optional(),
  })
  .optional();

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = (await readOptionalJsonBody(request, schema)) ?? {};
    const result = await getAttachmentRepository().cleanup(session.subject, payload);
    return noStoreJson({ cleanup: result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('attachments.cleanup_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
