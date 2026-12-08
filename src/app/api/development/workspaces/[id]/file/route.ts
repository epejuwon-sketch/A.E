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

const replaceSchema = z.object({
  path: z.string().min(1).max(512),
  content: z.string().max(5_000_000),
  expectedHash: z.string().length(64).nullable().optional(),
});

const editSchema = z.object({
  path: z.string().min(1).max(512),
  oldText: z.string().min(1).max(200_000),
  newText: z.string().max(5_000_000),
  replaceAll: z.boolean().optional().default(false),
  expectedHash: z.string().length(64).nullable().optional(),
});

const renameSchema = z.object({
  operation: z.enum(['rename', 'copy']),
  path: z.string().min(1).max(512),
  newPath: z.string().min(1).max(512),
  expectedHash: z.string().length(64).nullable().optional(),
});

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
    const result = await getDevelopmentService().readFile(session.subject, workspaceId, path);
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function PUT(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: workspaceId } = await context.params;
    const payload = await readJsonBody(request, replaceSchema, FILE_BODY_BYTES);
    const file = await getDevelopmentService().replaceFile(session.subject, workspaceId, payload);
    return noStoreJson({ file, requestId: id });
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
    const payload = await readJsonBody(request, editSchema, FILE_BODY_BYTES);
    const file = await getDevelopmentService().editFile(session.subject, workspaceId, payload);
    return noStoreJson({ file, requestId: id });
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
    const payload = await readJsonBody(request, renameSchema, FILE_BODY_BYTES);
    const service = getDevelopmentService();
    const file =
      payload.operation === 'copy'
        ? await service.copyFile(session.subject, workspaceId, payload)
        : await service.renameFile(session.subject, workspaceId, payload);
    return noStoreJson({ file, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
