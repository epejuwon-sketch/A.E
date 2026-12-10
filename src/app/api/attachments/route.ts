import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getAttachmentRepository, toAttachmentSummary } from '@/lib/modules/attachments';
import { getServerEnv } from '@/lib/platform/env';
import { ValidationError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';
import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';
import { waterflow } from '@/lib/modules/waterflow/bus';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const querySchema = z.object({
  conversationId: z.uuid(),
});

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const parsed = querySchema.safeParse({
      conversationId: url.searchParams.get('conversationId'),
    });
    if (!parsed.success) throw new ValidationError('A conversation id is required.');
    const items = await getAttachmentRepository().list(session.subject, parsed.data.conversationId);
    return noStoreJson({ items, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('attachment.list_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const env = getServerEnv();
    const declaredLength = request.headers.get('content-length');
    if (!declaredLength) {
      throw new ValidationError('Uploads require a Content-Length header.');
    }
    const length = Number(declaredLength);
    if (!Number.isSafeInteger(length) || length <= 0) {
      throw new ValidationError('The upload length is invalid.');
    }
    const uploadLimit = Math.max(
      env.A_E_ATTACHMENT_MAX_DOCUMENT_BYTES,
      env.A_E_ATTACHMENT_MAX_VIDEO_BYTES,
      env.A_E_ATTACHMENT_MAX_MODEL_BYTES,
    );
    if (length > uploadLimit + 1_000_000) {
      throw new ValidationError('The upload exceeds the configured attachment limit.');
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new ValidationError('The upload form could not be read.');
    }
    const conversationId = form.get('conversationId');
    const file = form.get('file');
    if (typeof conversationId !== 'string' || !z.uuid().safeParse(conversationId).success) {
      throw new ValidationError('A valid conversation id is required.');
    }
    if (!(file instanceof File)) throw new ValidationError('Choose a file to upload.');
    if (file.size === 0) throw new ValidationError('The selected file is empty.');
    if (file.size > uploadLimit) {
      throw new ValidationError('The selected file exceeds the configured attachment limit.');
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const record = await getAttachmentRepository().create({
      ownerId: session.subject,
      conversationId,
      name: file.name || 'attachment',
      mimeType: file.type || 'application/octet-stream',
      bytes,
    });
    void waterflow.publish(
      createEnvelope(WATERFLOW_TOPICS.multimodalAttachmentUploaded, 'attachments.api', {
        attachmentId: record.id,
        conversationId,
        kind: record.kind,
        mimeType: record.mimeType,
        sizeBytes: record.sizeBytes,
        sha256: record.sha256,
      }),
    );
    if (record.kind === 'document' && record.extractionState === 'extracted') {
      void waterflow.publish(
        createEnvelope(WATERFLOW_TOPICS.multimodalDocumentExtractionCompleted, 'attachments.api', {
          attachmentId: record.id,
          conversationId,
          chars: record.extractedText?.length ?? 0,
        }),
      );
    }
    if (record.kind === 'audio') {
      void waterflow.publish(
        createEnvelope(WATERFLOW_TOPICS.multimodalAudioRecordingCompleted, 'attachments.api', {
          attachmentId: record.id,
          conversationId,
          mimeType: record.mimeType,
          sizeBytes: record.sizeBytes,
        }),
      );
    }
    logger.info('attachment.created', {
      requestId: id,
      attachmentId: record.id,
      conversationId,
      kind: record.kind,
      mimeType: record.mimeType,
      sizeBytes: record.sizeBytes,
    });
    return noStoreJson({ attachment: toAttachmentSummary(record), requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    void waterflow.publish(
      createEnvelope(WATERFLOW_TOPICS.multimodalAttachmentRejected, 'attachments.api', {
        requestId: id,
        code: body.error.code,
        status,
      }),
    );
    if (status >= 500) logger.error('attachment.create_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
