import { getGameService } from '@/lib/modules/game';
import { requestId } from '@/lib/platform/http';

import { gameErrorResponse, requireGameOwnerRead } from '../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    const session = await requireGameOwnerRead();
    const { id: projectId } = await params;
    const html = await getGameService().previewHtml(session.subject, projectId);
    return new Response(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'SAMEORIGIN',
        'Referrer-Policy': 'no-referrer',
        'X-Request-Id': id,
      },
    });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.preview');
  }
}
