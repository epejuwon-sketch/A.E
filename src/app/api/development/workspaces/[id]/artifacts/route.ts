import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getDevelopmentService } from '@/lib/modules/development/workspace/service';
import { ARTIFACT_TYPES } from '@/lib/modules/development/types';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const registerSchema = z.object({
  path: z.string().min(1).max(512),
  artifactType: z.enum(ARTIFACT_TYPES).default('source'),
});

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const { id: workspaceId } = await context.params;
    const artifacts = await getDevelopmentService().listArtifacts(session.subject, workspaceId);
    return noStoreJson({ artifacts, requestId: id });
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
    const payload = await readJsonBody(request, registerSchema);
    const artifact = await getDevelopmentService().registerArtifact(
      session.subject,
      workspaceId,
      payload,
    );
    return noStoreJson({ artifact, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
