import { getVigilService } from '@/lib/modules/vigil';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { z } from 'zod';

import { enforceVigilRateLimit, requireVigilOwner, vigilErrorResponse } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const empty = z.object({}).strict();

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    enforceVigilRateLimit(request);
    const session = await requireVigilOwner();
    await readJsonBody(request, empty);
    const result = await getVigilService().runScan(session.subject);
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    return vigilErrorResponse(error, id, '/api/vigil/scan');
  }
}
