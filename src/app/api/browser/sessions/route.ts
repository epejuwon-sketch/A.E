import { requireSession } from '@/lib/identity/request-session';
import { createSessionSchema } from '@/lib/modules/browser/contracts';
import { getBrowserService } from '@/lib/modules/browser/service';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const requested = Number(url.searchParams.get('limit') ?? 20);
    const limit = Number.isFinite(requested) ? Math.min(50, Math.max(1, requested)) : 20;
    const previewId = url.searchParams.get('previewId');
    const result = await getBrowserService().listSessions(session.subject, { limit, previewId });
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('browser.sessions_list_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readJsonBody(request, createSessionSchema);
    const result = await getBrowserService().createSession(session.subject, payload);
    logger.info('browser.session.created', {
      requestId: id,
      sessionId: result.session.id,
      previewId: result.session.previewId,
    });
    return noStoreJson({ ...result, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('browser.session_create_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
