import { requireSession } from '@/lib/identity/request-session';
import { navigateSchema } from '@/lib/modules/browser/contracts';
import { getBrowserService } from '@/lib/modules/browser/service';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: sessionId } = await context.params;
    const payload = await readJsonBody(request, navigateSchema);
    const result = await getBrowserService().navigate(session.subject, sessionId, payload);
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('browser.navigate_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
