import { requireSession } from '@/lib/identity/request-session';
import { getPreviewService } from '@/lib/modules/development/preview';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const { id: previewId } = await context.params;
    const image = await getPreviewService().screenshot(session.subject, previewId);
    return new Response(new Uint8Array(image.buffer), {
      headers: {
        'content-type': image.contentType,
        'cache-control': 'no-store, max-age=0',
        'x-content-type-options': 'nosniff',
        'x-request-id': id,
      },
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
