import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { requireGoogleOwner } from '@/lib/modules/google';
import { getGoogleDigitalService, reportCsv } from '@/lib/modules/google-digital';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({
  kind: z.enum(['website', 'marketing', 'youtube']),
  input: z.record(z.string(), z.unknown()).default({}),
  index: z.boolean().default(false),
  format: z.enum(['markdown', 'csv']).default('markdown'),
});

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const payload = await readJsonBody(request, schema, 64 * 1024);
    const report = await getGoogleDigitalService().generateReport(
      session.subject,
      payload.kind,
      payload.input,
      { index: payload.index },
    );
    return noStoreJson({
      report,
      ...(payload.format === 'csv' ? { csv: reportCsv(report) } : {}),
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('google.digital.report_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
