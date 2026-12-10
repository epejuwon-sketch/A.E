import { requireSession } from '@/lib/identity/request-session';
import { getBrowserService } from '@/lib/modules/browser/service';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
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
    const evidence = await getBrowserService().screenshot(session.subject, sessionId);
    return noStoreJson({ evidence, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('browser.screenshot_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
