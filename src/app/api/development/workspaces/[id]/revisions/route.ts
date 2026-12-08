import { requireSession } from '@/lib/identity/request-session';
import { getDevelopmentService } from '@/lib/modules/development/workspace/service';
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
    const { id: workspaceId } = await context.params;
    const path = new URL(request.url).searchParams.get('path');
    if (!path) {
      return noStoreJson(
        { error: { code: 'validation_error', message: 'A file path is required.' }, requestId: id },
        { status: 422 },
      );
    }
    const revisions = await getDevelopmentService().listRevisions(
      session.subject,
      workspaceId,
      path,
    );
    return noStoreJson({ revisions, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
