import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { analyseAttachment, getAttachmentRepository } from '@/lib/modules/attachments';
import { getBrowserService } from '@/lib/modules/browser/service';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({
  conversationId: z.uuid(),
  request: z.string().trim().max(2_000).optional(),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: sessionId } = await context.params;
    const payload = await readJsonBody(request, schema);
    const browser = getBrowserService();
    const evidence = await browser.screenshot(session.subject, sessionId);
    const image = await browser.readEvidence(session.subject, evidence.path);
    const attachment = await getAttachmentRepository().create({
      ownerId: session.subject,
      conversationId: payload.conversationId,
      name: `browser-${sessionId.slice(0, 8)}-${Date.now()}.png`,
      mimeType: 'image/png',
      bytes: new Uint8Array(image.buffer),
    });
    const analysis = await analyseAttachment({
      ownerId: session.subject,
      attachmentId: attachment.id,
      mode: 'analyse',
      request: payload.request,
    });
    logger.info('browser.screenshot_analysed', {
      requestId: id,
      sessionId,
      attachmentId: attachment.id,
      model: analysis.model,
    });
    return noStoreJson(
      { evidence, attachment: analysis.attachment, analysis, requestId: id },
      { status: 201 },
    );
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('browser.screenshot_analysis_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
