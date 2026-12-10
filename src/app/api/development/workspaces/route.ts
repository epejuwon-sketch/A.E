import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getDevelopmentService } from '@/lib/modules/development/workspace/service';
import { PROJECT_TYPES } from '@/lib/modules/development/types';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).optional().default(''),
  projectType: z.enum(PROJECT_TYPES),
});

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const requested = Number(url.searchParams.get('limit') ?? 20);
    const limit = Number.isFinite(requested) ? Math.min(50, Math.max(1, requested)) : 20;
    const workspaces = await getDevelopmentService().listWorkspaces(session.subject, { limit });
    return noStoreJson({ ...workspaces, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('development.workspaces_list_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readJsonBody(request, createSchema);
    const workspace = await getDevelopmentService().createWorkspace(session.subject, payload);
    logger.info('development.workspace.created', { requestId: id, workspaceId: workspace.id });
    return noStoreJson({ workspace, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500)
      logger.error('development.workspace_create_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
