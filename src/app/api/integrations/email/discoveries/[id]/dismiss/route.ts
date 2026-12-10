import { requireSession } from '@/lib/identity/request-session';
import { getEmailIntelligenceService, requireEmailOwner } from '@/lib/modules/email-intelligence';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireEmailOwner(session.subject);
    const { id: discoveryId } = await context.params;
    const discovery = await getEmailIntelligenceService().dismissDiscovery(
      session.subject,
      discoveryId,
    );
    return noStoreJson({ discovery, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('email.discovery.dismiss_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
