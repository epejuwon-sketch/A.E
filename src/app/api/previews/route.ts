import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getPreviewService } from '@/lib/modules/development/preview';
import { getServiceManager } from '@/lib/modules/development/services/manager';
import { PREVIEW_STATES } from '@/lib/modules/development/preview/types';
import { publicPreview } from '@/lib/modules/development/preview/view';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const createSchema = z.object({
  workspaceId: z.uuid(),
  outputDir: z.enum(['', 'dist', 'build', 'out', 'public']).optional(),
  expiresMinutes: z.number().int().min(5).max(1_440).optional(),
  idempotencyKey: z.string().min(8).max(128).optional(),
  build: z.boolean().optional().default(false),
  serviceId: z.uuid().optional(),
});

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const workspaceId = url.searchParams.get('workspaceId');
    const state = url.searchParams.get('state');
    if (state && !(PREVIEW_STATES as readonly string[]).includes(state)) {
      return noStoreJson(
        { error: { code: 'validation_error', message: 'Unknown preview state.' }, requestId: id },
        { status: 422 },
      );
    }
    const requestedLimit = Number(url.searchParams.get('limit') ?? 30);
    const limit = Number.isFinite(requestedLimit) ? Math.min(100, Math.max(1, requestedLimit)) : 30;
    const result = await getPreviewService().list(session.subject, {
      workspaceId: workspaceId || null,
      state: (state as (typeof PREVIEW_STATES)[number] | null) ?? null,
      limit,
    });
    return noStoreJson({
      items: result.items.map(publicPreview),
      total: result.total,
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('preview.list_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readJsonBody(request, createSchema);
    if (payload.build) {
      return noStoreJson(
        {
          error: {
            code: 'forbidden',
            message:
              'Project builds must run through an approved development.preview.build plan task. This route only starts previews for existing static output.',
          },
          requestId: id,
        },
        { status: 403 },
      );
    }
    let serviceSocketPath: string | null = null;
    if (payload.serviceId) {
      const attached = await getServiceManager().serviceForPreview(
        session.subject,
        payload.workspaceId,
        payload.serviceId,
      );
      serviceSocketPath = attached.socketPath;
    }
    const result = await getPreviewService().create(session.subject, {
      workspaceId: payload.workspaceId,
      outputDir: payload.outputDir ?? null,
      expiresMinutes: payload.expiresMinutes ?? null,
      idempotencyKey: payload.idempotencyKey ?? null,
      build: false,
      serviceId: payload.serviceId ?? null,
      serviceSocketPath,
    });
    logger.info('preview.created', {
      requestId: id,
      previewId: result.preview.id,
      workspaceId: result.preview.workspaceId,
    });
    return noStoreJson(
      { preview: publicPreview(result.preview), previewUrl: result.previewUrl, requestId: id },
      { status: 201 },
    );
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('preview.create_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
