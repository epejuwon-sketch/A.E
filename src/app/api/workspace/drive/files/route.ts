import { requireSession } from '@/lib/identity/request-session';
import { requireGoogleOwner } from '@/lib/modules/google';
import { getWorkspaceService } from '@/lib/modules/google-workspace';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const url = new URL(request.url);
    const text = (name: string, max: number): string | undefined => {
      const value = url.searchParams.get(name)?.trim();
      return value && value.length <= max ? value : undefined;
    };
    const pageSize = Math.min(
      100,
      Math.max(1, Number(url.searchParams.get('pageSize') ?? 20) || 20),
    );
    const result = await getWorkspaceService().searchDrive(session.subject, {
      ...(text('query', 1_000) ? { query: text('query', 1_000) } : {}),
      ...(text('nameContains', 300) ? { nameContains: text('nameContains', 300) } : {}),
      ...(text('mimeType', 200) ? { mimeType: text('mimeType', 200) } : {}),
      ...(text('folderId', 300) ? { folderId: text('folderId', 300) } : {}),
      ...(text('fullText', 300) ? { fullText: text('fullText', 300) } : {}),
      ...(text('pageToken', 1_000) ? { pageToken: text('pageToken', 1_000) } : {}),
      pageSize,
    });
    return noStoreJson({ result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
