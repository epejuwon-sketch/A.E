import { requireSession } from '@/lib/identity/request-session';
import { requireGoogleOwner } from '@/lib/modules/google';
import { getWorkspaceService } from '@/lib/modules/google-workspace';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const { id: formId } = await context.params;
    const url = new URL(request.url);
    const summarize = url.searchParams.get('summarize') === 'true';
    const pageSize = Math.min(
      200,
      Math.max(1, Number(url.searchParams.get('pageSize') ?? 50) || 50),
    );
    const pageToken = url.searchParams.get('pageToken')?.trim();
    const service = getWorkspaceService();
    if (summarize) {
      return noStoreJson({
        summary: await service.summarizeForm(session.subject, formId),
        requestId: id,
      });
    }
    return noStoreJson({
      responses: await service.formResponses(session.subject, formId, {
        pageSize,
        ...(pageToken ? { pageToken } : {}),
      }),
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
