import { z } from 'zod';

import { JOB_NOTIFY_ON, JOB_STATUSES, MISSED_POLICIES, SCHEDULE_KINDS } from './types';

export const jobCreateSchema = z.object({
  jobType: z.string().trim().min(1).max(100),
  title: z.string().trim().min(1).max(140).optional(),
  description: z.string().trim().max(2_000).optional(),
  payload: z.record(z.string(), z.unknown()).default({}),
  scheduledFor: z.iso.datetime().optional(),
  availableAt: z.iso.datetime().optional(),
  expiresAt: z.iso.datetime().nullable().optional(),
  priority: z.number().int().min(0).max(100).optional(),
  maxRetries: z.number().int().min(0).max(10).optional(),
  timeoutMs: z.number().int().min(1_000).max(900_000).optional(),
  conversationId: z.string().trim().min(1).max(128).nullable().optional(),
  projectId: z.string().trim().min(1).max(128).nullable().optional(),
  approvalRequired: z.boolean().optional(),
  dependsOn: z.array(z.uuid()).max(20).optional(),
  idempotencyKey: z.string().trim().min(8).max(128).nullable().optional(),
  notifyOn: z.enum(JOB_NOTIFY_ON).optional(),
});

export const jobActionSchema = z.object({
  action: z.enum(['cancel', 'pause', 'resume', 'retry', 'approve', 'reject']),
  reason: z.string().trim().max(500).nullable().optional(),
});

export const scheduleCreateSchema = z.object({
  jobType: z.string().trim().min(1).max(100),
  title: z.string().trim().min(1).max(140),
  description: z.string().trim().max(2_000).optional(),
  payload: z.record(z.string(), z.unknown()).default({}),
  scheduleKind: z.enum(SCHEDULE_KINDS),
  intervalMinutes: z.number().int().min(1).max(43_200).nullable().optional(),
  timeOfDay: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable()
    .optional(),
  dayOfWeek: z.number().int().min(0).max(6).nullable().optional(),
  dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
  timezone: z.string().trim().min(1).max(100).nullable().optional(),
  startAt: z.iso.datetime().optional(),
  endAt: z.iso.datetime().nullable().optional(),
  missedPolicy: z.enum(MISSED_POLICIES).optional(),
  priority: z.number().int().min(0).max(100).optional(),
  maxRetries: z.number().int().min(0).max(10).optional(),
  timeoutMs: z.number().int().min(1_000).max(900_000).optional(),
  approvalRequired: z.boolean().optional(),
  notifyOn: z.enum(JOB_NOTIFY_ON).optional(),
});

export const scheduleActionSchema = z.object({
  action: z.enum(['pause', 'resume', 'cancel']),
});

export const intentSchema = z.object({
  text: z.string().trim().min(4).max(1_000),
  timezone: z.string().trim().min(1).max(100).optional(),
});

export const notificationSettingsSchema = z.object({
  inAppEnabled: z.boolean().optional(),
  browserEnabled: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  categories: z.record(z.string(), z.boolean()).optional(),
  retentionDays: z.number().int().min(1).max(3650).optional(),
});

export const notificationActionSchema = z.object({
  action: z.enum(['read', 'unread', 'archive', 'unarchive']),
});

export const deliveryAckSchema = z.object({
  channel: z.enum(['in_app', 'browser', 'email']),
  status: z.enum(['pending', 'delivered', 'failed', 'unavailable']),
  detail: z.string().trim().max(500).nullable().optional(),
});

export const jobStatusSchema = z.enum(JOB_STATUSES);
