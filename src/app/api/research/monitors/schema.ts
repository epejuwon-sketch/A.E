import { z } from 'zod';

import {
  RESEARCH_FRESHNESS,
  RESEARCH_MODES,
  RESEARCH_MONITOR_CADENCES,
  RESEARCH_SOURCE_CATEGORIES,
} from '@/lib/modules/research';

export const monitorScopeSchema = z.object({
  geographic: z.string().trim().max(120).nullable().optional(),
  timeRange: z.string().trim().max(120).nullable().optional(),
  freshness: z.enum(RESEARCH_FRESHNESS).optional(),
  sourceCategories: z.array(z.enum(RESEARCH_SOURCE_CATEGORIES)).max(10).optional(),
  notes: z.array(z.string().trim().max(500)).max(20).optional(),
});

export const monitorScheduleSchema = z.object({
  cadence: z.enum(RESEARCH_MONITOR_CADENCES),
  intervalMinutes: z.number().int().min(1).max(43_200).nullable().optional(),
  timeOfDay: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable()
    .optional(),
  dayOfWeek: z.number().int().min(0).max(6).nullable().optional(),
  dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
  timezone: z.string().trim().min(1).max(80).nullable().optional(),
  startAt: z.iso.datetime().nullable().optional(),
  endAt: z.iso.datetime().nullable().optional(),
});

export const createMonitorSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  objective: z.string().trim().min(3).max(2_000),
  mode: z.enum(RESEARCH_MODES).optional(),
  scope: monitorScopeSchema.optional(),
  schedule: monitorScheduleSchema.optional(),
});

export const updateMonitorSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  objective: z.string().trim().min(3).max(2_000).optional(),
  mode: z.enum(RESEARCH_MODES).optional(),
  scope: monitorScopeSchema.optional(),
  schedule: monitorScheduleSchema.optional(),
});
