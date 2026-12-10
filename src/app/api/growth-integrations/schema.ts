import { z } from 'zod';

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/);

export const externalConnectionCreate = z
  .object({
    organisationId: z.uuid(),
    provider: z.enum(['google_analytics_4', 'google_search_console']),
    propertyRef: z.string().trim().min(1).max(500),
  })
  .strict();

export const externalSync = z
  .object({
    startDate: isoDate.optional(),
    endDate: isoDate.optional(),
    mode: z.enum(['manual', 'scheduled', 'backfill']).optional(),
  })
  .strict();

export const externalSchedule = z
  .object({
    intervalMinutes: z.number().int().min(15).max(10_080),
    timezone: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export const externalBackfillCreate = z
  .object({
    startDate: isoDate,
    endDate: isoDate,
    chunkDays: z.number().int().min(1).max(90).optional(),
  })
  .strict();

export const externalFindingsDetect = z
  .object({
    organisationId: z.uuid(),
    days: z.number().int().min(7).max(90).optional(),
    comparisonDays: z.number().int().min(7).max(90).optional(),
    minChangePercent: z.number().min(0.01).max(1).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict();

export const externalRecommendationCreate = z
  .object({
    actionType: z.enum([
      'research_request',
      'business_opportunity',
      'growth_experiment',
      'landing_page_task',
      'content_brief',
      'seo_task',
      'campaign_review',
      'operational_report',
    ]),
    title: z.string().trim().min(1).max(200).optional(),
    recommendation: z.string().trim().min(10).max(2_000).optional(),
    uncertainty: z.string().trim().min(1).max(1_000).optional(),
  })
  .strict();

export const externalRecommendationConvert = z
  .object({
    workspaceId: z.uuid().optional(),
  })
  .strict();
