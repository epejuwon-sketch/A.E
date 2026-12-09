import { z } from 'zod';

import { NOTIFICATION_CATEGORIES } from '@/lib/modules/notifications/types';
import { ValidationError } from '@/lib/platform/errors';

import type { RegisteredJobType, RegisteredJobTypeSummary } from './types';

const reminderSchema = z.object({
  message: z.string().trim().min(1).max(2_000),
  title: z.string().trim().min(1).max(140).optional(),
});

const briefingSections = [
  'scheduled',
  'approvals',
  'completed',
  'failed',
  'research',
  'projects',
  'google',
  'notifications',
] as const;

const briefingSchema = z.object({
  sections: z.array(z.enum(briefingSections)).max(8).optional(),
});

const researchSchema = z.object({
  researchId: z.string().trim().min(1).max(128),
});

const emptySchema = z.object({}).strict();

const driveMaintenanceSchema = z.object({
  pageSize: z.number().int().min(1).max(1_000).optional(),
});

const integrationHealthSchema = z.object({
  services: z
    .array(z.enum(['gemini', 'drive', 'google', 'research', 'development', 'browser']))
    .max(10)
    .optional(),
});

const workspaceCheckSchema = z.object({
  workspaceId: z.string().trim().min(1).max(128).optional(),
});

const approvedAutomationSchema = z.object({
  actionTitle: z.string().trim().min(1).max(140),
  actionSummary: z.string().trim().min(1).max(2_000),
});

const contractOnlySchema = z.record(z.string(), z.unknown());

function definition(
  input: Omit<RegisteredJobType, 'payloadSchema'> & {
    payloadSchema: z.ZodType<Record<string, unknown>>;
  },
): RegisteredJobType {
  return input;
}

