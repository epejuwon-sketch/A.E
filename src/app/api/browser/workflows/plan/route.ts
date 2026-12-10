import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getBrowserService } from '@/lib/modules/browser/service';
import { planBrowserWorkflow } from '@/lib/modules/browser/planner';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({
  sessionId: z.uuid(),
  request: z.string().trim().min(3).max(1_000),
});

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readJsonBody(request, schema);
    const browser = getBrowserService();
    const record = await browser.getSession(session.subject, payload.sessionId);
    let page = null;
    try {
      page = (await browser.inspect(session.subject, payload.sessionId)).page;
    } catch {
      // Planning can proceed without a page inspection; the proposal should navigate first.
    }
    const proposal = await planBrowserWorkflow({
      request: payload.request,
      session: record,
      page,
    });
    return noStoreJson({ proposal, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('browser.workflow_plan_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
