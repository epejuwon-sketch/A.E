import { z } from 'zod';

const optionalText = (max: number) => z.string().trim().max(max).optional();
const nullableText = (max: number) => z.string().trim().max(max).nullable().optional();
const criteria = z
  .object({
    field: z.enum([
      'kind',
      'status',
      'source',
      'company',
      'has_email',
      'has_phone',
      'lifecycle_stage',
      'product_interest',
      'preference',
    ]),
    operator: z.enum(['equals', 'contains', 'exists']),
    value: z
      .union([z.string().max(500), z.boolean()])
      .nullable()
      .optional(),
  })
  .strict();
const metricName = z.enum([
  'impressions',
  'reach',
  'clicks',
  'website_visits',
  'leads',
  'qualified_leads',
  'conversions',
  'revenue',
  'cost',
]);

export const objectiveCreate = z
  .object({
    organisationId: z.uuid(),
    title: z.string().trim().min(1).max(300),
    objective: z.string().trim().min(1).max(4_000),
    metric: z.string().trim().min(1).max(200),
    baselineValue: z.number().finite().nullable().optional(),
    targetValue: z.number().finite().nullable().optional(),
    unit: optionalText(50),
    periodStart: z.string().trim().min(1).max(40),
    periodEnd: z.string().trim().min(1).max(40),
  })
  .strict();
export const objectiveUpdate = objectiveCreate
  .omit({ organisationId: true })
  .partial()
  .extend({
    status: z.enum(['draft', 'active', 'paused', 'achieved', 'missed', 'cancelled']).optional(),
  })
  .strict();

export const segmentCreate = z
  .object({
    organisationId: z.uuid(),
    name: z.string().trim().min(1).max(200),
    description: optionalText(2_000),
    criteria: z.array(criteria).min(1).max(20),
    manualIncludeContactIds: z.array(z.uuid()).max(500).optional(),
    manualExcludeContactIds: z.array(z.uuid()).max(500).optional(),
    consentRequired: z.boolean().optional(),
    source: optionalText(200),
    dataFreshness: optionalText(500),
  })
  .strict();
export const segmentUpdate = segmentCreate.omit({ organisationId: true }).partial().strict();

export const campaignCreate = z
  .object({
    organisationId: z.uuid(),
    objectiveId: z.uuid().nullable().optional(),
    segmentId: z.uuid().nullable().optional(),
    businessWorkspaceId: z.string().trim().max(200).nullable().optional(),
    title: z.string().trim().min(1).max(300),
    objective: z.string().trim().min(1).max(4_000),
    valueProposition: z.string().trim().min(1).max(2_000),
    channel: z.enum([
      'email',
      'organic_social',
      'search',
      'website',
      'product_announcement',
      'customer_education',
      'referral',
      'partnership',
      'event',
      'retention',
    ]),
    budgetEstimateMinor: z.number().int().min(0).nullable().optional(),
    currency: optionalText(10),
    plannedStartAt: nullableText(40),
    plannedEndAt: nullableText(40),
    successMetrics: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
    measurementSource: optionalText(500),
    requiredApprovals: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  })
  .strict();
export const campaignUpdate = campaignCreate.omit({ organisationId: true }).partial().strict();
export const campaignVersionCreate = z
  .object({ contentAssetIds: z.array(z.uuid()).max(50).optional() })
  .strict();
export const campaignStatus = z
  .object({
    status: z.enum(['scheduled', 'running', 'paused', 'completed', 'failed', 'cancelled']),
  })
  .strict();

export const contentCreate = z
  .object({
    organisationId: z.uuid(),
    campaignId: z.uuid().nullable().optional(),
    kind: z.enum([
      'campaign_brief',
      'social_post',
      'email',
      'landing_page',
      'product_announcement',
      'article',
      'advertising_copy',
      'onboarding',
      'follow_up',
    ]),
    title: z.string().trim().min(1).max(300),
    body: z.string().trim().min(1).max(100_000),
    sourceRefs: z.array(z.string().trim().min(1).max(2_000)).max(30).optional(),
    brandVoice: optionalText(500),
  })
  .strict();
