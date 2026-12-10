import { requireSession } from '@/lib/identity/request-session';
import { getPreviewService } from '@/lib/modules/development/preview';
import { publicPreview } from '@/lib/modules/development/preview/view';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';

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
    const { id: previewId } = await context.params;
    const service = getPreviewService();
    const result = await service.verify(session.subject, previewId);
    return noStoreJson({
      preview: publicPreview(result.preview),
      healthChecks: result.healthChecks,
      verification: result.verification,
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
