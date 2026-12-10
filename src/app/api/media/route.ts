import { z } from 'zod';

import { getMultimodalService } from '@/lib/modules/multimodal';
import { ValidationError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { multimodalErrorResponse, requireMultimodalOwnerRead } from '../multimodal/guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
  kind: z.enum(['image', 'audio', 'video', 'document', 'model']).optional(),
  origin: z.enum(['upload', 'generated', 'edited', 'audio_output']).optional(),
  query: z.string().trim().max(120).optional(),
});

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireMultimodalOwnerRead();
    const url = new URL(request.url);
    const raw = Object.fromEntries(
      [...url.searchParams.entries()].filter(([, value]) => value.trim().length > 0),
    );
    const parsed = querySchema.safeParse(raw);
    if (!parsed.success) throw new ValidationError('The media query is invalid.');
    const result = getMultimodalService().listMedia(session.subject, parsed.data);
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    return multimodalErrorResponse(error, id, 'media.list');
  }
}
