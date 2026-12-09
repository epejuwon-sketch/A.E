import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import {
  getMemoryRepository,
  getMemoryService,
  MEMORY_CATEGORIES,
  MEMORY_DETAIL_CATEGORIES,
} from '@/lib/modules/memory';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const categorySchema = z.enum(MEMORY_CATEGORIES);
const detailSchema = z.enum(MEMORY_DETAIL_CATEGORIES);
const createSchema = z.object({
  category: categorySchema,
  categoryDetail: detailSchema.nullable().optional(),
  title: z.string().trim().min(1).max(120).optional(),
  content: z.string().trim().min(1).max(4_000),
  attributes: z.record(z.string(), z.unknown()).optional(),
  provenance: z.string().trim().max(500).optional(),
  confidence: z.number().min(0).max(1).optional(),
  importance: z.number().min(0).max(1).optional(),
  sourceReliability: z.number().min(0).max(1).optional(),
  verificationState: z.enum(['explicit', 'inferred', 'unverified', 'corrected']).optional(),
  retention: z.enum(['durable', 'until', 'ephemeral']).optional(),
  expiresAt: z.iso.datetime().nullable().optional(),
});

function parseCategory(value: string | null) {
  if (!value) return undefined;
  const parsed = categorySchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const category = parseCategory(url.searchParams.get('category'));
    const detailParam = url.searchParams.get('detail');
    const detail = detailParam ? detailSchema.safeParse(detailParam) : null;
    const query = url.searchParams.get('q')?.trim() ?? '';
    const includePending = url.searchParams.get('pending') === '1';
    const includeArchived = url.searchParams.get('archived') === '1';
    const project = url.searchParams.get('project')?.trim() || undefined;
    const statusParam = url.searchParams.get('status');
    const status =
      statusParam === 'approved' || statusParam === 'pending' || statusParam === 'rejected'
        ? statusParam
        : undefined;
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') ?? 50) || 50));
    const filters = {
      categories: category ? [category] : undefined,
      categoryDetail: detail?.success ? detail.data : undefined,
      includePending,
      includeArchived,
      project,
      status,
      limit,
    } as const;
    const result = query
      ? await getMemoryRepository().search(session.subject, query, filters)
      : await getMemoryRepository().list(session.subject, filters);
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('memory.list_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readJsonBody(request, createSchema);
    const result = await getMemoryService().create(session.subject, {
      ...payload,
      sourceType: 'manual',
      provenance: payload.provenance ?? 'Owner-created in Memory settings',
      approvalState: 'approved',
    });
    return noStoreJson({ ...result, requestId: id }, { status: result.deduplicated ? 200 : 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('memory.create_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
