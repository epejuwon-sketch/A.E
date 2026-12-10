import { requireBusinessOperationsSession } from '@/app/api/business-operations/http';
import { getGrowthOperationsService } from '@/lib/modules/growth-operations';
import { NotFoundError, RateLimitError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';
import { createRateLimiter } from '@/lib/platform/rate-limit';

import {
  externalBackfillCreate,
  externalConnectionCreate,
  externalFindingsDetect,
  externalRecommendationConvert,
  externalRecommendationCreate,
  externalSchedule,
  externalSync,
} from '../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const configuredLimit = Number.parseInt(process.env.A_E_GROWTH_INTEGRATIONS_RATE_LIMIT ?? '', 10);
const limiter = createRateLimiter({
  limit: Number.isFinite(configuredLimit) && configuredLimit > 0 ? configuredLimit : 30,
  windowMs: 60_000,
});

async function session(write = false): Promise<string> {
  const ownerId = await requireBusinessOperationsSession();
  if (write) {
    const decision = limiter.check(`growth-integrations:${ownerId}`);
    if (!decision.allowed)
      throw new RateLimitError(Math.max(1, Math.ceil(decision.retryAfterMs / 1_000)));
  }
  return ownerId;
}

function failure(error: unknown, id: string, operation: string): Response {
  const { status, body } = toPublicError(error);
  if (status >= 500)
    logger.error(`growth_integrations.${operation}.failed`, { requestId: id, error });
  else
    logger.warn(`growth_integrations.${operation}.rejected`, {
      requestId: id,
      code: body.error.code,
    });
  return noStoreJson({ ...body, requestId: id }, { status });
}

function org(url: URL): string {
  const value = url.searchParams.get('organisationId');
  if (!value) throw new NotFoundError('An organisation id is required.');
  return value;
}

function segment(path: string[], index: number): string {
  const value = path[index];
  if (!value) throw new NotFoundError('Growth integration route not found.');
  return value;
}

export async function GET(request: Request, context: { params: Promise<{ path?: string[] }> }) {
  const id = requestId(request);
  try {
    const ownerId = await session();
    const path = (await context.params).path ?? [];
    const url = new URL(request.url);
    const service = getGrowthOperationsService();
    const key = path.join('/');
    if (key === '' || key === 'sources')
      return noStoreJson({
        sources: await service.externalSources(ownerId, org(url)),
        requestId: id,
      });
    if (key === 'analytics')
      return noStoreJson({
        external: await service.externalAnalytics(ownerId, org(url)),
        requestId: id,
      });
    if (path[0] === 'connections' && path.length === 3 && path[2] === 'runs')
      return noStoreJson({
        runs: await service.externalSyncRuns(ownerId, segment(path, 1), 50),
        requestId: id,
      });
    if (key === 'schedules')
      return noStoreJson({
        schedules: await service.externalSchedules(ownerId, org(url)),
        requestId: id,
      });
    if (key === 'backfills')
      return noStoreJson({
        backfills: await service.externalBackfills(ownerId, org(url)),
        requestId: id,
      });
    if (path[0] === 'backfills' && path.length === 2)
      return noStoreJson({
        backfill: await service.externalBackfill(ownerId, segment(path, 1)),
        requestId: id,
      });
    if (key === 'findings')
      return noStoreJson({
        findings: await service.externalFindings(ownerId, org(url)),
        requestId: id,
      });
    if (key === 'recommendations')
      return noStoreJson({
        recommendations: await service.externalRecommendations(ownerId, org(url)),
        requestId: id,
      });
    throw new NotFoundError('Growth integration route not found.');
  } catch (error) {
    return failure(error, id, 'read');
  }
}

export async function POST(request: Request, context: { params: Promise<{ path?: string[] }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await session(true);
    const path = (await context.params).path ?? [];
    const service = getGrowthOperationsService();
    if (path.length === 1 && path[0] === 'connections') {
      const body = await readJsonBody(request, externalConnectionCreate);
      return noStoreJson(
        {
          connection: await service.connectExternalSource(ownerId, body.organisationId, {
            provider: body.provider,
            propertyRef: body.propertyRef,
          }),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (path[0] === 'connections' && path.length === 3 && path[2] === 'verify')
      return noStoreJson({
        verification: await service.verifyExternalSource(ownerId, segment(path, 1)),
        requestId: id,
      });
    if (path[0] === 'connections' && path.length === 3 && path[2] === 'sync') {
      const body = await readJsonBody(request, externalSync);
      const run = await service.syncExternalSource(ownerId, segment(path, 1), body);
      return noStoreJson({ run, requestId: id }, { status: run.status === 'failed' ? 502 : 202 });
    }
    if (path[0] === 'connections' && path.length === 3 && path[2] === 'schedule') {
      const body = await readJsonBody(request, externalSchedule);
      return noStoreJson({
        schedule: await service.upsertExternalSchedule(ownerId, segment(path, 1), body),
        requestId: id,
      });
    }
    if (
      path[0] === 'connections' &&
      path.length === 4 &&
      path[2] === 'schedule' &&
      path[3] === 'pause'
    )
      return noStoreJson({
        schedule: await service.pauseExternalSchedule(ownerId, segment(path, 1)),
        requestId: id,
      });
    if (
      path[0] === 'connections' &&
      path.length === 4 &&
      path[2] === 'schedule' &&
      path[3] === 'resume'
    )
      return noStoreJson({
        schedule: await service.resumeExternalSchedule(ownerId, segment(path, 1)),
        requestId: id,
      });
    if (path[0] === 'connections' && path.length === 3 && path[2] === 'backfills') {
      const body = await readJsonBody(request, externalBackfillCreate);
      return noStoreJson(
        {
          backfill: await service.startExternalBackfill(ownerId, segment(path, 1), body),
          requestId: id,
        },
        { status: 202 },
      );
    }
    if (
      path[0] === 'connections' &&
      path.length === 5 &&
      path[2] === 'backfills' &&
      path[4] === 'pause'
    )
      return noStoreJson({
        backfill: await service.pauseExternalBackfill(ownerId, segment(path, 3)),
        requestId: id,
      });
    if (
      path[0] === 'connections' &&
      path.length === 5 &&
      path[2] === 'backfills' &&
      path[4] === 'resume'
    )
      return noStoreJson({
        backfill: await service.resumeExternalBackfill(ownerId, segment(path, 3)),
        requestId: id,
      });
    if (path.length === 2 && path[0] === 'findings' && path[1] === 'detect') {
      const body = await readJsonBody(request, externalFindingsDetect);
      return noStoreJson({
        result: await service.detectExternalFindings(ownerId, body.organisationId, body),
        requestId: id,
      });
    }
    if (path[0] === 'findings' && path.length === 3 && path[2] === 'recommendations') {
      const body = await readJsonBody(request, externalRecommendationCreate);
      return noStoreJson(
        {
          recommendation: await service.createExternalRecommendation(
            ownerId,
            segment(path, 1),
            body,
          ),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (path[0] === 'recommendations' && path.length === 3 && path[2] === 'convert') {
      const body = await readJsonBody(request, externalRecommendationConvert);
      return noStoreJson({
        recommendation: await service.convertExternalRecommendation(
          ownerId,
          segment(path, 1),
          body,
        ),
        requestId: id,
      });
    }
    throw new NotFoundError('Growth integration route not found.');
  } catch (error) {
    return failure(error, id, 'write');
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ path?: string[] }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await session(true);
    const path = (await context.params).path ?? [];
    if (path[0] === 'connections' && path.length === 2) {
      const service = getGrowthOperationsService();
      return noStoreJson({
        connection: await service.disconnectExternalSource(ownerId, segment(path, 1)),
        requestId: id,
      });
    }
    throw new NotFoundError('Growth integration route not found.');
  } catch (error) {
    return failure(error, id, 'disconnect');
  }
}
