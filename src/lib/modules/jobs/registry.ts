import { z } from 'zod';

import { NOTIFICATION_CATEGORIES } from '@/lib/modules/notifications/types';
import { ValidationError } from '@/lib/platform/errors';

import { CLOUD_JOB_TYPES } from './cloud-jobs';
import { DIGITAL_JOB_TYPES } from './digital-jobs';
import { FINANCE_JOB_TYPES } from './finance-jobs';
import { GROWTH_JOB_TYPES } from './growth-jobs';
import { MULTIMODAL_JOB_TYPES } from './multimodal-jobs';
import { SKILLFORGE_JOB_TYPES } from './skillforge-jobs';
import { VIDEO_JOB_TYPES } from './video-jobs';
import { VIGIL_JOB_TYPES } from './vigil-jobs';
import { PERSONAL_JOB_TYPES } from './personal-jobs';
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

const businessExecutionSchema = z.object({
  executionId: z.uuid(),
});

const researchSchema = z.object({
  researchId: z.string().trim().min(1).max(128),
});

const researchMonitorSchema = z.object({
  monitorId: z.string().trim().min(1).max(128),
});

const emailScanSchema = z
  .object({
    accountId: z.string().trim().min(1).max(128),
    trigger: z.enum(['initial', 'manual', 'scheduled', 'retry']).optional(),
    mode: z.enum(['initial', 'incremental', 'full']).optional(),
  })
  .strict();

const emailCleanupSchema = z.object({}).strict();

const gameBuildSchema = z
  .object({
    projectId: z.uuid(),
    buildId: z.uuid(),
    projectVersion: z.number().int().min(1),
  })
  .strict();

const emptySchema = z.object({}).strict();

const driveMaintenanceSchema = z.object({
  pageSize: z.number().int().min(1).max(1_000).optional(),
});

const integrationHealthSchema = z.object({
  services: z
    .array(
      z.enum(['gemini', 'drive', 'google', 'research', 'development', 'browser', 'credentials']),
    )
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

const workspaceDriveSearchSchema = z.object({
  query: z.string().trim().min(1).max(1_000).optional(),
  nameContains: z.string().trim().min(1).max(300).optional(),
  mimeType: z.string().trim().min(1).max(200).optional(),
  folderId: z.string().trim().min(1).max(300).optional(),
  fullText: z.string().trim().min(1).max(300).optional(),
  pageSize: z.number().int().min(1).max(100).optional(),
  pageToken: z.string().trim().min(1).max(1_000).optional(),
});

const workspaceDriveUploadSchema = z.object({
  name: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(200),
  parentId: z.string().trim().min(1).max(300).nullable().optional(),
  contentBase64: z.string().min(1).max(20_000_000),
});

const workspaceDriveOrganiseSchema = z.object({
  action: z.enum(['create_folder', 'rename', 'move', 'share', 'trash', 'restore']),
  fileId: z.string().trim().min(1).max(300).optional(),
  name: z.string().trim().min(1).max(200).optional(),
  parentId: z.string().trim().min(1).max(300).optional(),
  removeParents: z.string().trim().min(1).max(300).optional(),
  role: z.enum(['reader', 'commenter', 'writer']).optional(),
  type: z.enum(['user', 'group', 'domain']).optional(),
  emailAddress: z.string().trim().max(320).optional(),
  domain: z.string().trim().max(200).optional(),
});

const workspaceDocCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().max(100_000).optional(),
  parentId: z.string().trim().min(1).max(300).nullable().optional(),
});

const workspaceDocUpdateSchema = z.object({
  documentId: z.string().trim().min(1).max(300),
  title: z.string().trim().min(1).max(200).optional(),
  parentId: z.string().trim().min(1).max(300).nullable().optional(),
  updates: z.array(z.record(z.string(), z.unknown())).max(50).optional(),
});

const workspaceSheetReadSchema = z.object({
  spreadsheetId: z.string().trim().min(1).max(300),
  range: z.string().trim().min(1).max(200).optional(),
  analyze: z.boolean().optional(),
});

const workspaceSheetUpdateSchema = z.object({
  action: z.enum(['create', 'write', 'append', 'add_sheet', 'rename_sheet', 'format', 'sort']),
  spreadsheetId: z.string().trim().min(1).max(300).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  parentId: z.string().trim().min(1).max(300).nullable().optional(),
  range: z.string().trim().min(1).max(200).optional(),
  values: z
    .array(z.array(z.union([z.string().max(10_000), z.number(), z.boolean(), z.null()])))
    .max(10_000)
    .optional(),
  sheetId: z.number().int().min(0).optional(),
  sheetTitle: z.string().trim().min(1).max(100).optional(),
  numberFormat: z.enum(['NUMBER', 'CURRENCY', 'PERCENT', 'DATE', 'TEXT']).optional(),
  column: z.number().int().min(0).max(1_000).optional(),
  ascending: z.boolean().optional(),
});

const workspaceSlideCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  subtitle: z.string().trim().max(300).optional(),
  parentId: z.string().trim().min(1).max(300).nullable().optional(),
  slides: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        bullets: z.array(z.string().trim().min(1).max(500)).max(12).optional(),
        body: z.string().max(5_000).optional(),
        imageUrl: z.url().optional(),
      }),
    )
    .min(1)
    .max(30),
});

const workspaceSlideUpdateSchema = z.object({
  presentationId: z.string().trim().min(1).max(300),
  updates: z.array(z.record(z.string(), z.unknown())).min(1).max(50),
});

const workspaceFormUpdateSchema = z.object({
  formId: z.string().trim().min(1).max(300),
  info: z
    .object({
      title: z.string().trim().min(1).max(200).optional(),
      description: z.string().trim().max(2_000).nullable().optional(),
    })
    .optional(),
  questions: z
    .array(
      z.object({
        itemId: z.string().trim().min(1).max(300).optional(),
        title: z.string().trim().min(1).max(300).optional(),
        required: z.boolean().optional(),
        options: z.array(z.string().trim().min(1).max(200)).min(2).max(100).optional(),
      }),
    )
    .max(50)
    .optional(),
  deleteItemIds: z.array(z.string().trim().min(1).max(300)).max(50).optional(),
});

const workspaceFormCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2_000).optional(),
  parentId: z.string().trim().min(1).max(300).nullable().optional(),
  questions: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(300),
        type: z.enum(['short_answer', 'paragraph', 'multiple_choice', 'checkbox', 'dropdown']),
        required: z.boolean().optional(),
        options: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
      }),
    )
    .max(50),
});

const workspaceFormResponsesSchema = z.object({
  formId: z.string().trim().min(1).max(300),
  summarize: z.boolean().optional(),
  pageSize: z.number().int().min(1).max(200).optional(),
  pageToken: z.string().trim().min(1).max(1_000).optional(),
});

