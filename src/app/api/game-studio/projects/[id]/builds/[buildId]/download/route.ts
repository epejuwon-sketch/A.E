import { getGameService } from '@/lib/modules/game';
import { NotFoundError } from '@/lib/platform/errors';
import { requestId } from '@/lib/platform/http';

import { gameErrorResponse, requireGameOwnerRead } from '../../../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface Params {
  params: Promise<{ id: string; buildId: string }>;
}

export async function GET(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    const session = await requireGameOwnerRead();
    const { id: projectId, buildId } = await params;
    const output = getGameService().buildDownload(session.subject, projectId, buildId);
    if (!output) throw new NotFoundError('A completed game build was not found.');
    return new Response(output.html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Disposition': `attachment; filename="ae-game-${buildId}.html"`,
        'Content-Length': String(Buffer.byteLength(output.html)),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Request-Id': id,
      },
    });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.builds.download');
  }
}
