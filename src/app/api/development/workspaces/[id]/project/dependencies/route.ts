import { requireSession } from '@/lib/identity/request-session';
import { getProjectService } from '@/lib/modules/development/projects/service';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: workspaceId } = await context.params;
    const projectPath = new URL(request.url).searchParams.get('projectPath');
    const plan = await getProjectService().planDependencies(
      session.subject,
      workspaceId,
      projectPath,
    );
    return noStoreJson({ plan, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('development.dependency_plan_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
