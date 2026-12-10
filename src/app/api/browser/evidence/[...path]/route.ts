import { requireSession } from '@/lib/identity/request-session';
import { getBrowserService } from '@/lib/modules/browser/service';
import { toPublicError } from '@/lib/platform/errors';
import { requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ path: string[] }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const { path: segments } = await context.params;
    if (!segments || segments.length < 2 || segments.length > 3) {
      return new Response('Not found', { status: 404 });
    }
    const evidencePath = segments.join('/');
    const evidence = await getBrowserService().readEvidence(session.subject, evidencePath);
    return new Response(new Uint8Array(evidence.buffer), {
      status: 200,
      headers: {
        'content-type': evidence.contentType,
        'content-length': String(evidence.buffer.length),
        'cache-control': 'private, max-age=60',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('browser.evidence_read_failed', { requestId: id, error });
    return new Response(JSON.stringify({ ...body, requestId: id }), {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
}
