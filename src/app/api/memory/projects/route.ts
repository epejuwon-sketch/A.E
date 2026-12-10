import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getMemoryService } from '@/lib/modules/memory';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({
  project: z.string().trim().min(1).max(120),
  status: z.string().trim().min(1).max(1_000),
  repository: z.string().trim().max(300).optional(),
  branch: z.string().trim().max(200).optional(),
  milestone: z.string().trim().max(200).optional(),
  commit: z.string().trim().max(120).optional(),
  verified: z.boolean().default(false),
  source: z.string().trim().max(500).optional(),
});

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readJsonBody(request, schema);
    const result = await getMemoryService().recordProjectStatus(session.subject, payload);
    return noStoreJson({ ...result, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('memory.project_status_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const project = new URL(request.url).searchParams.get('project')?.trim() ?? '';
    const result = await getMemoryService().list(session.subject, {
      categories: ['project'],
      project: project || undefined,
      limit: 100,
    });
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('memory.projects_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
