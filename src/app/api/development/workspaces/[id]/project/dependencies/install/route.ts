import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getProjectService } from '@/lib/modules/development/projects/service';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({
  planId: z.uuid().optional(),
  confirm: z.literal(true),
  projectPath: z.string().min(1).max(200).optional(),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: workspaceId } = await context.params;
    const payload = await readJsonBody(request, schema);
    const result = await getProjectService().installDependencies(session.subject, workspaceId, {
      planId: payload.planId ?? null,
      confirm: true,
      projectPath: payload.projectPath ?? null,
    });
    logger.info('development.dependency_install_finished', {
      requestId: id,
      workspaceId,
      status: result.status,
    });
    return noStoreJson({ install: result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500)
      logger.error('development.dependency_install_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
