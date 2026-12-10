import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getDevelopmentService } from '@/lib/modules/development/workspace/service';
import { toPublicError } from '@/lib/platform/errors';
import {
  assertSameOrigin,
  FILE_BODY_BYTES,
  noStoreJson,
  readJsonBody,
  requestId,
} from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const createSchema = z.object({
  path: z.string().min(1).max(512),
  kind: z.enum(['file', 'directory']).default('file'),
  content: z.string().max(5_000_000).optional().default(''),
});

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const { id: workspaceId } = await context.params;
    const files = await getDevelopmentService().listFiles(session.subject, workspaceId);
    return noStoreJson({ files, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: workspaceId } = await context.params;
    const payload = await readJsonBody(request, createSchema, FILE_BODY_BYTES);
    const service = getDevelopmentService();
    const file =
      payload.kind === 'directory'
        ? await service.createDirectory(session.subject, workspaceId, payload.path)
        : await service.createFile(session.subject, workspaceId, {
            path: payload.path,
            content: payload.content,
          });
    return noStoreJson({ file, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