export const contentUpdate = contentCreate
  .omit({ organisationId: true })
  .partial()
  .extend({ status: z.enum(['draft', 'approved', 'archived']).optional() })
  .strict();
export const contentGenerate = contentCreate
  .extend({ brief: z.string().trim().min(1).max(10_000) })
  .strict();

export const leadCreate = z
  .object({
    organisationId: z.uuid(),
    campaignId: z.uuid().nullable().optional(),
    contactId: z.uuid().nullable().optional(),
    name: optionalText(200),
    email: z.email().max(320).nullable().optional(),
    phone: nullableText(50),
    company: nullableText(200),
    source: optionalText(200),
    attributionMethod: z
      .enum(['none', 'manual', 'first_touch', 'last_touch', 'utm', 'provider_reported'])
      .optional(),
    qualification: optionalText(2_000),
    consentStatus: z.enum(['unknown', 'granted', 'withdrawn', 'not_required']).optional(),
    consentSource: optionalText(500),
    followUpDueAt: nullableText(40),
  })
  .strict();
export const leadUpdate = z
  .object({
    status: z
      .enum(['new', 'qualified', 'contacted', 'converted', 'disqualified', 'suppressed'])
      .optional(),
    qualification: optionalText(2_000),
    consentStatus: z.enum(['unknown', 'granted', 'withdrawn', 'not_required']).optional(),
    consentSource: optionalText(500),
    suppressionReason: nullableText(1_000),
    opportunityId: z.uuid().nullable().optional(),
  })
  .strict();
export const leadConvert = z
  .object({
    valueMinor: z.number().int().min(0).nullable().optional(),
    currency: optionalText(10),
    notes: optionalText(2_000),
  })
  .strict();

export const experimentCreate = z
  .object({
    organisationId: z.uuid(),
    campaignId: z.uuid().nullable().optional(),
    segmentId: z.uuid().nullable().optional(),
    title: z.string().trim().min(1).max(300),
    hypothesis: z.string().trim().min(1).max(2_000),
    intervention: z.string().trim().min(1).max(2_000),
    controlMethod: optionalText(2_000),
    primaryMetric: metricName,
    secondaryMetrics: z.array(metricName).max(8).optional(),
    startAt: nullableText(40),
    endAt: nullableText(40),
    sampleSizeLimitations: optionalText(2_000),
  })
  .strict();
export const experimentUpdate = experimentCreate
  .omit({ organisationId: true })
  .partial()
  .extend({ status: z.enum(['planned', 'running', 'cancelled']).optional() })
  .strict();
export const observationCreate = z
  .object({
    metric: metricName,
    value: z.number().finite().nullable(),
    unit: z.string().trim().min(1).max(50),
    source: z.string().trim().min(1).max(500),
    periodStart: z.string().trim().min(1).max(40),
    periodEnd: z.string().trim().min(1).max(40),
    verificationStatus: z
      .enum(['unverified', 'manual', 'provider_reported', 'verified', 'estimated'])
      .optional(),
    note: optionalText(2_000),
  })
  .strict();
export const experimentComplete = z
  .object({ result: z.string().trim().min(10).max(10_000), decision: z.string().trim().max(4_000) })
  .strict();

export const metricCreate = z
  .object({
    organisationId: z.uuid(),
    campaignId: z.uuid().nullable().optional(),
    experimentId: z.uuid().nullable().optional(),
    metric: metricName,
    value: z.number().finite().nullable(),
    unit: z.string().trim().min(1).max(50),
    source: z.string().trim().min(1).max(500),
    periodStart: z.string().trim().min(1).max(40),
    periodEnd: z.string().trim().min(1).max(40),
    collectedAt: optionalText(40),
    verificationStatus: z
      .enum(['unverified', 'manual', 'provider_reported', 'verified', 'estimated'])
      .optional(),
    attributionMethod: z
      .enum(['none', 'manual', 'first_touch', 'last_touch', 'utm', 'provider_reported'])
      .optional(),
    note: optionalText(2_000),
  })
  .strict();
export const reportCreate = z
  .object({
    organisationId: z.uuid(),
    campaignId: z.uuid().nullable().optional(),
    reportType: z.enum(['campaign_performance', 'growth_summary', 'experiment_result']).optional(),
  })
  .strict();
