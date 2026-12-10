import { requireBusinessOperationsSession } from '@/app/api/business-operations/http';
import { getGrowthOperationsService } from '@/lib/modules/growth-operations';
import { NotFoundError, RateLimitError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';
import { createRateLimiter } from '@/lib/platform/rate-limit';
import {
  campaignCreate,
  campaignStatus,
  campaignUpdate,
  campaignVersionCreate,
  contentCreate,
  contentGenerate,
  contentUpdate,
  experimentComplete,
  experimentCreate,
  experimentUpdate,
  leadConvert,
  leadCreate,
  leadUpdate,
  metricCreate,
  objectiveCreate,
  objectiveUpdate,
  observationCreate,
  reportCreate,
  segmentCreate,
  segmentUpdate,
} from '../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const configuredLimit = Number.parseInt(process.env.A_E_GROWTH_RATE_LIMIT ?? '', 10);
const limiter = createRateLimiter({
  limit: Number.isFinite(configuredLimit) && configuredLimit > 0 ? configuredLimit : 60,
  windowMs: 60_000,
});

async function session(write = false): Promise<string> {
  const ownerId = await requireBusinessOperationsSession();
  if (write) {
    const decision = limiter.check(`growth-operations:${ownerId}`);
    if (!decision.allowed)
      throw new RateLimitError(Math.max(1, Math.ceil(decision.retryAfterMs / 1_000)));
  }
  return ownerId;
}
function failure(error: unknown, id: string, operation: string): Response {
  const { status, body } = toPublicError(error);
  if (status >= 500)
    logger.error(`growth_operations.${operation}.failed`, { requestId: id, error });
  else
    logger.warn(`growth_operations.${operation}.rejected`, {
      requestId: id,
      code: body.error.code,
    });
  return noStoreJson({ ...body, requestId: id }, { status });
}
function org(url: URL): string | null {
  return url.searchParams.get('organisationId');
}
function segment(path: string[], index: number): string {
  const value = path[index];
  if (!value) throw new NotFoundError('Growth operations route not found.');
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
    if (key === '' || key === 'overview')
      return noStoreJson({ overview: await service.overview(ownerId, org(url)), requestId: id });
    if (key === 'status')
      return noStoreJson({ status: await service.status(ownerId), requestId: id });
    if (key === 'capabilities') {
      const organisationId = org(url);
      if (!organisationId) throw new NotFoundError('An organisation id is required.');
      return noStoreJson({
        capabilities: await service.capabilities(ownerId, organisationId),
        requestId: id,
      });
    }
    if (key === 'analytics') {
      const organisationId = org(url);
      if (!organisationId) throw new NotFoundError('An organisation id is required.');
      return noStoreJson({
        analytics: await service.analytics(
          ownerId,
          organisationId,
          url.searchParams.get('campaignId'),
        ),
        requestId: id,
      });
    }
    if (key === 'intelligence') {
      const organisationId = org(url);
      if (!organisationId) throw new NotFoundError('An organisation id is required.');
      return noStoreJson({
        intelligence: await service.intelligence(
          ownerId,
          organisationId,
          url.searchParams.get('workspaceId'),
        ),
        requestId: id,
      });
    }
    if (
      path.length === 1 &&
      [
        'objectives',
        'segments',
        'campaigns',
        'content',
        'leads',
        'experiments',
        'metrics',
        'reports',
      ].includes(path[0]!)
    ) {
      const overview = await service.overview(ownerId, org(url));
      const collection =
        path[0] === 'content'
          ? overview.content
          : path[0] === 'leads'
            ? overview.leads
            : path[0] === 'experiments'
              ? overview.experiments
              : path[0] === 'metrics'
                ? overview.metrics
                : path[0] === 'reports'
                  ? overview.reports
                  : path[0] === 'segments'
                    ? overview.segments
                    : path[0] === 'campaigns'
                      ? overview.campaigns
                      : overview.objectives;
      return noStoreJson({ [path[0]!]: collection, requestId: id });
    }
    if (path[0] === 'campaigns' && path[2] === 'versions')
      return noStoreJson({
        versions: await service.listCampaignVersions(ownerId, segment(path, 1)),
        requestId: id,
      });
    if (path[0] === 'campaigns' && path.length === 2) {
      const campaign = await service.getCampaign(ownerId, segment(path, 1));
      if (!campaign) throw new NotFoundError('Campaign not found.');
      return noStoreJson({ campaign, requestId: id });
    }
    if (path[0] === 'segments' && path[2] === 'members')
      return noStoreJson({
        members: await service.segmentMembers(ownerId, segment(path, 1)),
        requestId: id,
      });
    if (path[0] === 'content' && path[2] === 'versions')
      return noStoreJson({
        versions: await service.listContentVersions(ownerId, segment(path, 1)),
        requestId: id,
      });
    if (path[0] === 'experiments' && path[2] === 'observations')
      return noStoreJson({
        observations: await service.listObservations(ownerId, segment(path, 1)),
        requestId: id,
      });
    throw new NotFoundError('Growth operations route not found.');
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
    if (path.length === 1 && path[0] === 'objectives') {
      const body = await readJsonBody(request, objectiveCreate);
      return noStoreJson(
        {
          objective: await service.createObjective(ownerId, body.organisationId, body),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (path.length === 1 && path[0] === 'segments') {
      const body = await readJsonBody(request, segmentCreate);
      return noStoreJson(
        { segment: await service.createSegment(ownerId, body.organisationId, body), requestId: id },
        { status: 201 },
      );
    }
    if (path.length === 1 && path[0] === 'campaigns') {
      const body = await readJsonBody(request, campaignCreate);
      return noStoreJson(
        {
          campaign: await service.createCampaign(ownerId, body.organisationId, body),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (path[0] === 'campaigns' && path[2] === 'versions') {
      const body = await readJsonBody(request, campaignVersionCreate);
      return noStoreJson(
        {
          version: await service.createCampaignVersion(
            ownerId,
            segment(path, 1),
            body.contentAssetIds ?? [],
          ),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (path[0] === 'campaigns' && path[2] === 'request-approval') {
      return noStoreJson(
        {
          request: await service.requestCampaignApproval(ownerId, segment(path, 1)),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (path[0] === 'campaigns' && path[2] === 'status') {
      const body = await readJsonBody(request, campaignStatus);
      return noStoreJson(
        {
          execution: await service.requestCampaignTransition(
            ownerId,
            segment(path, 1),
            body.status,
          ),
          requestId: id,
        },
        { status: 202 },
      );
    }
    if (path.length === 1 && path[0] === 'content') {
      const body = await readJsonBody(request, contentCreate);
      return noStoreJson(
        { content: await service.createContent(ownerId, body.organisationId, body), requestId: id },
        { status: 201 },
      );
    }
    if (path.length === 2 && path[0] === 'content' && path[1] === 'generate') {
      const body = await readJsonBody(request, contentGenerate);
      return noStoreJson(
        {
          content: await service.generateContent(ownerId, body.organisationId, body),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (path.length === 1 && path[0] === 'leads') {
      const body = await readJsonBody(request, leadCreate);
      return noStoreJson(
        { result: await service.createLead(ownerId, body.organisationId, body), requestId: id },
        { status: 201 },
      );
    }
    if (path[0] === 'leads' && path[2] === 'convert') {
      const body = await readJsonBody(request, leadConvert);
      return noStoreJson(
        { conversion: await service.convertLead(ownerId, segment(path, 1), body), requestId: id },
        { status: 201 },
      );
    }
    if (path.length === 1 && path[0] === 'experiments') {
      const body = await readJsonBody(request, experimentCreate);
      return noStoreJson(
        {
          experiment: await service.createExperiment(ownerId, body.organisationId, body),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (path[0] === 'experiments' && path[2] === 'observations') {
      const body = await readJsonBody(request, observationCreate);
      return noStoreJson(
        {
          observation: await service.addObservation(ownerId, segment(path, 1), body),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (path[0] === 'experiments' && path[2] === 'complete') {
      const body = await readJsonBody(request, experimentComplete);
      return noStoreJson({
        experiment: await service.completeExperiment(ownerId, segment(path, 1), body),
        requestId: id,
      });
    }
    if (path.length === 1 && path[0] === 'metrics') {
      const body = await readJsonBody(request, metricCreate);
      return noStoreJson(
        { metric: await service.recordMetric(ownerId, body.organisationId, body), requestId: id },
        { status: 201 },
      );
    }
    if (path.length === 1 && path[0] === 'reports') {
      const body = await readJsonBody(request, reportCreate);
      return noStoreJson(
        { report: await service.generateReport(ownerId, body.organisationId, body), requestId: id },
        { status: 201 },
      );
    }
    throw new NotFoundError('Growth operations route not found.');
  } catch (error) {
    return failure(error, id, 'write');
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ path?: string[] }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await session(true);
    const path = (await context.params).path ?? [];
    const service = getGrowthOperationsService();
    if (path[0] === 'objectives' && path.length === 2) {
      const body = await readJsonBody(request, objectiveUpdate);
      return noStoreJson({
        objective: await service.updateObjective(ownerId, segment(path, 1), body),
        requestId: id,
      });
    }
    if (path[0] === 'segments' && path.length === 2) {
      const body = await readJsonBody(request, segmentUpdate);
      return noStoreJson({
        segment: await service.updateSegment(ownerId, segment(path, 1), body),
        requestId: id,
      });
    }
    if (path[0] === 'campaigns' && path.length === 2) {
      const body = await readJsonBody(request, campaignUpdate);
      return noStoreJson({
        campaign: await service.updateCampaign(ownerId, segment(path, 1), body),
        requestId: id,
      });
    }
    if (path[0] === 'content' && path.length === 2) {
      const body = await readJsonBody(request, contentUpdate);
      return noStoreJson({
        content: await service.updateContent(ownerId, segment(path, 1), body),
        requestId: id,
      });
    }
    if (path[0] === 'leads' && path.length === 2) {
      const body = await readJsonBody(request, leadUpdate);
      return noStoreJson({
        lead: await service.updateLead(ownerId, segment(path, 1), body),
        requestId: id,
      });
    }
    if (path[0] === 'experiments' && path.length === 2) {
      const body = await readJsonBody(request, experimentUpdate);
      return noStoreJson({
        experiment: await service.updateExperiment(ownerId, segment(path, 1), body),
        requestId: id,
      });
    }
    throw new NotFoundError('Growth operations route not found.');
  } catch (error) {
    return failure(error, id, 'update');
  }
}
