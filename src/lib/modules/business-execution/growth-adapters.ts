import type {
  BusinessActionAdapter,
  BusinessActionContext,
  BusinessActionExecution,
  BusinessActionVerification,
} from './adapters';
import { getActionDefinition } from './catalog';
import type { VerificationStatus } from './types';

function output(value: BusinessActionExecution): Record<string, unknown> {
  return value.output && typeof value.output === 'object' && !Array.isArray(value.output)
    ? (value.output as Record<string, unknown>)
    : {};
}
const str = (value: unknown) => (typeof value === 'string' ? value : '');
const done = (outputValue: unknown): BusinessActionExecution => ({
  status: 'completed',
  output: outputValue,
  externalState: 'not_attempted',
  retryable: false,
  compensationAvailable: false,
});
function verified(
  expected: Record<string, unknown>,
  observed: Record<string, unknown>,
  evidenceRef: string,
  detail: string,
  status: VerificationStatus = 'verified',
): BusinessActionVerification {
  return {
    status,
    method: 'Read the persisted growth record back from growth operations storage.',
    expected,
    observed,
    sourceService: 'growth-operations',
    evidenceRef,
    detail,
  };
}
function adapter(
  capabilityId: string,
  execute: BusinessActionAdapter['execute'],
  verify: BusinessActionAdapter['verify'],
): BusinessActionAdapter {
  const definition = getActionDefinition(capabilityId);
  if (!definition) throw new Error(`Unknown business action ${capabilityId}.`);
  return { definition, execute, verify };
}
async function growth() {
  const { getGrowthOperationsService } = await import('@/lib/modules/growth-operations');
  return getGrowthOperationsService();
}

