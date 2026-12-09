import { z } from 'zod';

import {
  INCIDENT_STATUSES,
  RESPONSE_ACTIONS,
  SECURITY_EVENT_CATEGORIES,
  SECURITY_SEVERITIES,
} from './types';

const id = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9._:-]+$/);
const isoDate = z.iso.datetime({ offset: true });

export const securityEventQuerySchema = z
  .object({
    severity: z.enum(SECURITY_SEVERITIES).optional(),
    category: z.enum(SECURITY_EVENT_CATEGORIES).optional(),
    sourceModule: z.string().trim().min(1).max(100).optional(),
    outcome: z.enum(['success', 'failure', 'denied', 'info']).optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    limit: z.coerce.number().int().min(1).max(250).default(50),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict();

export const incidentQuerySchema = z
  .object({
    status: z.enum(INCIDENT_STATUSES).optional(),
    severity: z.enum(SECURITY_SEVERITIES).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict();

export const createIncidentSchema = z
  .object({
    title: z.string().trim().min(3).max(200),
    description: z.string().trim().min(3).max(2_000),
    severity: z.enum(SECURITY_SEVERITIES),
    affectedResources: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
    sourceEventIds: z.array(z.string().trim().min(1).max(250)).max(100).optional(),
    recommendedContainment: z.array(z.string().trim().min(1).max(500)).max(10).optional(),
  })
  .strict();

export const updateIncidentSchema = z
  .object({
    status: z.enum(INCIDENT_STATUSES).optional(),
    severity: z.enum(SECURITY_SEVERITIES).optional(),
    assignedOwner: z.string().trim().max(120).nullable().optional(),
    falsePositiveReason: z.string().trim().min(3).max(1_000).nullable().optional(),
    resolutionSummary: z.string().trim().min(3).max(2_000).nullable().optional(),
    note: z.string().trim().min(1).max(2_000).optional(),
    escalate: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.status !== undefined ||
      value.severity !== undefined ||
      value.assignedOwner !== undefined ||
      value.falsePositiveReason !== undefined ||
      value.resolutionSummary !== undefined ||
      value.note !== undefined ||
      value.escalate !== undefined,
    { message: 'Provide at least one incident change.' },
  );

export const requestResponseSchema = z
  .object({
    action: z.enum(RESPONSE_ACTIONS),
    targetId: id,
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const vigilSettingsUpdateSchema = z
  .object({
    eventRetentionDays: z.number().int().min(1).max(3_650).optional(),
    anomalyRetentionDays: z.number().int().min(1).max(3_650).optional(),
    dependencyRetentionDays: z.number().int().min(1).max(3_650).optional(),
    monitoringEnabled: z.boolean().optional(),
    notificationDedupeMinutes: z.number().int().min(1).max(10_080).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one VIGIL setting.',
  });

export const incidentIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9-]+$/);

export function queryObject(url: URL): Record<string, string> {
  return Object.fromEntries(url.searchParams.entries());
}
