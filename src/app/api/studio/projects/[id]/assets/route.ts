import { z } from 'zod';

import { getStudioService } from '@/lib/modules/studio';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireStudioOwner, studioErrorResponse } from '../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const linkSchema = z.object({ attachmentId: z.uuid() }).strict();

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireStudioOwner();
    const { id: projectId } = await context.params;
    const payload = await readJsonBody(request, linkSchema);
    const asset = getStudioService().linkProjectAsset(
      session.subject,
      projectId,
      payload.attachmentId,
    );
    return noStoreJson({ asset, requestId: id }, { status: 201 });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.assets.link');
  }
}
