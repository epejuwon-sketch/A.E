import { getVigilService } from '@/lib/modules/vigil';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { z } from 'zod';

import { enforceVigilRateLimit, requireVigilOwner, vigilErrorResponse } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const empty = z.object({}).strict();

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    enforceVigilRateLimit(request);
    const session = await requireVigilOwner();
    const dependencies = await getVigilService().dependencies(session.subject);
    return noStoreJson({ ...dependencies, requestId: id });
  } catch (error) {
    return vigilErrorResponse(error, id, '/api/vigil/dependencies');
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    enforceVigilRateLimit(request);
    const session = await requireVigilOwner();
    await readJsonBody(request, empty);
    const scan = await getVigilService().scanDependencies(session.subject);
    return noStoreJson(
      { scan, requestId: id },
      { status: scan.status === 'completed' ? 201 : 200 },
    );
  } catch (error) {
    return vigilErrorResponse(error, id, '/api/vigil/dependencies');
  }
}