export const REGISTERED_JOB_TYPES: readonly RegisteredJobType[] = [
  definition({
    id: 'reminder.deliver',
    name: 'Reminder delivery',
    description: 'Creates an owner notification with the reminder text at the scheduled time.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['notifications.write'],
    defaultTimeoutMs: 15_000,
    defaultMaxRetries: 2,
    notifyOnComplete: false,
    capabilityIds: ['notifications.in_app'],
    payloadSchema: reminderSchema,
  }),
  definition({
    id: 'daily.briefing',
    name: 'Daily briefing',
    description:
      'Builds a briefing from actual jobs, approvals, notifications, research, projects and Google health.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['jobs.read', 'notifications.write'],
    defaultTimeoutMs: 30_000,
    defaultMaxRetries: 2,
    notifyOnComplete: false,
    capabilityIds: ['jobs.durable_queue', 'notifications.in_app'],
    payloadSchema: briefingSchema,
  }),
  definition({
    id: 'research.execute',
    name: 'Research execution',
    description: 'Runs an existing research project through the research service.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['research.execute'],
    defaultTimeoutMs: 300_000,
    defaultMaxRetries: 1,
    notifyOnComplete: true,
    capabilityIds: ['research.execute'],
    payloadSchema: researchSchema,
  }),
  definition({
    id: 'research.continue',
    name: 'Research continuation',
    description: 'Continues an investigation that is paused or needs review.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['research.execute'],
    defaultTimeoutMs: 300_000,
    defaultMaxRetries: 1,
    notifyOnComplete: true,
    capabilityIds: ['research.investigation.continue'],
    payloadSchema: researchSchema,
  }),
  definition({
    id: 'memory.maintenance',
    name: 'Memory maintenance',
    description: 'Expires due memory records and reports the bounded maintenance count.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['memory.write'],
    defaultTimeoutMs: 30_000,
    defaultMaxRetries: 2,
    notifyOnComplete: false,
    capabilityIds: ['memory.maintenance'],
    payloadSchema: emptySchema,
  }),
  definition({
    id: 'drive.health_check',
    name: 'Google Drive health check',
    description:
      'Reads the real Drive connection state and reports expired or disconnected access.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['google.drive.read'],
    defaultTimeoutMs: 30_000,
    defaultMaxRetries: 2,
    notifyOnComplete: true,
    capabilityIds: ['google.drive.status'],
    payloadSchema: emptySchema,
  }),
  definition({
    id: 'drive.metadata_maintenance',
    name: 'Google Drive metadata maintenance',
    description: 'Refreshes Drive file metadata through the existing Drive adapter.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['google.drive.read'],
    defaultTimeoutMs: 120_000,
    defaultMaxRetries: 1,
    notifyOnComplete: true,
    capabilityIds: ['google.drive.metadata'],
    payloadSchema: driveMaintenanceSchema,
  }),
  definition({
    id: 'integration.health_check',
    name: 'Integration health check',
    description:
      'Checks configured intelligence, Drive, Google, research, development and browser states without inventing availability.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['integrations.read'],
    defaultTimeoutMs: 60_000,
    defaultMaxRetries: 1,
    notifyOnComplete: true,
    capabilityIds: ['integrations.health'],
    payloadSchema: integrationHealthSchema,
  }),
  definition({
    id: 'workspace.check',
    name: 'Workspace check',
    description: 'Lists development workspaces and reports their real state.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['development.read'],
    defaultTimeoutMs: 30_000,
    defaultMaxRetries: 1,
    notifyOnComplete: true,
    capabilityIds: ['development.workspace.list'],
    payloadSchema: workspaceCheckSchema,
  }),
  definition({
    id: 'automation.owner_approved',
    name: 'Owner-approved automation',
    description:
      'A consequential automation gate. The job cannot run until the owner approves its exact payload.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['automation.execute'],
    defaultTimeoutMs: 60_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: ['automation.owner_approved'],
    payloadSchema: approvedAutomationSchema,
  }),
  definition({
    id: 'system.retention',
    name: 'Retention maintenance',
    description: 'Prunes expired notifications and delivered outbox records under owner retention.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['system.maintenance'],
    defaultTimeoutMs: 60_000,
    defaultMaxRetries: 1,
    notifyOnComplete: false,
    capabilityIds: ['system.retention'],
    payloadSchema: emptySchema,
  }),
  definition({
    id: 'document.generate',
    name: 'Document generation',
    description: 'Contract registered for the document-generation milestone.',
    implementationState: 'contract_only',
    runnable: false,
    reason: 'Document generation is not implemented in Prompt 17.',
    approvalPolicy: 'required',
    requiredPermissions: ['documents.write'],
    defaultTimeoutMs: 120_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: ['documents.generate'],
    payloadSchema: contractOnlySchema,
  }),
  definition({
    id: 'project.verify',
    name: 'Project verification',
    description: 'Contract registered for project verification in the development milestone.',
    implementationState: 'contract_only',
    runnable: false,
    reason: 'Project verification is not implemented in Prompt 17.',
    approvalPolicy: 'none',
    requiredPermissions: ['development.verify'],
    defaultTimeoutMs: 300_000,
    defaultMaxRetries: 1,
    notifyOnComplete: true,
    capabilityIds: ['development.project.verify'],
    payloadSchema: contractOnlySchema,
  }),
  definition({
    id: 'browser.verify',
    name: 'Browser verification',
    description: 'Contract registered for browser verification workflows.',
    implementationState: 'contract_only',
    runnable: false,
    reason: 'Browser verification jobs are not implemented in Prompt 17.',
    approvalPolicy: 'required',
    requiredPermissions: ['browser.execute'],
    defaultTimeoutMs: 300_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: ['browser.workflow.verify'],
    payloadSchema: contractOnlySchema,
  }),
  definition({
    id: 'goal.review',
    name: 'Goal review',
    description: 'Contract for Prompt 28 goals. No goal database exists yet.',
    implementationState: 'contract_only',
    runnable: false,
    reason: 'Goals are planned for Prompt 28; A E does not invent goals or reviews.',
    approvalPolicy: 'none',
    requiredPermissions: ['goals.read'],
    defaultTimeoutMs: 60_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: ['goals.review'],
    payloadSchema: contractOnlySchema,
  }),
] as const;

const byId = new Map(REGISTERED_JOB_TYPES.map((type) => [type.id, type]));

export function jobTypeById(id: string): RegisteredJobType | null {
  return byId.get(id) ?? null;
}

export function requireJobType(id: string): RegisteredJobType {
  const type = jobTypeById(id);
  if (!type) throw new ValidationError(`Unknown job type: ${id}`);
  return type;
}

export function jobTypeSummary(type: RegisteredJobType): RegisteredJobTypeSummary {
  return {
    id: type.id,
    name: type.name,
    description: type.description,
    implementationState: type.implementationState,
    runnable: type.runnable,
    reason: type.reason,
    approvalPolicy: type.approvalPolicy,
    capabilityIds: type.capabilityIds,
    requiredPermissions: type.requiredPermissions,
    defaultTimeoutMs: type.defaultTimeoutMs,
    defaultMaxRetries: type.defaultMaxRetries,
  };
}

export function listRegisteredJobTypes(): RegisteredJobTypeSummary[] {
  return REGISTERED_JOB_TYPES.map(jobTypeSummary);
}

export const BRIEFING_SECTIONS = briefingSections;
export type BriefingSection = (typeof briefingSections)[number];
export const NOTIFICATION_CATEGORY_VALUES = NOTIFICATION_CATEGORIES;