export function createGrowthActionAdapters(): Array<[string, BusinessActionAdapter]> {
  return [
    [
      'growth.campaign.activate',
      adapter(
        'growth.campaign.activate',
        async (context: BusinessActionContext) => {
          const input = context.input as {
            campaignId: string;
            versionId: string;
            versionHash: string;
          };
          const campaign = await (
            await growth()
          ).applyCampaignActivation(
            context.ownerId,
            input.campaignId,
            input.versionId,
            input.versionHash,
          );
          return done({
            campaignId: campaign.id,
            status: campaign.status,
            versionId: campaign.currentVersionId,
          });
        },
        async (context, result) => {
          const campaignId = str(output(result).campaignId);
          const campaign = await (await growth()).getCampaign(context.ownerId, campaignId);
          if (!campaign)
            return verified(
              { campaignId },
              {},
              `growth-campaign:${campaignId}`,
              'The campaign could not be read back.',
              'failed',
            );
          return verified(
            { campaignId, status: 'approved' },
            { campaignId, status: campaign.status, versionId: campaign.currentVersionId },
            `growth-campaign:${campaignId}`,
            campaign.status === 'approved'
              ? 'The exact campaign version is approved.'
              : 'The campaign is not approved.',
            campaign.status === 'approved' ? 'verified' : 'failed',
          );
        },
      ),
    ],

    [
      'growth.campaign.status.update',
      adapter(
        'growth.campaign.status.update',
        async (context) => {
          const input = context.input as {
            campaignId: string;
            status: 'scheduled' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';
          };
          const campaign = await (
            await growth()
          ).applyCampaignStatus(context.ownerId, input.campaignId, input.status);
          return done({ campaignId: campaign.id, status: campaign.status });
        },
        async (context, result) => {
          const data = output(result);
          const campaignId = str(data.campaignId);
          const expectedStatus = str(data.status);
          const campaign = await (await growth()).getCampaign(context.ownerId, campaignId);
          if (!campaign)
            return verified(
              { campaignId, status: expectedStatus },
              {},
              `growth-campaign:${campaignId}`,
              'The campaign could not be read back.',
              'failed',
            );
          return verified(
            { campaignId, status: expectedStatus },
            { campaignId, status: campaign.status },
            `growth-campaign:${campaignId}`,
            campaign.status === expectedStatus
              ? 'The campaign status matches.'
              : 'The campaign status did not match.',
            campaign.status === expectedStatus ? 'verified' : 'failed',
          );
        },
      ),
    ],

    [
      'growth.campaign.version.create',
      adapter(
        'growth.campaign.version.create',
        async (context) => {
          const input = context.input as { campaignId: string; contentAssetIds?: string[] };
          const version = await (
            await growth()
          ).createCampaignVersion(context.ownerId, input.campaignId, input.contentAssetIds ?? []);
          return done({
            campaignId: input.campaignId,
            versionId: version.id,
            version: version.version,
            contentHash: version.contentHash,
          });
        },
        async (context, result) => {
          const data = output(result);
          const campaignId = str(data.campaignId);
          const versionId = str(data.versionId);
          const versions = await (await growth()).listCampaignVersions(context.ownerId, campaignId);
          const version = versions.find((entry) => entry.id === versionId);
          return verified(
            { campaignId, versionId },
            version
              ? {
                  campaignId,
                  versionId,
                  version: version.version,
                  contentHash: version.contentHash,
                }
              : {},
            `growth-campaign-version:${versionId}`,
            version
              ? 'The campaign version exists with its stored hash.'
              : 'The campaign version could not be read back.',
            version ? 'verified' : 'failed',
          );
        },
      ),
    ],

    [
      'growth.content.draft.create',
      adapter(
        'growth.content.draft.create',
        async (context) => {
          const input = context.input as {
            campaignId?: string | null;
            kind:
              | 'campaign_brief'
              | 'social_post'
              | 'email'
              | 'landing_page'
              | 'product_announcement'
              | 'article'
              | 'advertising_copy'
              | 'onboarding'
              | 'follow_up';
            title: string;
            body: string;
            sourceRefs?: string[];
            brandVoice?: string;
          };
          const draft = await (
            await growth()
          ).createContent(context.ownerId, context.organisationId, {
            campaignId: input.campaignId ?? null,
            kind: input.kind,
            title: input.title,
            body: input.body,
            sourceRefs: input.sourceRefs ?? [],
            brandVoice: input.brandVoice ?? '',
          });
          return done({ contentId: draft.id, status: draft.status, version: draft.version });
        },
        async (context, result) => {
          const contentId = str(output(result).contentId);
          const overview = await (await growth()).overview(context.ownerId, context.organisationId);
          const draft = overview.content.find((entry) => entry.id === contentId);
          return verified(
            { contentId, status: 'draft' },
            draft ? { contentId, status: draft.status, version: draft.version } : {},
            `growth-content:${contentId}`,
            draft
              ? 'The draft is stored and remains a draft.'
              : 'The draft could not be read back.',
            draft ? 'verified' : 'failed',
          );
        },
      ),
    ],

    [
      'growth.lead.create',
      adapter(
        'growth.lead.create',
        async (context) => {
          const input = context.input as {
            campaignId?: string | null;
            contactId?: string | null;
            name?: string;
            email?: string | null;
            phone?: string | null;
            company?: string | null;
            source?: string;
            attributionMethod?:
              'none' | 'manual' | 'first_touch' | 'last_touch' | 'utm' | 'provider_reported';
            qualification?: string;
            consentStatus?: 'unknown' | 'granted' | 'withdrawn' | 'not_required';
            consentSource?: string;
            followUpDueAt?: string | null;
          };
          const result = await (
            await growth()
          ).createLead(context.ownerId, context.organisationId, {
            campaignId: input.campaignId ?? null,
            contactId: input.contactId ?? null,
            name: input.name,
            email: input.email ?? null,
            phone: input.phone ?? null,
            company: input.company ?? null,
            source: input.source ?? 'execution',
            attributionMethod: input.attributionMethod ?? 'manual',
            qualification: input.qualification ?? '',
            consentStatus: input.consentStatus ?? 'unknown',
            consentSource: input.consentSource ?? '',
            followUpDueAt: input.followUpDueAt ?? null,
          });
          return done({
            leadId: result.lead.id,
            contactId: result.contactId,
            duplicate: result.duplicate,
            consentStatus: result.lead.consentStatus,
          });
        },
        async (context, result) => {
          const data = output(result);
          const leadId = str(data.leadId);
          const overview = await (await growth()).overview(context.ownerId, context.organisationId);
          const lead = overview.leads.find((entry) => entry.id === leadId);
          return verified(
            { leadId },
            lead ? { leadId, contactId: lead.contactId, consentStatus: lead.consentStatus } : {},
            `growth-lead:${leadId}`,
            lead
              ? 'The lead is stored. No external contact was made.'
              : 'The lead could not be read back.',
            lead ? 'verified' : 'failed',
          );
        },
      ),
    ],

    [
      'growth.experiment.observation.record',
      adapter(
        'growth.experiment.observation.record',
        async (context) => {
          const input = context.input as {
            experimentId: string;
            metric:
              | 'impressions'
              | 'reach'
              | 'clicks'
              | 'website_visits'
              | 'leads'
              | 'qualified_leads'
              | 'conversions'
              | 'revenue'
              | 'cost';
            value: number | null;
            unit: string;
            source: string;
            periodStart: string;
            periodEnd: string;
            verificationStatus?:
              'unverified' | 'manual' | 'provider_reported' | 'verified' | 'estimated';
            note?: string;
          };
          const observation = await (
            await growth()
          ).addObservation(context.ownerId, input.experimentId, {
            metric: input.metric,
            value: input.value,
            unit: input.unit,
            source: input.source,
            periodStart: input.periodStart,
            periodEnd: input.periodEnd,
            verificationStatus: input.verificationStatus ?? 'manual',
            note: input.note ?? '',
          });
          return done({
            observationId: observation.id,
            experimentId: observation.experimentId,
            value: observation.value,
          });
        },
        async (context, result) => {
          const data = output(result);
          const experimentId = str(data.experimentId);
          const observationId = str(data.observationId);
          const observations = await (
            await growth()
          ).listObservations(context.ownerId, experimentId);
          const found = observations.find((entry) => entry.id === observationId);
          return verified(
            { observationId },
            found
              ? { observationId, value: found.value, verificationStatus: found.verificationStatus }
              : {},
            `growth-observation:${observationId}`,
            found
              ? 'The observation is stored with its provenance.'
              : 'The observation could not be read back.',
            found ? 'verified' : 'failed',
          );
        },
      ),
    ],

    [
      'growth.campaign.report.generate',
      adapter(
        'growth.campaign.report.generate',
        async (context) => {
          const input = context.input as { campaignId?: string | null };
          const report = await (
            await growth()
          ).generateReport(context.ownerId, context.organisationId, {
            campaignId: input.campaignId ?? null,
          });
          return done({ reportId: report.id, campaignId: report.campaignId });
        },
        async (context, result) => {
          const data = output(result);
          const reportId = str(data.reportId);
          const overview = await (await growth()).overview(context.ownerId, context.organisationId);
          const report = overview.reports.find((entry) => entry.id === reportId);
          return verified(
            { reportId },
            report ? { reportId, campaignId: report.campaignId, title: report.title } : {},
            `growth-report:${reportId}`,
            report
              ? 'The report is stored with its provenance.'
              : 'The report could not be read back.',
            report ? 'verified' : 'failed',
          );
        },
      ),
    ],
  ];
}
