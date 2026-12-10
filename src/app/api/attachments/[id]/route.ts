import { requireSession } from '@/lib/identity/request-session';
import { getAttachmentRepository } from '@/lib/modules/attachments';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

function safeFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'attachment';
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const { id: attachmentId } = await context.params;
    const content = await getAttachmentRepository().read(session.subject, attachmentId);
    const total = content.bytes.length;
    const range = request.headers.get('range');
    const headers = new Headers({
      'content-type': content.contentType,
      'content-disposition': `inline; filename="${safeFilename(content.record.name)}"`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "sandbox; default-src 'none'",
      'accept-ranges': 'bytes',
    });

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match) {
        const start = match[1] ? Number(match[1]) : 0;
        const end = match[2] ? Number(match[2]) : total - 1;
        if (Number.isFinite(start) && Number.isFinite(end) && start <= end && start < total) {
          const boundedEnd = Math.min(end, total - 1);
          const slice = content.bytes.subarray(start, boundedEnd + 1);
          headers.set('content-range', `bytes ${start}-${boundedEnd}/${total}`);
          headers.set('content-length', String(slice.length));
          return new Response(new Uint8Array(slice), { status: 206, headers });
        }
        headers.set('content-range', `bytes */${total}`);
        return new Response(null, { status: 416, headers });
      }
    }

    headers.set('content-length', String(total));
    return new Response(new Uint8Array(content.bytes), { status: 200, headers });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('attachment.read_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: attachmentId } = await context.params;
    const removed = await getAttachmentRepository().remove(session.subject, attachmentId);
    if (!removed) {
      return noStoreJson(
        { error: { code: 'not_found', message: 'Attachment not found.' }, requestId: id },
        { status: 404 },
      );
    }
    return noStoreJson({ deleted: true, attachmentId, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('attachment.delete_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
