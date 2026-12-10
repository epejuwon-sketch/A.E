import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getDevelopmentService } from '@/lib/modules/development/workspace/service';
import { toPublicError } from '@/lib/platform/errors';
import {
  assertSameOrigin,
  noStoreJson,
  readOptionalJsonBody,
  requestId,
} from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string; revisionId: string }>;
}

const restoreSchema = z.object({
  expectedHash: z.string().length(64).nullable().optional(),
});

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: workspaceId, revisionId } = await context.params;
    const payload = await readOptionalJsonBody(request, restoreSchema);
    const file = await getDevelopmentService().restoreRevision(
      session.subject,
      workspaceId,
      revisionId,
      payload?.expectedHash ?? null,
    );
    return noStoreJson({ file, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
