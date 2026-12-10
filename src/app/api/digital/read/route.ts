import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { requireGoogleOwner } from '@/lib/modules/google';
import { digitalOperation, getGoogleDigitalService } from '@/lib/modules/google-digital';
import { toPublicError, ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({
  operation: z.string().trim().min(1).max(120),
  input: z.record(z.string(), z.unknown()).default({}),
});

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const payload = await readJsonBody(request, schema, 256 * 1024);
    const summary = digitalOperation(payload.operation);
    if (!summary || summary.mutating || payload.operation.startsWith('google.digital.')) {
      throw new ValidationError('That operation is not an immediate read operation.');
    }
    const result = await getGoogleDigitalService().execute(
      session.subject,
      payload.operation,
      payload.input,
    );
    return noStoreJson({ result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('google.digital.read_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
