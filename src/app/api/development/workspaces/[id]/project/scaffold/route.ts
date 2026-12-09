import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getProjectService } from '@/lib/modules/development/projects/service';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({
  templateId: z.string().min(1).max(80),
  taskId: z.uuid().optional(),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: workspaceId } = await context.params;
    const payload = await readJsonBody(request, schema);
    const result = await getProjectService().scaffold(
      session.subject,
      workspaceId,
      payload.templateId,
      payload.taskId ?? null,
    );
    logger.info('development.project_scaffolded', {
      requestId: id,
      workspaceId,
      templateId: payload.templateId,
    });
    return noStoreJson({ ...result, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('development.scaffold_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
