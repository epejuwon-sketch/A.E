import { z } from 'zod';

const shortText = z.string().trim().min(1).max(500);
const longText = z.string().trim().min(2).max(4_000);
const stringList = z.array(z.string().trim().min(1).max(500)).max(100).optional();

const evidenceItem = z
  .object({
    claim: z.string().trim().min(2).max(1_000),
    sourceUrl: z.url().max(2_000).nullable().default(null),
    sourceTitle: z.string().trim().max(500).nullable().default(null),
    researchId: z.string().trim().max(128).nullable().default(null),
    evidenceId: z.string().trim().max(128).nullable().default(null),
  })
  .strict();

const milestone = z
  .object({
    title: z.string().trim().min(2).max(300),
    dueAt: z.string().trim().max(40).nullable().optional(),
    status: z.enum(['pending', 'in_progress', 'completed', 'blocked']).optional(),
    verified: z.boolean().optional(),
    verificationNote: z.string().trim().max(1_000).nullable().optional(),
  })
  .strict();

export const createWorkspaceSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    businessName: z.string().trim().min(2).max(200),
    description: z.string().trim().max(4_000).optional(),
    industry: z.string().trim().max(200).nullable().optional(),
    geography: z.string().trim().max(200).nullable().optional(),
    stage: z.enum(['idea', 'early', 'growth', 'mature']).optional(),
    targetCustomer: z.string().trim().max(500).nullable().optional(),
    businessModel: z.string().trim().max(200).nullable().optional(),
    websiteUrl: z.url().max(2_000).nullable().optional(),
    currency: z.string().trim().max(10).optional(),
    objectives: stringList,
    constraints: stringList,
  })
  .strict();

export const updateWorkspaceSchema = createWorkspaceSchema.partial().strict();

export const marketResearchSchema = z
  .object({
    title: z.string().trim().max(200).optional(),
    researchKind: z.enum([
      'industry',
      'market_trends',
      'customer_problems',
      'segmentation',
      'geographic',
      'demand',
      'regulatory',
      'technology',
      'pricing',
      'business_models',
      'market_entry',
    ]),
    industry: z.string().trim().max(200).nullable().optional(),
    country: z.string().trim().max(200).nullable().optional(),
    region: z.string().trim().max(200).nullable().optional(),
    customerSegment: z.string().trim().max(500).nullable().optional(),
    productCategory: z.string().trim().max(200).nullable().optional(),
    businessModel: z.string().trim().max(200).nullable().optional(),
    problem: z.string().trim().max(1_000).nullable().optional(),
    objective: z.string().trim().min(3).max(2_000).nullable().optional(),
  })
  .strict();

export const createCompetitorSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    websiteUrl: z.url().max(2_000).nullable().optional(),
    industry: z.string().trim().max(200).nullable().optional(),
    geography: z.string().trim().max(200).nullable().optional(),
    products: stringList,
    customerSegments: stringList,
    pricingSummary: z.string().trim().max(2_000).nullable().optional(),
    positioning: z.string().trim().max(2_000).nullable().optional(),
    businessModel: z.string().trim().max(500).nullable().optional(),
    strengths: stringList,
    weaknesses: stringList,
    risks: stringList,
    evidenceLevel: z
      .enum(['verified', 'source_reported', 'estimate', 'hypothesis', 'unknown'])
      .optional(),
    sourceUrl: z.url().max(2_000).nullable().optional(),
  })
  .strict();

export const updateCompetitorSchema = createCompetitorSchema
  .partial()
  .extend({ archived: z.boolean().optional() })
  .strict();

export const observationSchema = z
  .object({
    observationType: z.enum([
      'announcement',
      'product_change',
      'market_expansion',
      'partnership',
      'pricing_change',
      'funding',
      'other',
    ]),
    title: z.string().trim().min(2).max(300),
    summary: z.string().trim().min(2).max(4_000),
    sourceUrl: z.url().max(2_000).nullable().optional(),
    sourceTitle: z.string().trim().max(300).nullable().optional(),
    observedAt: z.string().trim().max(40).nullable().optional(),
    evidenceLevel: z
      .enum(['verified', 'source_reported', 'estimate', 'hypothesis', 'unknown'])
      .optional(),
  })
  .strict();

export const compareSchema = z
  .object({
    workspaceId: z.string().trim().min(1).max(128),
    competitorIds: z.array(z.string().trim().min(1).max(128)).min(2).max(6),
  })
  .strict();

export const customerResearchSchema = z
  .object({
    segmentName: z.string().trim().min(2).max(300),
    geography: z.string().trim().max(200).nullable().optional(),
    problemStatement: longText,
    observedEvidence: z.array(evidenceItem).max(100).optional(),
    inferredCharacteristics: stringList,
    persona: z.record(z.string(), z.unknown()).optional(),
    evidenceLevel: z
      .enum(['verified', 'source_reported', 'estimate', 'hypothesis', 'unknown'])
      .optional(),
    confidence: z.enum(['strong', 'likely', 'possible', 'unverified']).optional(),
    researchId: z.string().trim().max(128).nullable().optional(),
  })
  .strict();

