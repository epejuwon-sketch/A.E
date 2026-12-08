import { requireSession } from '@/lib/identity/request-session';
import { getDevelopmentService } from '@/lib/modules/development/workspace/service';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const { id: processId } = await context.params;
    const process = await getDevelopmentService().inspectProcess(session.subject, processId);
    if (!process) {
      return noStoreJson(
        { error: { code: 'not_found', message: 'Process not found.' }, requestId: id },
        { status: 404 },
      );
    }
    return noStoreJson({ process, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
