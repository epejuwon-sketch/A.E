import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { analyseAttachment } from '@/lib/modules/attachments';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';
import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';
import { waterflow } from '@/lib/modules/waterflow/bus';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({
  mode: z.enum(['transcribe', 'analyse']).default('analyse'),
  request: z.string().trim().max(2_000).optional(),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  let mode: 'analyse' | 'transcribe' = 'analyse';
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: attachmentId } = await context.params;
    const payload = await readJsonBody(request, schema);
    mode = payload.mode;
    void waterflow.publish(
      createEnvelope(
        payload.mode === 'transcribe'
          ? WATERFLOW_TOPICS.multimodalAudioTranscriptionStarted
          : WATERFLOW_TOPICS.multimodalImageAnalysisStarted,
        'attachments.analysis',
        { attachmentId, mode: payload.mode },
      ),
    );
    const result = await analyseAttachment({
      ownerId: session.subject,
      attachmentId,
      mode: payload.mode,
      request: payload.request,
    });
    void waterflow.publish(
      createEnvelope(
        payload.mode === 'transcribe'
          ? WATERFLOW_TOPICS.multimodalAudioTranscriptionCompleted
          : WATERFLOW_TOPICS.multimodalImageAnalysisCompleted,
        'attachments.analysis',
        { attachmentId, mode: payload.mode, model: result.model, chars: result.text.length },
      ),
    );
    logger.info('attachment.analysed', {
      requestId: id,
      attachmentId,
      mode: payload.mode,
      model: result.model,
      chars: result.text.length,
    });
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('attachment.analysis_failed', { requestId: id, error });
    void waterflow.publish(
      createEnvelope(
        mode === 'transcribe'
          ? WATERFLOW_TOPICS.multimodalAudioProcessingFailed
          : WATERFLOW_TOPICS.multimodalImageAnalysisFailed,
        'attachments.analysis',
        { requestId: id, code: body.error.code },
      ),
    );
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