export const businessModelSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    modelType: z.enum([
      'subscription',
      'marketplace',
      'saas',
      'transaction',
      'enterprise',
      'advertising',
      'service',
      'licensing',
      'freemium',
      'hybrid',
    ]),
    description: z.string().trim().max(4_000).optional(),
    revenueSources: stringList,
    costStructure: stringList,
    distribution: z.string().trim().max(2_000).nullable().optional(),
    customerAcquisition: z.string().trim().max(2_000).nullable().optional(),
    retention: z.string().trim().max(2_000).nullable().optional(),
    operationalRequirements: stringList,
    advantages: stringList,
    scalabilityConstraints: stringList,
    risks: stringList,
    assumptions: stringList,
    scenarios: stringList,
    evidenceLevel: z
      .enum(['verified', 'source_reported', 'estimate', 'hypothesis', 'unknown'])
      .optional(),
    researchId: z.string().trim().max(128).nullable().optional(),
  })
  .strict();

export const opportunitySchema = z
  .object({
    title: z.string().trim().min(2).max(300),
    description: longText,
    opportunityType: z.enum([
      'underserved_need',
      'geographic_expansion',
      'partnership',
      'product_category',
      'pricing',
      'distribution',
      'industry_demand',
      'efficiency',
    ]),
    market: z.string().trim().max(500).nullable().optional(),
    customer: z.string().trim().max(500).nullable().optional(),
    competitiveContext: z.string().trim().max(2_000).nullable().optional(),
    evidence: z.array(evidenceItem).max(100).optional(),
    difficulty: z.enum(['low', 'medium', 'high']).optional(),
    resources: stringList,
    risks: stringList,
    validationExperiment: z.string().trim().min(3).max(2_000),
    confidence: z.enum(['strong', 'likely', 'possible', 'unverified']).optional(),
    researchId: z.string().trim().max(128).nullable().optional(),
  })
  .strict();

export const convertOpportunitySchema = z.object({ mode: z.enum(['plan', 'monitor']) }).strict();

export const growthPlanSchema = z
  .object({
    title: z.string().trim().min(2).max(300),
    objective: longText,
    horizon: z.enum(['short', 'medium', 'long']),
    baseline: stringList,
    targets: stringList,
    initiatives: stringList,
    milestones: z.array(milestone).min(1).max(50),
    dependencies: stringList,
    resources: stringList,
    risks: stringList,
    measurementMethods: stringList,
    reviewSchedule: z.string().trim().max(200).nullable().optional(),
    reviewDueAt: z.string().trim().max(40).nullable().optional(),
  })
  .strict();

export const updateGrowthPlanSchema = growthPlanSchema
  .partial()
  .extend({
    status: z.enum(['draft', 'active', 'blocked', 'completed', 'cancelled']).optional(),
    planId: z.string().trim().max(128).nullable().optional(),
    verifiedResult: z.string().trim().max(4_000).nullable().optional(),
  })
  .strict();

export const experimentSchema = z
  .object({
    title: z.string().trim().min(2).max(300),
    hypothesis: z.string().trim().min(2).max(2_000),
    targetAudience: shortText,
    channel: z.string().trim().min(2).max(200),
    activity: z.string().trim().min(2).max(2_000),
    resources: stringList,
    successMetric: z.string().trim().min(2).max(500),
    measurementPeriod: z.string().trim().min(2).max(200),
    risks: stringList,
    evidence: z.array(evidenceItem).max(100).optional(),
    growthPlanId: z.string().trim().max(128).nullable().optional(),
  })
  .strict();

export const updateExperimentSchema = z
  .object({
    status: z.enum(['planned', 'running', 'completed', 'cancelled']).optional(),
    resultSummary: z.string().trim().max(4_000).nullable().optional(),
    resultVerified: z.boolean().optional(),
  })
  .strict();

export const reportSchema = z
  .object({
    reportType: z.enum([
      'market_intelligence',
      'competitor_comparison',
      'customer_demand',
      'business_model',
      'marketing_strategy',
      'growth_opportunity',
      'geographic_expansion',
      'industry_monitoring',
    ]),
    title: z.string().trim().max(200).optional(),
    researchId: z.string().trim().max(128).nullable().optional(),
  })
  .strict();

export const createMonitorSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    monitorType: z.enum([
      'competitor_announcements',
      'product_changes',
      'industry',
      'regulatory',
      'market_trends',
      'funding',
      'new_entrants',
      'pricing',
    ]),
    target: z.string().trim().min(2).max(500),
    objective: z.string().trim().max(2_000).nullable().optional(),
    cadence: z.enum(['manual', 'daily', 'weekly']).optional(),
  })
  .strict();

export const updateMonitorSchema = z
  .object({
    name: z.string().trim().min(2).max(200).optional(),
    objective: z.string().trim().max(2_000).nullable().optional(),
    cadence: z.enum(['manual', 'daily', 'weekly']).optional(),
    status: z.enum(['active', 'paused', 'archived', 'error']).optional(),
  })
  .strict();

export const monitorActionSchema = z
  .object({ action: z.enum(['pause', 'resume', 'archive', 'refresh']) })
  .strict();