const workspaceVerifySchema = z.object({
  serviceId: z
    .enum(['google-drive', 'google-docs', 'google-sheets', 'google-slides', 'google-forms'])
    .optional(),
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
    id: 'business.execution.run',
    name: 'Business execution run',
    description:
      'Runs an approved owner-scoped business execution through installed action adapters, then verifies every persisted outcome.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['business.execution.run'],
    defaultTimeoutMs: 300_000,
    defaultMaxRetries: 2,
    notifyOnComplete: true,
    capabilityIds: ['business.execution.run'],
    payloadSchema: businessExecutionSchema,
  }),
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
    id: 'research.monitor',
    name: 'Scheduled research monitoring',
    description:
      'Runs one monitored research topic, records new and changed sources, and preserves provenance.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['research.execute'],
    defaultTimeoutMs: 300_000,
    defaultMaxRetries: 1,
    notifyOnComplete: true,
    capabilityIds: ['research.monitor.run'],
    payloadSchema: researchMonitorSchema,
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

  definition({
    id: 'google.drive.search',
    name: 'Google Drive search',
    description: 'Searches owner-authorised Drive files with bounded pagination.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['google.drive.read'],
    defaultTimeoutMs: 60_000,
    defaultMaxRetries: 1,
    notifyOnComplete: false,
    capabilityIds: ['google.drive.search'],
    payloadSchema: workspaceDriveSearchSchema,
  }),
  definition({
    id: 'google.drive.upload',
    name: 'Google Drive upload',
    description: 'Uploads an owner-approved file with MIME and size validation.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['google.drive.write'],
    defaultTimeoutMs: 120_000,
    defaultMaxRetries: 1,
    notifyOnComplete: true,
    capabilityIds: ['google.drive.upload'],
    payloadSchema: workspaceDriveUploadSchema,
  }),
  definition({
    id: 'google.drive.organise',
    name: 'Google Drive organisation',
    description: 'Creates folders, renames, moves, shares, trashes or restores Drive files.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['google.drive.write'],
    defaultTimeoutMs: 120_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: ['google.drive.organise'],
    payloadSchema: workspaceDriveOrganiseSchema,
  }),
  definition({
    id: 'google.docs.create',
    name: 'Google Docs creation',
    description: 'Creates a private Google Doc and verifies its content.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['google.docs.write'],
    defaultTimeoutMs: 120_000,
    defaultMaxRetries: 1,
    notifyOnComplete: true,
    capabilityIds: ['google.docs.create'],
    payloadSchema: workspaceDocCreateSchema,
  }),
  definition({
    id: 'google.docs.update',
    name: 'Google Docs update',
    description: 'Updates a Google Doc with append, replace, format, list or table requests.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['google.docs.write'],
    defaultTimeoutMs: 120_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: ['google.docs.update'],
    payloadSchema: workspaceDocUpdateSchema,
  }),
  definition({
    id: 'google.sheets.read',
    name: 'Google Sheets read',
    description: 'Reads spreadsheet metadata, values, formulas or a bounded analysis.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['google.sheets.read'],
    defaultTimeoutMs: 60_000,
    defaultMaxRetries: 1,
    notifyOnComplete: false,
    capabilityIds: ['google.sheets.read'],
    payloadSchema: workspaceSheetReadSchema,
  }),
  definition({
    id: 'google.sheets.update',
    name: 'Google Sheets update',
    description: 'Creates sheets or writes, appends, formats and sorts bounded ranges.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['google.sheets.write'],
    defaultTimeoutMs: 120_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: ['google.sheets.update'],
    payloadSchema: workspaceSheetUpdateSchema,
  }),
  definition({
    id: 'google.slides.create',
    name: 'Google Slides creation',
    description: 'Creates a presentation from a structured owner-approved outline.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['google.slides.write'],
    defaultTimeoutMs: 180_000,
    defaultMaxRetries: 1,
    notifyOnComplete: true,
    capabilityIds: ['google.slides.create'],
    payloadSchema: workspaceSlideCreateSchema,
  }),
  definition({
    id: 'google.slides.update',
    name: 'Google Slides update',
    description: 'Adds or edits slides, text and elements with approved provider requests.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['google.slides.write'],
    defaultTimeoutMs: 120_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: ['google.slides.update'],
    payloadSchema: workspaceSlideUpdateSchema,
  }),
  definition({
    id: 'google.forms.create',
    name: 'Google Forms creation',
    description: 'Creates a form with supported question types and verifies its structure.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['google.forms.write'],
    defaultTimeoutMs: 120_000,
    defaultMaxRetries: 1,
    notifyOnComplete: true,
    capabilityIds: ['google.forms.create'],
    payloadSchema: workspaceFormCreateSchema,
  }),
  definition({
    id: 'google.forms.update',
    name: 'Google Forms update',
    description: 'Updates form info, questions or removes items with owner approval.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['google.forms.write'],
    defaultTimeoutMs: 120_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: ['google.forms.update'],
    payloadSchema: workspaceFormUpdateSchema,
  }),
  definition({
    id: 'google.forms.responses',
    name: 'Google Forms responses',
    description: 'Retrieves or summarises authorised form responses without respondent identity.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['google.forms.responses'],
    defaultTimeoutMs: 60_000,
    defaultMaxRetries: 1,
    notifyOnComplete: false,
    capabilityIds: ['google.forms.responses'],
    payloadSchema: workspaceFormResponsesSchema,
  }),
  definition({
    id: 'google.workspace.verify',
    name: 'Google Workspace verification',
    description: 'Verifies Workspace APIs with real provider calls and records honest evidence.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['google.workspace.verify'],
    defaultTimeoutMs: 120_000,
    defaultMaxRetries: 1,
    notifyOnComplete: true,
    capabilityIds: ['google.workspace.verify'],
    payloadSchema: workspaceVerifySchema,
  }),
  definition({
    id: 'credential.provider_validate',
    name: 'Provider credential validation',
    description:
      'Runs a bounded live validation for one configured credential provider and records the honest result.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['credentials.validate'],
    defaultTimeoutMs: 60_000,
    defaultMaxRetries: 1,
    notifyOnComplete: true,
    capabilityIds: ['credentials.provider_health'],
    payloadSchema: z
      .object({
        providerId: z.string().trim().min(1).max(80),
      })
      .strict(),
  }),
  definition({
    id: 'email.discovery.scan',
    name: 'Gmail account discovery scan',
    description:
      'Scans authorised Gmail metadata, classifies account evidence and records discovered services.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['email.discovery.scan'],
    defaultTimeoutMs: 300_000,
    defaultMaxRetries: 2,
    notifyOnComplete: true,
    capabilityIds: ['email.discovery.scan'],
    payloadSchema: emailScanSchema,
  }),
  definition({
    id: 'email.discovery.cleanup',
    name: 'Email discovery retention cleanup',
    description: 'Deletes derived email evidence older than each account retention period.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['email.discovery.cleanup'],
    defaultTimeoutMs: 120_000,
    defaultMaxRetries: 1,
    notifyOnComplete: false,
    capabilityIds: ['email.discovery.retention'],
    payloadSchema: emailCleanupSchema,
  }),
  definition({
    id: 'game.build',
    name: 'Game build',
    description:
      'Validates a saved game version, embeds its assets and produces a self-contained HTML build.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['game.build'],
    defaultTimeoutMs: 120_000,
    defaultMaxRetries: 1,
    notifyOnComplete: true,
    capabilityIds: ['game.build_pipeline'],
    payloadSchema: gameBuildSchema,
  }),
  ...PERSONAL_JOB_TYPES,
  ...CLOUD_JOB_TYPES,
  ...DIGITAL_JOB_TYPES,
  ...GROWTH_JOB_TYPES,
  ...FINANCE_JOB_TYPES,
  ...MULTIMODAL_JOB_TYPES,
  ...VIDEO_JOB_TYPES,
  ...SKILLFORGE_JOB_TYPES,
  ...VIGIL_JOB_TYPES,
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
