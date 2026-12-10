import { requireSession } from '@/lib/identity/request-session';
import { getDevelopmentService } from '@/lib/modules/development/workspace/service';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';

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
    const workspace = await getDevelopmentService().getWorkspace(session.subject, workspaceId);
    if (!workspace) {
      return noStoreJson(
        {
          error: { code: 'not_found', message: 'Development workspace not found.' },
          requestId: id,
        },
        { status: 404 },
      );
    }
    return noStoreJson({ workspace, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: workspaceId } = await context.params;
    const workspace = await getDevelopmentService().closeWorkspace(session.subject, workspaceId);
    return noStoreJson({ workspace, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
