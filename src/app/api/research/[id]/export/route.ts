import { requireSession } from '@/lib/identity/request-session';
import { getResearchService } from '@/lib/modules/research';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const { id: researchId } = await context.params;
    const format = new URL(request.url).searchParams.get('format') ?? 'markdown';
    if (format !== 'markdown' && format !== 'txt') {
      return noStoreJson(
        {
          error: {
            code: 'invalid_format',
            message: 'Export format must be markdown or txt.',
          },
          requestId: id,
        },
        { status: 400 },
      );
    }
    if (format === 'txt') {
      const exported = await getResearchService().exportText(session.subject, researchId);
      return new Response(exported.text ?? exported.markdown, {
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'content-disposition': `attachment; filename="${exported.filename}"`,
          'cache-control': 'no-store, max-age=0',
          'x-request-id': id,
        },
      });
    }
    const exported = await getResearchService().exportMarkdown(session.subject, researchId);
    return new Response(exported.markdown, {
      headers: {
        'content-type': 'text/markdown; charset=utf-8',
        'content-disposition': `attachment; filename="${exported.filename}"`,
        'cache-control': 'no-store, max-age=0',
        'x-request-id': id,
      },
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('research.export_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
