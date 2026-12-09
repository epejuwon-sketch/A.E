import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getProjectService } from '@/lib/modules/development/projects/service';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({
  processId: z.uuid().optional(),
  serviceId: z.uuid().optional(),
  analyze: z.boolean().optional().default(false),
});

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const { id: workspaceId } = await context.params;
    const reports = await getProjectService().listDebugReports(session.subject, workspaceId);
    return noStoreJson({ reports, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('development.debug_list_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: workspaceId } = await context.params;
    const payload = await readJsonBody(request, schema);
    const report = await getProjectService().diagnose(session.subject, workspaceId, {
      processId: payload.processId ?? null,
      serviceId: payload.serviceId ?? null,
      analyze: payload.analyze,
    });
    return noStoreJson({ report, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('development.debug_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
