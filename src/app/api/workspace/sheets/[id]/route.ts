import { requireSession } from '@/lib/identity/request-session';
import { requireGoogleOwner } from '@/lib/modules/google';
import { getWorkspaceService } from '@/lib/modules/google-workspace';
import { toPublicError, ValidationError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const { id: spreadsheetId } = await context.params;
    const url = new URL(request.url);
    const range = url.searchParams.get('range')?.trim();
    const analyze = url.searchParams.get('analyze') === 'true';
    if (range && range.length > 200) throw new ValidationError('The sheet range is too long.');
    const service = getWorkspaceService();
    const metadata = await service.getSheet(session.subject, spreadsheetId);
    const values = range
      ? await service.readSheetValues(session.subject, spreadsheetId, range)
      : null;
    const analysis =
      analyze && range ? await service.analyzeSheet(session.subject, spreadsheetId, range) : null;
    return noStoreJson({ metadata, values, analysis, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
