import { z } from 'zod';

import { getVideoService } from '@/lib/modules/video';
import { videoProjectCreateSchema } from '@/lib/modules/video/schema';
import { ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireVideoOwner, requireVideoOwnerRead, videoErrorResponse } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const listSchema = z.object({
  query: z.string().trim().max(120).optional(),
  status: z.enum(['active', 'archived', 'all']).optional(),
  sort: z.enum(['updated', 'created', 'name']).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireVideoOwnerRead();
    const url = new URL(request.url);
    const raw = Object.fromEntries(
      [...url.searchParams.entries()].filter(([, value]) => value.trim().length > 0),
    );
    const parsed = listSchema.safeParse(raw);
    if (!parsed.success) throw new ValidationError('The video project query is invalid.');
    const projects = getVideoService().listProjects(session.subject, parsed.data);
    return noStoreJson({ ...projects, requestId: id });
  } catch (error) {
    return videoErrorResponse(error, id, 'video.projects.list');
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireVideoOwner();
    const payload = await readJsonBody(request, videoProjectCreateSchema);
    const project = await getVideoService().createProject(session.subject, payload);
    return noStoreJson({ project, requestId: id }, { status: 201 });
  } catch (error) {
    return videoErrorResponse(error, id, 'video.projects.create');
  }
}
