import { getOwnerService } from '@/lib/modules/account';
import { getBrowserService } from '@/lib/modules/browser/service';
import { getDevelopmentService } from '@/lib/modules/development/workspace/service';
import { getDriveService } from '@/lib/modules/google-drive';
import type { EmailIntelligenceService } from '@/lib/modules/email-intelligence/types';
import { getGoogleIntegrationService } from '@/lib/modules/google';
import { CLOUD_OPERATIONS, getGoogleCloudService } from '@/lib/modules/google-cloud';
import { DIGITAL_OPERATIONS, getGoogleDigitalService } from '@/lib/modules/google-digital';
import { getPersonalService, PERSONAL_OPERATIONS } from '@/lib/modules/google-personal';
import { getWorkspaceService, WorkspaceError } from '@/lib/modules/google-workspace';
import { getDefaultProvider } from '@/lib/modules/intelligence';
import { getMemoryService } from '@/lib/modules/memory';
import { getNotificationService, type NotificationService } from '@/lib/modules/notifications';
import { getPlanningService } from '@/lib/modules/planning';
import { getMonitoringService, getResearchService } from '@/lib/modules/research';
import { getSkillforgeService } from '@/lib/modules/skillforge';
import { getMultimodalService } from '@/lib/modules/multimodal';
import { analyseAttachment } from '@/lib/modules/attachments';
import { getGameService } from '@/lib/modules/game';
import { getVideoService } from '@/lib/modules/video';
import { getVigilService } from '@/lib/modules/vigil';
import { getVaultService } from '@/lib/modules/vault';
import { getOutboxRepository, type OutboxRepository } from '@/lib/modules/waterflow';
import { ConflictError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';

import type { JobRepository } from './repository';
import { getJobRepository } from './repository';
import { zonedParts } from './schedule';
import type { JobExecutionResult, JobHandler } from './types';

export class JobExecutionError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  constructor(code: string, detail: string, retryable = false) {
    super(detail);
    this.name = 'JobExecutionError';
    this.code = code;
    this.retryable = retryable;
  }
}

export interface JobHandlerDependencies {
  jobs?: Pick<JobRepository, 'listJobs' | 'prune'>;
  notifications?: Pick<NotificationService, 'create' | 'unreadCount' | 'prune'>;
  research?: ReturnType<typeof getResearchService>;
  monitoring?: ReturnType<typeof getMonitoringService>;
  memory?: ReturnType<typeof getMemoryService>;
  drive?: ReturnType<typeof getDriveService>;
  email?: EmailIntelligenceService;
  google?: ReturnType<typeof getGoogleIntegrationService>;
  cloud?: ReturnType<typeof getGoogleCloudService>;
  digital?: ReturnType<typeof getGoogleDigitalService>;
  workspace?: ReturnType<typeof getWorkspaceService>;
  personal?: ReturnType<typeof getPersonalService>;
  development?: ReturnType<typeof getDevelopmentService>;
  browser?: ReturnType<typeof getBrowserService>;
  planning?: ReturnType<typeof getPlanningService>;
  vigil?: ReturnType<typeof getVigilService>;
  vault?: ReturnType<typeof getVaultService>;
  multimodal?: ReturnType<typeof getMultimodalService>;
  video?: ReturnType<typeof getVideoService>;
  game?: ReturnType<typeof getGameService>;
  analyseAttachment?: typeof analyseAttachment;
  provider?: ReturnType<typeof getDefaultProvider>;
  outbox?: Pick<OutboxRepository, 'prune' | 'describe'>;
  ownerTimeZone?: () => Promise<string>;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function stringValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback;
}

function positiveInteger(value: unknown, fallback = 1): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? Math.max(1, Math.trunc(parsed)) : fallback;
}

function block(title: string, lines: string[]): string {
  return `${title}\n${lines.length ? lines.map((line) => `• ${line}`).join('\n') : '• Nothing recorded.'}`;
}

function workspaceFailure(error: unknown): never {
  if (error instanceof WorkspaceError) {
    throw new JobExecutionError(error.providerCode, error.publicMessage, error.retryable);
  }
  throw error;
}

function workspaceKey(job: { id: string; idempotencyKey: string | null }): string {
  return job.idempotencyKey ?? `job:${job.id}`;
}

const WORKSPACE_APPROVAL_JOBS = new Set([
  'google.drive.upload',
  'google.drive.organise',
  'google.docs.create',
  'google.docs.update',
  'google.sheets.update',
  'google.slides.create',
  'google.slides.update',
  'google.forms.create',
  'google.forms.update',
]);

function requireWorkspaceApproval(job: {
  jobType: string;
  approvalRequired: boolean;
  approvalStatus: string;
}): void {
  if (!WORKSPACE_APPROVAL_JOBS.has(job.jobType)) return;
  if (!job.approvalRequired || job.approvalStatus !== 'approved') {
    throw new JobExecutionError(
      'approval_required',
      'This Google Workspace change requires explicit owner approval for its exact payload.',
      false,
    );
  }
}

const PERSONAL_APPROVAL_JOBS = new Set(
  PERSONAL_OPERATIONS.filter((operation) => operation.approvalRequired).map(
    (operation) => operation.operation,
  ),
);

function requirePersonalApproval(job: {
  jobType: string;
  approvalRequired: boolean;
  approvalStatus: string;
}): void {
  if (!PERSONAL_APPROVAL_JOBS.has(job.jobType)) return;
  if (!job.approvalRequired || job.approvalStatus !== 'approved') {
    throw new JobExecutionError(
      'approval_required',
      'This Google personal action requires explicit owner approval for its exact payload.',
      false,
    );
  }
}

const CLOUD_APPROVAL_JOBS = new Set(
  CLOUD_OPERATIONS.filter((operation) => operation.approvalRequired).map(
    (operation) => operation.operation,
  ),
);

function requireCloudApproval(job: {
  jobType: string;
  approvalRequired: boolean;
  approvalStatus: string;
}): void {
  if (!CLOUD_APPROVAL_JOBS.has(job.jobType)) return;
  if (!job.approvalRequired || job.approvalStatus !== 'approved') {
    throw new JobExecutionError(
      'approval_required',
      'This Google Cloud mutation requires explicit owner approval for its exact payload.',
      false,
    );
  }
}

const DIGITAL_APPROVAL_JOBS = new Set(
  DIGITAL_OPERATIONS.filter((operation) => operation.approvalRequired).map(
    (operation) => operation.operation,
  ),
);

function requireDigitalApproval(job: {
  jobType: string;
  approvalRequired: boolean;
  approvalStatus: string;
}): void {
  if (!DIGITAL_APPROVAL_JOBS.has(job.jobType)) return;
  if (!job.approvalRequired || job.approvalStatus !== 'approved') {
    throw new JobExecutionError(
      'approval_required',
      'This Google digital mutation requires explicit owner approval for its exact payload.',
      false,
    );
  }
}

const PERSONAL_JOB_OPERATIONS = PERSONAL_OPERATIONS.map((operation) => ({
  jobType: operation.operation,
  operation: operation.operation,
  mutating: operation.mutating,
}));

async function emailService(deps: JobHandlerDependencies): Promise<EmailIntelligenceService> {
  if (deps.email) return deps.email;
  const { getEmailIntelligenceService } = await import('@/lib/modules/email-intelligence/service');
  return getEmailIntelligenceService();
}

function notify(
  deps: JobHandlerDependencies,
  input: Parameters<NotificationService['create']>[0],
): ReturnType<NotificationService['create']> {
  return (deps.notifications ?? getNotificationService()).create(input);
}

async function timeZone(deps: JobHandlerDependencies): Promise<string> {
  if (deps.ownerTimeZone) return deps.ownerTimeZone();
  try {
    return (
      (await getOwnerService().getProfile())?.timeZone ?? process.env.A_E_OWNER_TIME_ZONE ?? 'UTC'
    );
  } catch {
    return process.env.A_E_OWNER_TIME_ZONE ?? 'UTC';
  }
}

async function executeVigilResponse(
  ownerId: string,
  job: Parameters<JobHandler['execute']>[0]['job'],
  vigil: ReturnType<typeof getVigilService>,
): Promise<{
  status: 'completed' | 'failed' | 'blocked';
  summary: string;
  output: Record<string, unknown>;
  externalState: 'confirmed';
}> {
  if (!job.approvalRequired || job.approvalStatus !== 'approved') {
    throw new JobExecutionError(
      'approval_required',
      'This VIGIL containment action requires explicit owner approval for its exact target.',
      false,
    );
  }
  try {
    const summary = await vigil.executeApprovedResponse(ownerId, {
      jobId: job.id,
      jobType: job.jobType,
      payload: record(job.payload),
      approvalRequired: job.approvalRequired,
      approvalStatus: job.approvalStatus,
    });
    return {
      status: 'completed',
      summary,
      output: { jobType: job.jobType },
      externalState: 'confirmed',
    };
  } catch (error) {
    throw new JobExecutionError(
      'vigil_response_failed',
      error instanceof Error ? error.message : 'VIGIL response failed.',
      false,
    );
  }
}

export function createJobHandlers(
  dependencies: JobHandlerDependencies = {},
): Map<string, JobHandler> {
  const deps: JobHandlerDependencies = {
    jobs: dependencies.jobs ?? getJobRepository(),
    notifications: dependencies.notifications ?? getNotificationService(),
    research: dependencies.research ?? getResearchService(),
    monitoring: dependencies.monitoring ?? getMonitoringService(),
    memory: dependencies.memory ?? getMemoryService(),
    drive: dependencies.drive ?? getDriveService(),
    google: dependencies.google ?? getGoogleIntegrationService(),
    cloud: dependencies.cloud ?? getGoogleCloudService(),
    digital: dependencies.digital ?? getGoogleDigitalService(),
    workspace: dependencies.workspace ?? getWorkspaceService(),
    personal: dependencies.personal ?? getPersonalService(),
    development: dependencies.development ?? getDevelopmentService(),
    browser: dependencies.browser ?? getBrowserService(),
    planning: dependencies.planning ?? getPlanningService(),
    vigil: dependencies.vigil ?? getVigilService(),
    multimodal: dependencies.multimodal ?? getMultimodalService(),
    video: dependencies.video ?? getVideoService(),
    game: dependencies.game ?? getGameService(),
    analyseAttachment: dependencies.analyseAttachment ?? analyseAttachment,
    provider: dependencies.provider ?? getDefaultProvider(),
    outbox: dependencies.outbox ?? getOutboxRepository(),
    ...(dependencies.ownerTimeZone ? { ownerTimeZone: dependencies.ownerTimeZone } : {}),
  };

  const personalBriefingHandler: JobHandler = {
    jobType: 'google.personal.daily_briefing',
    async execute({ ownerId, job }) {
      try {
        const result = await deps.personal!.execute(
          ownerId,
          'google.personal.daily_briefing',
          record(job.payload),
          { idempotencyKey: workspaceKey(job) },
        );
        const briefing = record(result.output.briefing) as {
          windowStart?: string;
          calendar?: { events?: unknown[] };
          tasks?: { overdue?: unknown[]; dueSoon?: unknown[]; open?: unknown[] };
          email?: { unreadImportant?: unknown[] };
          unavailable?: string[];
        };
        const dateKey =
          typeof briefing.windowStart === 'string'
            ? briefing.windowStart.slice(0, 10)
            : new Date().toISOString().slice(0, 10);
        const lines = [
          `Calendar: ${briefing.calendar?.events?.length ?? 0} event(s) in the next 24 hours.`,
          `Tasks: ${briefing.tasks?.overdue?.length ?? 0} overdue, ${briefing.tasks?.dueSoon?.length ?? 0} due soon, ${briefing.tasks?.open?.length ?? 0} open.`,
          `Email: ${briefing.email?.unreadImportant?.length ?? 0} unread important or starred message(s).`,
          briefing.unavailable?.length
            ? `Unavailable sources: ${briefing.unavailable.join(', ')}.`
            : 'All briefing sources were available.',
        ];
        const notification = await notify(deps, {
          ownerId,
          category: 'briefing',
          priority: 'normal',
          title: `Daily briefing · ${dateKey}`,
          message: lines.join('\n'),
          relatedJobId: job.id,
          actionHref: '/integrations#personal',
          dedupeKey: `google.personal.briefing:${ownerId}:${dateKey}`,
          metadata: { jobId: job.id, sources: briefing.unavailable ?? [] },
        });
        return {
          status: 'completed',
          summary: result.detail,
          output: {
            ...result.output,
            notificationId: notification.notification?.id ?? null,
          },
          externalState: 'not_attempted',
        };
      } catch (error) {
        workspaceFailure(error);
      }
    },
  };

  const personalHandlers: JobHandler[] = PERSONAL_JOB_OPERATIONS.filter(
    (entry) => entry.jobType !== 'google.personal.daily_briefing',
  ).map((entry) => ({
    jobType: entry.jobType,
    async execute({ ownerId, job }) {
      requirePersonalApproval(job);
      try {
        const result = await deps.personal!.execute(ownerId, entry.operation, record(job.payload), {
          idempotencyKey: workspaceKey(job),
        });
        return {
          status: 'completed',
          summary: result.detail,
          output: {
            ...result.output,
            resourceId: result.resourceId,
            resourceUrl: result.resourceUrl,
            verified: result.verified,
          },
          externalState: entry.mutating
            ? result.verified
              ? 'confirmed'
              : 'unknown'
            : 'not_attempted',
        };
      } catch (error) {
        workspaceFailure(error);
      }
    },
  }));

  const cloudHandlers: JobHandler[] = CLOUD_OPERATIONS.map((entry) => ({
    jobType: entry.operation,
    async execute({ ownerId, job }) {
      requireCloudApproval(job);
      try {
        const result = await deps.cloud!.execute(ownerId, entry.operation, record(job.payload), {
          idempotencyKey: workspaceKey(job),
        });
        if (entry.mutating) {
          await notify(deps, {
            ownerId,
            category: 'job',
            priority: result.verified ? 'normal' : 'high',
            title: result.verified
              ? 'Approved Cloud change verified'
              : 'Cloud change needs verification',
            message: result.detail,
            relatedJobId: job.id,
            actionHref: '/integrations',
            dedupeKey: `job:${job.id}:cloud`,
            metadata: { operation: entry.operation, verified: result.verified },
          });
        }
        return {
          status: 'completed',
          summary: result.detail,
          output: {
            ...result.output,
            resourceId: result.resourceId,
            resourceUrl: result.resourceUrl,
            verified: result.verified,
          },
          externalState: entry.mutating
            ? result.verified
              ? 'confirmed'
              : 'unknown'
            : 'not_attempted',
        };
      } catch (error) {
        if (entry.mutating) {
          throw new JobExecutionError(
            'cloud_mutation_failed',
            error instanceof WorkspaceError
              ? error.publicMessage
              : 'The Cloud operation did not complete. Check provider state before retrying.',
            false,
          );
        }
        workspaceFailure(error);
      }
    },
  }));

  const digitalHandlers: JobHandler[] = DIGITAL_OPERATIONS.map((entry) => ({
    jobType: entry.operation,
    async execute({ ownerId, job }) {
      requireDigitalApproval(job);
      try {
        const result = await deps.digital!.execute(ownerId, entry.operation, record(job.payload));
        if (entry.mutating || entry.operation.startsWith('google.digital.')) {
          await notify(deps, {
            ownerId,
            category: 'job',
            priority: result.verified ? 'normal' : entry.mutating ? 'high' : 'normal',
            title: entry.mutating
              ? result.verified
                ? 'Approved Google digital change verified'
                : 'Google digital change needs verification'
              : 'Google digital report ready',
            message: result.detail,
            relatedJobId: job.id,
            actionHref: '/integrations',
            dedupeKey: `job:${job.id}:digital`,
            metadata: { operation: entry.operation, verified: result.verified },
          });
        }
        return {
          status: 'completed',
          summary: result.detail,
          output: {
            ...result.output,
            resourceId: result.resourceId,
            resourceUrl: result.resourceUrl,
            verified: result.verified,
          },
          externalState: entry.mutating
            ? result.verified
              ? 'confirmed'
              : 'unknown'
            : 'not_attempted',
        };
      } catch (error) {
        if (entry.mutating) {
          throw new JobExecutionError(
            'digital_mutation_failed',
            error instanceof WorkspaceError
              ? error.publicMessage
              : 'The Google digital operation did not complete. Check provider state before retrying.',
            false,
          );
        }
        workspaceFailure(error);
      }
    },
  }));

  const handlers: JobHandler[] = [
    personalBriefingHandler,
    ...personalHandlers,
    ...cloudHandlers,
    ...digitalHandlers,
    {
      jobType: 'reminder.deliver',
      async execute({ ownerId, job }) {
        const payload = record(job.payload);
        const result = await notify(deps, {
          ownerId,
          category: 'reminder',
          priority: 'high',
          title:
            `Reminder: ${typeof payload.title === 'string' ? payload.title : 'A E reminder'}`.slice(
              0,
              140,
            ),
          message: typeof payload.message === 'string' ? payload.message : '',
          relatedJobId: job.id,
          actionHref: '/jobs',
          dedupeKey: `job:${job.id}:reminder`,
          metadata: { jobId: job.id },
        });
        return {
          status: 'completed',
          summary: result.notification
            ? 'Reminder notification created in the owner inbox.'
            : 'Reminder completed, but notification preferences suppressed delivery.',
          output: { notificationId: result.notification?.id ?? null },
          externalState: 'not_attempted',
        };
      },
    },
    {
      jobType: 'daily.briefing',
      async execute({ ownerId, job }) {
        const payload = record(job.payload);
        const requested = Array.isArray(payload.sections)
          ? payload.sections.filter((value): value is string => typeof value === 'string')
          : [
              'scheduled',
              'approvals',
              'completed',
              'failed',
              'research',
              'projects',
              'google',
              'notifications',
            ];
        const zone = await timeZone(deps);
        const now = new Date();
        const today = zonedParts(now, zone);
        const sections: string[] = [];
        const recent = await deps.jobs!.listJobs(ownerId, { limit: 100 });
        if (requested.includes('scheduled')) {
          const scheduled = recent.items
            .filter((entry) => !['cancelled', 'completed'].includes(entry.status))
            .filter((entry) => {
              const parts = zonedParts(new Date(entry.scheduledFor), zone);
              return (
                parts.year === today.year && parts.month === today.month && parts.day === today.day
              );
            })
            .slice(0, 10)
            .map((entry) => `${entry.title} — ${entry.status}`);
          sections.push(block('Scheduled today', scheduled));
        }
        if (requested.includes('approvals')) {
          sections.push(
            block(
              'Pending approvals',
              recent.items
                .filter((entry) => entry.status === 'awaiting_approval')
                .slice(0, 10)
                .map((entry) => `${entry.title} — awaiting owner approval`),
            ),
          );
        }
        const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
        if (requested.includes('completed')) {
          sections.push(
            block(
              'Completed in the last 24 hours',
              recent.items
                .filter(
                  (entry) => entry.status === 'completed' && (entry.completedAt ?? '') >= dayAgo,
                )
                .slice(0, 10)
                .map((entry) => entry.title),
            ),
          );
        }
        if (requested.includes('failed')) {
          sections.push(
            block(
              'Failed work requiring attention',
              recent.items
                .filter((entry) => entry.status === 'failed' && (entry.failedAt ?? '') >= dayAgo)
                .slice(0, 10)
                .map((entry) => `${entry.title} — ${entry.lastErrorDetail ?? 'failed'}`),
            ),
          );
        }
        if (requested.includes('research')) {
          try {
            const research = await deps.research!.list(ownerId, { limit: 5 });
            sections.push(
              block(
                'Research',
                research.items.map((entry) => `${entry.title} — ${entry.status}`),
              ),
            );
          } catch {
            sections.push(block('Research', ['Research status is unavailable.']));
          }
        }
        if (requested.includes('projects')) {
          try {
            const workspaces = await deps.development!.listWorkspaces(ownerId, { limit: 5 });
            sections.push(
              block(
                'Projects and workspaces',
                workspaces.items.map((entry) => `${entry.name} — ${entry.status}`),
              ),
            );
          } catch {
            sections.push(block('Projects and workspaces', ['Workspace status is unavailable.']));
          }
        }
        if (requested.includes('google')) {
          try {
            const [google, drive] = await Promise.all([
              deps.google!.status(ownerId),
              deps.drive!.status(ownerId),
            ]);
            sections.push(
              block('Google integrations', [
                google.account.connected
                  ? `Google account connected${google.account.email ? ` as ${google.account.email}` : ''}.`
                  : 'Google account is not connected.',
                `Drive: ${drive.state}. ${drive.detail}`,
              ]),
            );
          } catch {
            sections.push(block('Google integrations', ['Google status is unavailable.']));
          }
        }
        if (requested.includes('notifications')) {
          const unread = await deps.notifications!.unreadCount(ownerId);
          sections.push(
            block('Notifications', [`${unread} unread notification${unread === 1 ? '' : 's'}.`]),
          );
        }
        const message =
          `Daily briefing for ${today.day}/${today.month}/${today.year} (${zone})\n\n${sections.join('\n\n')}`.slice(
            0,
            4_000,
          );
        const result = await notify(deps, {
          ownerId,
          category: 'briefing',
          priority: 'normal',
          title: `Daily briefing — ${today.day}/${today.month}/${today.year}`,
          message,
          relatedJobId: job.id,
          actionHref: '/jobs',
          dedupeKey: `job:${job.id}:briefing`,
          metadata: { jobId: job.id, timeZone: zone, sections: requested },
        });
        return {
          status: 'completed',
          summary: result.notification
            ? 'Daily briefing created from available owner data.'
            : 'Briefing completed, but notification preferences suppressed delivery.',
          output: { notificationId: result.notification?.id ?? null, sections: requested },
          externalState: 'not_attempted',
        };
      },
    },
    {
      jobType: 'research.execute',
      async execute({ ownerId, job }) {
        const researchIdValue = record(job.payload).researchId;
        const researchId = typeof researchIdValue === 'string' ? researchIdValue : '';
        const detail = await deps.research!.run(ownerId, researchId);
        if (detail.status !== 'completed')
          throw new JobExecutionError(
            'research_not_completed',
            `Research finished with status ${detail.status}.`,
            false,
          );
        await notify(deps, {
          ownerId,
          category: 'research',
          priority: 'normal',
          title: 'Research report ready',
          message: `${detail.title} completed. Open Research to review the report and evidence.`,
          relatedJobId: job.id,
          actionHref: `/research/${researchId}`,
          dedupeKey: `job:${job.id}:research`,
          metadata: { researchId },
        });
        return {
          status: 'completed',
          summary: `Research completed: ${detail.title}.`,
          output: { researchId, status: detail.status },
          externalState: 'confirmed',
        };
      },
    },
    {
      jobType: 'research.monitor',
      async execute({ ownerId, job }) {
        const monitorIdValue = record(job.payload).monitorId;
        const monitorId = typeof monitorIdValue === 'string' ? monitorIdValue : '';
        const result = await deps.monitoring!.run(ownerId, monitorId, {
          trigger: 'schedule',
          jobId: job.id,
        });
        await notify(deps, {
          ownerId,
          category: 'research',
          priority: result.run.status === 'completed' ? 'normal' : 'high',
          title:
            result.run.newSourceCount > 0
              ? 'Monitoring found new information'
              : 'Monitoring checked',
          message: result.run.changeSummary,
          relatedJobId: job.id,
          actionHref: result.run.researchId ? `/research/${result.run.researchId}` : '/research',
          dedupeKey: `job:${job.id}:research-monitor`,
          metadata: {
            monitorId,
            runId: result.run.id,
            newSourceCount: result.run.newSourceCount,
          },
        });
        if (result.run.status === 'failed') {
          throw new JobExecutionError('research_monitor_failed', result.run.changeSummary, false);
        }
        return {
          status: 'completed',
          summary: result.run.changeSummary,
          output: {
            monitorId,
            runId: result.run.id,
            researchId: result.run.researchId,
            newSourceCount: result.run.newSourceCount,
            updatedSourceCount: result.run.updatedSourceCount,
          },
          externalState: 'confirmed',
        };
      },
    },
    {
      jobType: 'email.discovery.scan',
      async execute({ ownerId, job }) {
        const payload = record(job.payload);
        const accountId = typeof payload.accountId === 'string' ? payload.accountId : '';
        const trigger =
          payload.trigger === 'initial' ||
          payload.trigger === 'manual' ||
          payload.trigger === 'scheduled' ||
          payload.trigger === 'retry'
            ? payload.trigger
            : 'scheduled';
        const mode =
          payload.mode === 'initial' || payload.mode === 'incremental' || payload.mode === 'full'
            ? payload.mode
            : undefined;
        try {
          const result = await (
            await emailService(deps)
          ).scan(ownerId, accountId, {
            trigger,
            ...(mode ? { mode } : {}),
            jobId: job.id,
          });
          if (result.scan.status === 'blocked') {
            return {
              status: 'blocked',
              summary: 'Scheduled email discovery is disabled for this account.',
              errorCode: 'scheduled_scan_disabled',
              retryable: false,
              externalState: 'not_attempted',
            };
          }
          if (result.scan.newServices > 0) {
            await notify(deps, {
              ownerId,
              category: 'google',
              priority: 'normal',
              title: 'New services found in your email',
              message: `${result.scan.newServices} new service association${result.scan.newServices === 1 ? '' : 's'} were discovered. Open Integrations to review them.`,
              relatedJobId: job.id,
              actionHref: '/settings/integrations/discovered-accounts',
              dedupeKey: `job:${job.id}:email-discovery`,
              metadata: { accountId, scanId: result.scan.id },
            });
          }
          return {
            status: 'completed',
            summary: `Gmail discovery scanned ${result.scan.messagesScanned} message(s) and found ${result.scan.servicesFound} service(s).`,
            output: {
              accountId,
              scanId: result.scan.id,
              messagesScanned: result.scan.messagesScanned,
              servicesFound: result.scan.servicesFound,
              newServices: result.scan.newServices,
              changedServices: result.scan.changedServices,
            },
            externalState: 'confirmed',
          };
        } catch (error) {
          if (error instanceof WorkspaceError) {
            throw new JobExecutionError(error.providerCode, error.publicMessage, error.retryable);
          }
          throw new JobExecutionError(
            'email_discovery_failed',
            error instanceof Error ? error.message : 'Email discovery scan failed.',
            false,
          );
        }
      },
    },
    {
      jobType: 'email.discovery.cleanup',
      async execute({ ownerId }) {
        const result = await (await emailService(deps)).cleanup(ownerId);
        return {
          status: 'completed',
          summary: `Email retention cleanup removed ${result.removedEvidence} evidence row(s) and ${result.removedDiscoveries} discovery row(s).`,
          output: result,
          externalState: 'not_attempted',
        };
      },
    },
    {
      jobType: 'research.continue',
      async execute({ ownerId, job }) {
        const researchIdValue = record(job.payload).researchId;
        const researchId = typeof researchIdValue === 'string' ? researchIdValue : '';
        const detail = await deps.research!.continue(ownerId, researchId);
        if (detail.status === 'failed')
          throw new JobExecutionError(
            'research_failed',
            'The investigation continuation failed.',
            false,
          );
        await notify(deps, {
          ownerId,
          category: 'research',
          priority: 'normal',
          title: 'Investigation updated',
          message: `${detail.title} continued. Current status: ${detail.status}.`,
          relatedJobId: job.id,
          actionHref: `/research/${researchId}`,
          dedupeKey: `job:${job.id}:research-continue`,
          metadata: { researchId },
        });
        return {
          status: 'completed',
          summary: `Investigation continued: ${detail.title} (${detail.status}).`,
          output: { researchId, status: detail.status },
          externalState: 'confirmed',
        };
      },
    },
    {
      jobType: 'memory.maintenance',
      async execute({ ownerId }) {
        const expired = await deps.memory!.expireDue(ownerId);
        return {
          status: 'completed',
          summary: `Memory maintenance expired ${expired} due record${expired === 1 ? '' : 's'}.`,
          output: { expired },
          externalState: 'not_attempted',
        };
      },
    },
    {
      jobType: 'drive.health_check',
      async execute({ ownerId, job }) {
        const status = await deps.drive!.status(ownerId);
        if (['expired', 'revoked', 'error'].includes(status.state)) {
          await notify(deps, {
            ownerId,
            category: 'google',
            priority: 'high',
            title: 'Google Drive needs attention',
            message: `Drive state is ${status.state}. ${status.detail}`,
            relatedJobId: job.id,
            actionHref: '/integrations',
            dedupeKey: `job:${job.id}:drive-health`,
            metadata: { driveState: status.state },
          });
        }
        return {
          status: 'completed',
          summary: `Drive health checked: ${status.state}. ${status.detail}`,
          output: { state: status.state, connected: status.connected, verified: status.verified },
          externalState: 'not_attempted',
        };
      },
    },
    {
      jobType: 'drive.metadata_maintenance',
      async execute({ ownerId, job }) {
        const status = await deps.drive!.status(ownerId);
        if (!status.connected)
          return {
            status: 'blocked',
            summary: `Drive metadata maintenance is blocked: ${status.detail}`,
            errorCode: 'drive_not_connected',
            retryable: false,
            externalState: 'not_attempted',
          };
        const pageSize =
          typeof record(job.payload).pageSize === 'number'
            ? Number(record(job.payload).pageSize)
            : 100;
        const result = await deps.drive!.syncMetadata(ownerId, pageSize);
        return {
          status: 'completed',
          summary: `Drive metadata maintenance indexed ${result.indexed} of ${result.files} files.`,
          output: result,
          externalState: 'confirmed',
        };
      },
    },

    {
      jobType: 'google.drive.search',
      async execute({ ownerId, job }) {
        try {
          const result = await deps.workspace!.execute(
            ownerId,
            'google.drive.search',
            record(job.payload),
          );
          return {
            status: 'completed',
            summary: result.detail,
            output: result.output,
            externalState: 'confirmed',
          };
        } catch (error) {
          workspaceFailure(error);
        }
      },
    },
    {
      jobType: 'google.drive.upload',
      async execute({ ownerId, job }) {
        requireWorkspaceApproval(job);
        try {
          const payload = record(job.payload);
          const contentBase64 =
            typeof payload.contentBase64 === 'string' ? payload.contentBase64 : '';
          const bytes = new Uint8Array(Buffer.from(contentBase64, 'base64'));
          const result = await deps.workspace!.uploadDriveFile(
            ownerId,
            {
              name: typeof payload.name === 'string' ? payload.name : 'A E upload',
              mimeType:
                typeof payload.mimeType === 'string'
                  ? payload.mimeType
                  : 'application/octet-stream',
              bytes,
              ...(typeof payload.parentId === 'string' ? { parentId: payload.parentId } : {}),
            },
            { idempotencyKey: workspaceKey(job) },
          );
          return {
            status: 'completed',
            summary: result.detail,
            output: { file: result.resource, reused: result.reused, verified: result.verified },
            externalState: 'confirmed',
          };
        } catch (error) {
          workspaceFailure(error);
        }
      },
    },
    {
      jobType: 'google.drive.organise',
      async execute({ ownerId, job }) {
        requireWorkspaceApproval(job);
        try {
          const result = await deps.workspace!.execute(
            ownerId,
            'google.drive.organise',
            record(job.payload),
          );
          return {
            status: 'completed',
            summary: result.detail,
            output: {
              ...result.output,
              resourceId: result.resourceId,
              resourceUrl: result.resourceUrl,
            },
            externalState: 'confirmed',
          };
        } catch (error) {
          workspaceFailure(error);
        }
      },
    },
    {
      jobType: 'google.docs.create',
      async execute({ ownerId, job }) {
        requireWorkspaceApproval(job);
        try {
          const result = await deps.workspace!.execute(
            ownerId,
            'google.docs.create',
            record(job.payload),
            { idempotencyKey: workspaceKey(job) },
          );
          return {
            status: 'completed',
            summary: result.detail,
            output: {
              ...result.output,
              resourceId: result.resourceId,
              resourceUrl: result.resourceUrl,
            },
            externalState: 'confirmed',
          };
        } catch (error) {
          workspaceFailure(error);
        }
      },
    },
    {
      jobType: 'google.docs.update',
      async execute({ ownerId, job }) {
        requireWorkspaceApproval(job);
        try {
          const result = await deps.workspace!.execute(
            ownerId,
            'google.docs.update',
            record(job.payload),
          );
          return {
            status: 'completed',
            summary: result.detail,
            output: {
              ...result.output,
              resourceId: result.resourceId,
              resourceUrl: result.resourceUrl,
            },
            externalState: 'confirmed',
          };
        } catch (error) {
          workspaceFailure(error);
        }
      },
    },
    {
      jobType: 'google.sheets.read',
      async execute({ ownerId, job }) {
        try {
          const result = await deps.workspace!.execute(
            ownerId,
            'google.sheets.read',
            record(job.payload),
          );
          return {
            status: 'completed',
            summary: result.detail,
            output: result.output,
            externalState: 'confirmed',
          };
        } catch (error) {
          workspaceFailure(error);
        }
      },
    },
    {
      jobType: 'google.sheets.update',
      async execute({ ownerId, job }) {
        requireWorkspaceApproval(job);
        try {
          const result = await deps.workspace!.execute(
            ownerId,
            'google.sheets.update',
            record(job.payload),
            { idempotencyKey: workspaceKey(job) },
          );
          return {
            status: 'completed',
            summary: result.detail,
            output: {
              ...result.output,
              resourceId: result.resourceId,
              resourceUrl: result.resourceUrl,
            },
            externalState: 'confirmed',
          };
        } catch (error) {
          workspaceFailure(error);
        }
      },
    },
    {
      jobType: 'google.slides.create',
      async execute({ ownerId, job }) {
        requireWorkspaceApproval(job);
        try {
          const result = await deps.workspace!.execute(
            ownerId,
            'google.slides.create',
            record(job.payload),
            { idempotencyKey: workspaceKey(job) },
          );
          return {
            status: 'completed',
            summary: result.detail,
            output: {
              ...result.output,
              resourceId: result.resourceId,
              resourceUrl: result.resourceUrl,
            },
            externalState: 'confirmed',
          };
        } catch (error) {
          workspaceFailure(error);
        }
      },
    },
    {
      jobType: 'google.slides.update',
      async execute({ ownerId, job }) {
        requireWorkspaceApproval(job);
        try {
          const result = await deps.workspace!.execute(
            ownerId,
            'google.slides.update',
            record(job.payload),
          );
          return {
            status: 'completed',
            summary: result.detail,
            output: {
              ...result.output,
              resourceId: result.resourceId,
              resourceUrl: result.resourceUrl,
            },
            externalState: 'confirmed',
          };
        } catch (error) {
          workspaceFailure(error);
        }
      },
    },
    {
      jobType: 'google.forms.create',
      async execute({ ownerId, job }) {
        requireWorkspaceApproval(job);
        try {
          const result = await deps.workspace!.execute(
            ownerId,
            'google.forms.create',
            record(job.payload),
            { idempotencyKey: workspaceKey(job) },
          );
          return {
            status: 'completed',
            summary: result.detail,
            output: {
              ...result.output,
              resourceId: result.resourceId,
              resourceUrl: result.resourceUrl,
            },
            externalState: 'confirmed',
          };
        } catch (error) {
          workspaceFailure(error);
        }
      },
    },
    {
      jobType: 'google.forms.update',
      async execute({ ownerId, job }) {
        requireWorkspaceApproval(job);
        try {
          const result = await deps.workspace!.execute(
            ownerId,
            'google.forms.update',
            record(job.payload),
          );
          return {
            status: 'completed',
            summary: result.detail,
            output: {
              ...result.output,
              resourceId: result.resourceId,
              resourceUrl: result.resourceUrl,
            },
            externalState: 'confirmed',
          };
        } catch (error) {
          workspaceFailure(error);
        }
      },
    },
    {
      jobType: 'google.forms.responses',
      async execute({ ownerId, job }) {
        try {
          const result = await deps.workspace!.execute(
            ownerId,
            'google.forms.responses',
            record(job.payload),
          );
          return {
            status: 'completed',
            summary: result.detail,
            output: result.output,
            externalState: 'confirmed',
          };
        } catch (error) {
          workspaceFailure(error);
        }
      },
    },
    {
      jobType: 'google.workspace.verify',
      async execute({ ownerId, job }) {
        try {
          const result = await deps.workspace!.execute(
            ownerId,
            'google.workspace.verify',
            record(job.payload),
          );
          return {
            status: 'completed',
            summary: result.detail,
            output: result.output,
            externalState: 'confirmed',
          };
        } catch (error) {
          workspaceFailure(error);
        }
      },
    },
    {
      jobType: 'integration.health_check',
      async execute({ ownerId, job }) {
        const requested = Array.isArray(record(job.payload).services)
          ? (record(job.payload).services as string[])
          : ['gemini', 'drive', 'google', 'research', 'development', 'browser'];
        const lines: string[] = [];
        const issues: string[] = [];
        if (requested.includes('gemini')) {
          const provider = await deps.provider!.status();
          lines.push(`Gemini: ${provider.state}. ${provider.detail}`);
          if (!provider.usable) issues.push('Gemini is not usable.');
        }
        if (requested.includes('drive')) {
          const drive = await deps.drive!.status(ownerId);
          lines.push(`Drive: ${drive.state}. ${drive.detail}`);
          if (['expired', 'revoked', 'error'].includes(drive.state))
            issues.push('Drive needs attention.');
        }
        if (requested.includes('google')) {
          const google = await deps.google!.status(ownerId);
          lines.push(
            google.account.connected
              ? `Google account: connected${google.account.email ? ` as ${google.account.email}` : ''}.`
              : 'Google account: not connected.',
          );
          if (google.account.expired || google.account.revoked)
            issues.push('Google access is expired or revoked.');
        }
        if (requested.includes('research')) {
          try {
            const research = await deps.research!.status(ownerId);
            lines.push(
              `Research storage: ${research.storage.state}. Search provider: ${research.searchProvider.state}.`,
            );
            if (research.searchProvider.configured && !research.searchProvider.available)
              issues.push('Research search is configured but unavailable.');
          } catch {
            lines.push('Research: status unavailable.');
          }
        }
        if (requested.includes('development')) {
          try {
            const development = await deps.development!.status();
            lines.push(
              `Development storage: ${development.storage.state}. Preview: ${development.preview.state}.`,
            );
          } catch {
            lines.push('Development: status unavailable.');
          }
        }
        if (requested.includes('browser')) {
          try {
            const browser = await deps.browser!.status();
            lines.push(`Browser runtime: ${browser.state}. ${browser.detail}`);
            if (browser.state !== 'ready') issues.push('Browser runtime is not ready.');
          } catch {
            lines.push('Browser: status unavailable.');
          }
        }
        if (requested.includes('credentials')) {
          try {
            const health = await (deps.vault ?? getVaultService()).providerHealth(ownerId);
            const configured = health.filter((entry) => entry.configured);
            lines.push(
              `Credential providers: ${configured.length}/${health.length} configured, ${health.filter((entry) => entry.verified).length} verified.`,
            );
            for (const entry of configured) {
              lines.push(`${entry.name}: ${entry.state}. ${entry.detail}`);
              if (entry.state === 'AUTH_FAILED' || entry.state === 'PROVIDER_UNAVAILABLE') {
                issues.push(`${entry.name} needs credential attention.`);
              }
            }
          } catch {
            lines.push('Credential providers: status unavailable.');
          }
        }
        if (issues.length)
          await notify(deps, {
            ownerId,
            category: 'system',
            priority: 'high',
            title: 'Integration health check found issues',
            message: issues.join('\n'),
            relatedJobId: job.id,
            actionHref: '/integrations',
            dedupeKey: `job:${job.id}:integration-health`,
            metadata: { issues },
          });
        return {
          status: 'completed',
          summary: issues.length
            ? `Health check found ${issues.length} issue(s).`
            : 'All checked integrations are in their reported states.',
          output: { lines, issues },
          externalState: 'not_attempted',
        };
      },
    },
    {
      jobType: 'workspace.check',
      async execute({ ownerId, job }) {
        const workspaceId =
          typeof record(job.payload).workspaceId === 'string'
            ? String(record(job.payload).workspaceId)
            : null;
        if (workspaceId) {
          const workspace = await deps.development!.getWorkspace(ownerId, workspaceId);
          if (!workspace)
            throw new JobExecutionError(
              'workspace_not_found',
              'The workspace was not found.',
              false,
            );
          return {
            status: 'completed',
            summary: `Workspace ${workspace.name} is ${workspace.status}.`,
            output: { workspaceId, status: workspace.status },
            externalState: 'not_attempted',
          };
        }
        const list = await deps.development!.listWorkspaces(ownerId, { limit: 50 });
        return {
          status: 'completed',
          summary: `${list.total} workspace${list.total === 1 ? '' : 's'} checked.`,
          output: {
            total: list.total,
            workspaces: list.items.map((entry) => ({
              id: entry.id,
              name: entry.name,
              status: entry.status,
            })),
          },
          externalState: 'not_attempted',
        };
      },
    },
    {
      jobType: 'automation.owner_approved',
      async execute({ ownerId, job }) {
        const payload = record(job.payload);
        const actionTitle =
          typeof payload.actionTitle === 'string'
            ? payload.actionTitle
            : 'Owner-approved automation';
        const actionSummary =
          typeof payload.actionSummary === 'string' ? payload.actionSummary : '';
        await notify(deps, {
          ownerId,
          category: 'job',
          priority: 'normal',
          title: 'Approved automation completed',
          message: `${actionTitle}: ${actionSummary}`,
          relatedJobId: job.id,
          actionHref: '/jobs',
          dedupeKey: `job:${job.id}:approved-automation`,
          metadata: { jobId: job.id },
        });
        return {
          status: 'completed',
          summary: `Owner-approved automation completed: ${actionTitle}.`,
          output: { actionTitle },
          externalState: 'not_attempted',
        };
      },
    },
    {
      jobType: 'skillforge.skill.activate',
      async execute({ ownerId, job }) {
        if (!job.approvalRequired || job.approvalStatus !== 'approved') {
          throw new JobExecutionError(
            'approval_required',
            'Skill activation requires explicit owner approval for its exact version and validation.',
            false,
          );
        }
        const payload = record(job.payload);
        const skillId = typeof payload.skillId === 'string' ? payload.skillId : '';
        const version = Number(payload.version ?? 0);
        try {
          const detail = await getSkillforgeService().get(ownerId, skillId);
          const target = detail?.versions.find((entry) => entry.version === version);
          if (!target?.validation || target.validation.validationHash !== payload.validationHash) {
            throw new JobExecutionError(
              'validation_changed',
              'The approved validation no longer matches this version. Validate again.',
              false,
            );
          }
          await getSkillforgeService().activateVersion(ownerId, skillId, version, job.id);
          return {
            status: 'completed',
            summary: `Skill ${skillId} version ${version} is active.`,
            output: { skillId, version },
            externalState: 'not_attempted',
          };
        } catch (error) {
          if (error instanceof JobExecutionError) throw error;
          throw new JobExecutionError(
            'skill_activation_failed',
            error instanceof Error ? error.message : 'Skill activation failed.',
            false,
          );
        }
      },
    },
    {
      jobType: 'skillforge.skill.rollback',
      async execute({ ownerId, job }) {
        if (!job.approvalRequired || job.approvalStatus !== 'approved') {
          throw new JobExecutionError(
            'approval_required',
            'Skill rollback requires explicit owner approval for the exact target version.',
            false,
          );
        }
        const payload = record(job.payload);
        const skillId = typeof payload.skillId === 'string' ? payload.skillId : '';
        const version = Number(payload.version ?? 0);
        try {
          await getSkillforgeService().rollbackVersion(ownerId, skillId, version, job.id);
          return {
            status: 'completed',
            summary: `Skill ${skillId} rolled back to version ${version}.`,
            output: { skillId, version },
            externalState: 'not_attempted',
          };
        } catch (error) {
          throw new JobExecutionError(
            'skill_rollback_failed',
            error instanceof Error ? error.message : 'Skill rollback failed.',
            false,
          );
        }
      },
    },
    {
      jobType: 'skillforge.skill.run',
      async execute({ ownerId, job }) {
        if (!job.approvalRequired || job.approvalStatus !== 'approved') {
          throw new JobExecutionError(
            'approval_required',
            'Skill execution requires explicit owner approval for its exact input.',
            false,
          );
        }
        const payload = record(job.payload);
        const skillId = typeof payload.skillId === 'string' ? payload.skillId : '';
        const version = typeof payload.version === 'number' ? payload.version : null;
        const input = record(payload.input);
        try {
          const result = await getSkillforgeService().executeRun(ownerId, skillId, version, input, {
            jobId: job.id,
          });
          return {
            status: 'completed',
            summary: `Skill ${skillId} completed with a schema-verified output.`,
            output: result.output,
            externalState: 'not_attempted',
          };
        } catch (error) {
          throw new JobExecutionError(
            'skill_execution_failed',
            error instanceof Error ? error.message : 'Skill execution failed.',
            false,
          );
        }
      },
    },
    {
      jobType: 'vigil.security.scan',
      async execute({ ownerId }) {
        try {
          const result = await deps.vigil!.runScan(ownerId);
          return {
            status: 'completed',
            summary: `VIGIL scan evaluated ${result.rulesEvaluated} rule(s), created ${result.alertsCreated} alert(s) and opened ${result.incidentsCreated} incident(s).`,
            output: { ...result },
            externalState: 'not_attempted',
          };
        } catch (error) {
          throw new JobExecutionError(
            'vigil_scan_failed',
            error instanceof Error ? error.message : 'VIGIL security scan failed.',
            false,
          );
        }
      },
    },
    {
      jobType: 'vigil.dependencies.scan',
      async execute({ ownerId }) {
        try {
          const result = await deps.vigil!.scanDependencies(ownerId);
          return {
            status: result.status === 'completed' ? 'completed' : 'failed',
            summary:
              result.status === 'completed'
                ? `Dependency audit completed with ${result.counts.total} vulnerability record(s).`
                : `Dependency audit failed: ${result.errorDetail ?? 'unknown error'}.`,
            output: {
              scanId: result.id,
              counts: result.counts,
              newVulnerabilityKeys: result.newVulnerabilityKeys.length,
            },
            externalState: 'not_attempted',
          };
        } catch (error) {
          throw new JobExecutionError(
            'vigil_dependency_scan_failed',
            error instanceof Error ? error.message : 'Dependency audit failed.',
            false,
          );
        }
      },
    },
    {
      jobType: 'vigil.retention.prune',
      async execute({ ownerId, job }) {
        if (!job.approvalRequired || job.approvalStatus !== 'approved') {
          throw new JobExecutionError(
            'approval_required',
            'VIGIL retention cleanup requires explicit owner approval for its exact retention values.',
            false,
          );
        }
        const payload = record(job.payload);
        const eventRetentionDays = Number(payload.eventRetentionDays ?? 0);
        const anomalyRetentionDays = Number(payload.anomalyRetentionDays ?? 0);
        const dependencyRetentionDays = Number(payload.dependencyRetentionDays ?? 0);
        try {
          const result = await deps.vigil!.pruneRetention(
            ownerId,
            { eventRetentionDays, anomalyRetentionDays, dependencyRetentionDays },
            job.id,
          );
          return {
            status: 'completed',
            summary: `VIGIL retention removed ${result.deletedAuditEvents} VIGIL event(s), ${result.deletedAnomalies} anomaly record(s) and ${result.deletedDependencyScans} dependency scan(s). Incident evidence was preserved.`,
            output: { ...result },
            externalState: 'not_attempted',
          };
        } catch (error) {
          throw new JobExecutionError(
            'vigil_retention_failed',
            error instanceof Error ? error.message : 'VIGIL retention cleanup failed.',
            false,
          );
        }
      },
    },
    {
      jobType: 'vigil.response.revoke_session',
      async execute({ ownerId, job }) {
        return executeVigilResponse(ownerId, job, deps.vigil!);
      },
    },
    {
      jobType: 'vigil.response.suspend_skill',
      async execute({ ownerId, job }) {
        return executeVigilResponse(ownerId, job, deps.vigil!);
      },
    },
    {
      jobType: 'vigil.response.pause_job',
      async execute({ ownerId, job }) {
        return executeVigilResponse(ownerId, job, deps.vigil!);
      },
    },
    {
      jobType: 'vigil.response.disconnect_integration',
      async execute({ ownerId, job }) {
        return executeVigilResponse(ownerId, job, deps.vigil!);
      },
    },

    {
      jobType: 'multimodal.image.generate',
      async execute({ ownerId, job, signal, reportProgress }) {
        const payload = record(job.payload);
        const conversationId =
          job.conversationId ??
          (typeof payload.conversationId === 'string' ? payload.conversationId : null);
        const prompt = stringValue(payload.prompt);
        if (!conversationId || !prompt) {
          throw new JobExecutionError(
            'invalid_payload',
            'A conversation and prompt are required.',
            false,
          );
        }
        await reportProgress('Sending the image request to the configured provider.', {
          stage: 'provider_request',
        });
        try {
          const result = await deps.multimodal!.generateImage({
            ownerId,
            conversationId,
            prompt,
            aspectRatio: stringValue(payload.aspectRatio, '1:1'),
            numberOfImages: positiveInteger(payload.numberOfImages),
            generationJobId: job.id,
            signal,
          });
          return {
            status: 'completed',
            summary: `Generated ${result.assets.length} image${result.assets.length === 1 ? '' : 's'} with ${result.model}.`,
            output: {
              provider: result.provider,
              model: result.model,
              assets: result.assets.map((entry) => entry.asset),
            },
            externalState: 'confirmed',
          };
        } catch (error) {
          throw new JobExecutionError(
            signal.aborted ? 'cancelled' : 'multimodal_image_failed',
            error instanceof Error ? error.message : 'Image generation failed.',
            false,
          );
        }
      },
    },
    {
      jobType: 'multimodal.image.edit',
      async execute({ ownerId, job, signal, reportProgress }) {
        const payload = record(job.payload);
        const conversationId =
          job.conversationId ??
          (typeof payload.conversationId === 'string' ? payload.conversationId : null);
        if (!conversationId) {
          throw new JobExecutionError('invalid_payload', 'A conversation is required.', false);
        }
        const sourceAttachmentId = stringValue(payload.sourceAttachmentId);
        const prompt = stringValue(payload.prompt);
        if (!sourceAttachmentId || !prompt) {
          throw new JobExecutionError(
            'invalid_payload',
            'A source image attachment and prompt are required.',
            false,
          );
        }
        await reportProgress('Sending the edit request to the configured provider.', {
          stage: 'provider_request',
        });
        try {
          const result = await deps.multimodal!.editImage({
            ownerId,
            conversationId,
            prompt,
            aspectRatio: stringValue(payload.aspectRatio, '1:1'),
            numberOfImages: 1,
            sourceAttachmentId,
            generationJobId: job.id,
            signal,
          });
          return {
            status: 'completed',
            summary: `Created an edited image version with ${result.model}.`,
            output: {
              provider: result.provider,
              model: result.model,
              assets: result.assets.map((entry) => entry.asset),
            },
            externalState: 'confirmed',
          };
        } catch (error) {
          throw new JobExecutionError(
            signal.aborted ? 'cancelled' : 'multimodal_image_edit_failed',
            error instanceof Error ? error.message : 'Image editing failed.',
            false,
          );
        }
      },
    },
    {
      jobType: 'multimodal.audio.transcribe',
      async execute({ ownerId, job }) {
        const payload = record(job.payload);
        const attachmentId = stringValue(payload.attachmentId);
        if (!attachmentId) {
          throw new JobExecutionError('invalid_payload', 'An audio attachment is required.', false);
        }
        try {
          const result = await deps.analyseAttachment!({
            ownerId,
            attachmentId,
            mode: 'transcribe',
          });
          return {
            status: 'completed',
            summary: `Transcribed audio with ${result.model}.`,
            output: {
              attachmentId,
              provider: result.provider,
              model: result.model,
              chars: result.text.length,
            },
            externalState: 'confirmed',
          };
        } catch (error) {
          throw new JobExecutionError(
            'multimodal_transcription_failed',
            error instanceof Error ? error.message : 'Audio transcription failed.',
            false,
          );
        }
      },
    },
    {
      jobType: 'video.narration.generate',
      async execute({ ownerId, job, signal, reportProgress }) {
        const payload = record(job.payload);
        const projectId = stringValue(payload.projectId);
        const scriptId = stringValue(payload.scriptId);
        const voice = stringValue(payload.voice);
        const language = stringValue(payload.language);
        if (!projectId || !scriptId || !voice) {
          throw new JobExecutionError(
            'invalid_payload',
            'A project, script and voice are required.',
            false,
          );
        }
        await reportProgress('Sending the narration script to the configured speech provider.', {
          stage: 'provider_request',
        });
        try {
          const result = await deps.video!.generateNarrationAudio({
            ownerId,
            projectId,
            scriptId,
            voice,
            language: language || undefined,
            jobId: job.id,
            signal,
          });
          return {
            status: 'completed',
            summary: result.reused
              ? `Reused the validated narration audio already stored for this job.`
              : `Generated ${result.audio.durationSeconds?.toFixed(1) ?? 'verified'}s of narration with ${result.model}.`,
            output: {
              projectId,
              scriptId,
              audio: result.audio,
              provider: result.provider,
              model: result.model,
              reused: result.reused,
            },
            externalState: 'confirmed',
          };
        } catch (error) {
          throw new JobExecutionError(
            signal.aborted ? 'cancelled' : 'video_narration_generation_failed',
            error instanceof Error ? error.message : 'Narration audio generation failed.',
            false,
          );
        }
      },
    },
    {
      jobType: 'credential.provider_validate',
      async execute({ ownerId, job }) {
        const providerId = stringValue(record(job.payload).providerId);
        if (!providerId) {
          throw new JobExecutionError('invalid_payload', 'A provider id is required.', false);
        }
        const provider = await (deps.vault ?? getVaultService()).validateProvider(
          ownerId,
          providerId,
        );
        return {
          status: 'completed',
          summary: `${provider.name}: ${provider.state}. ${provider.detail}`,
          output: {
            providerId: provider.providerId,
            state: provider.state,
            verified: provider.verified,
            configured: provider.configured,
          },
          externalState: provider.verified ? 'confirmed' : 'not_attempted',
        };
      },
    },
    {
      jobType: 'game.build',
      async execute({ ownerId, job, signal, reportProgress }) {
        const payload = record(job.payload);
        const projectId = stringValue(payload.projectId);
        const buildId = stringValue(payload.buildId);
        if (!projectId || !buildId) {
          throw new JobExecutionError(
            'invalid_payload',
            'A game project and build id are required.',
            false,
          );
        }
        if (signal.aborted) {
          throw new JobExecutionError('cancelled', 'The game build was cancelled.', false);
        }
        await reportProgress('Validating the saved game version and embedding assets.', {
          stage: 'game_build',
        });
        try {
          const build = await deps.game!.runBuild(ownerId, projectId, buildId);
          return {
            status: 'completed',
            summary: `Game build completed (${Math.round(build.sizeBytes / 1024)} KiB).`,
            output: {
              projectId,
              buildId,
              sizeBytes: build.sizeBytes,
              sha256: build.sha256,
            },
            externalState: 'confirmed',
          };
        } catch (error) {
          throw new JobExecutionError(
            signal.aborted ? 'cancelled' : 'game_build_failed',
            error instanceof Error ? error.message : 'The game build failed.',
            false,
          );
        }
      },
    },
    {
      jobType: 'finance.recurring_cost.due',
      async execute({ ownerId, job, reportProgress }) {
        const payload = record(job.payload);
        const recurringCostId = stringValue(payload.recurringCostId);
        if (!recurringCostId) {
          throw new JobExecutionError('invalid_payload', 'A recurring cost id is required.', false);
        }
        await reportProgress('Checking the recorded recurring cost.');
        const { getBusinessOperationsService } = await import('@/lib/modules/business-operations');
        const operations = getBusinessOperationsService();
        const cost = await operations.getRecurringCost(ownerId, recurringCostId);
        if (!cost) {
          return {
            status: 'completed',
            summary: 'Skipped because the recurring cost no longer exists.',
            output: { recurringCostId, skipped: true, reason: 'not_found' },
            externalState: 'not_attempted',
          };
        }
        if (cost.status !== 'active') {
          return {
            status: 'completed',
            summary: 'Skipped because the recurring cost is not active.',
            output: { recurringCostId, skipped: true, reason: 'inactive' },
            externalState: 'not_attempted',
          };
        }
        const today = new Date().toISOString().slice(0, 10);
        if (cost.nextDueOn.slice(0, 10) > today) {
          return {
            status: 'completed',
            summary: 'Skipped because the recurring cost is not due yet.',
            output: { recurringCostId, skipped: true, reason: 'not_due' },
            externalState: 'not_attempted',
          };
        }
        await notify(deps, {
          ownerId,
          category: 'reminder',
          priority: 'high',
          title: `Recurring cost due: ${cost.vendor}`,
          message: `${cost.category} is expected on ${cost.nextDueOn}. Expected amount: ${cost.expectedAmountMinor} ${cost.currency} minor units. A E has not initiated a payment.`,
          actionHref: '/business-operations',
          dedupeKey: `finance-recurring-${cost.id}-${cost.nextDueOn}`,
          metadata: {
            recurringCostId: cost.id,
            expectedAmountMinor: cost.expectedAmountMinor,
            currency: cost.currency,
            paymentInitiated: false,
          },
        });
        const advanced = await operations.advanceRecurringCostReminder(
          ownerId,
          cost.id,
          cost.nextDueOn,
        );
        return {
          status: 'completed',
          summary: `Recurring cost reminder delivered for ${cost.vendor}. No payment was initiated.`,
          output: {
            recurringCostId: cost.id,
            expectedAmountMinor: cost.expectedAmountMinor,
            currency: cost.currency,
            nextDueOn: advanced.nextDueOn,
            paymentInitiated: false,
          },
          externalState: 'not_attempted',
        };
      },
    },
    {
      jobType: 'growth.integration.sync',
      async execute({ ownerId, job, reportProgress }) {
        const payload = record(job.payload);
        const connectionId = stringValue(payload.connectionId);
        if (!connectionId) {
          throw new JobExecutionError(
            'invalid_payload',
            'A growth integration connection id is required.',
            false,
          );
        }
        await reportProgress('Synchronising verified growth source.');
        const { getGrowthOperationsService, GrowthSyncBusyError } =
          await import('@/lib/modules/growth-operations');
        let run;
        try {
          run = await getGrowthOperationsService().syncExternalSource(ownerId, connectionId, {
            ...(typeof payload.startDate === 'string' ? { startDate: payload.startDate } : {}),
            ...(typeof payload.endDate === 'string' ? { endDate: payload.endDate } : {}),
            ...(payload.mode === 'manual' ||
            payload.mode === 'scheduled' ||
            payload.mode === 'backfill'
              ? { mode: payload.mode }
              : {}),
          });
        } catch (error) {
          if (error instanceof GrowthSyncBusyError) {
            return {
              status: 'completed',
              summary:
                'Skipped this scheduled run because the previous sync for the same source was still running.',
              output: { connectionId, skipped: true, reason: 'sync_in_progress' },
              externalState: 'not_attempted',
            };
          }
          if (error instanceof WorkspaceError) {
            throw new JobExecutionError(error.providerCode, error.message, error.retryable);
          }
          if (error instanceof ConflictError) {
            throw new JobExecutionError('growth_connection_not_ready', error.message, false);
          }
          throw new JobExecutionError(
            'growth_sync_failed',
            error instanceof Error ? error.message : 'The growth provider sync did not complete.',
            true,
          );
        }
        if (run.status === 'failed') {
          const retryable = ['rate_limited', 'provider_unavailable', 'transport_failed'].includes(
            run.errorCode ?? '',
          );
          throw new JobExecutionError(
            run.errorCode ?? 'growth_sync_failed',
            run.errorDetail ?? 'The growth provider sync did not complete.',
            retryable,
          );
        }
        return {
          status: 'completed',
          summary:
            run.status === 'partial'
              ? `Growth sync completed partially: ${run.recordsWritten} observation(s) written, ${run.warnings.length} section warning(s).`
              : `Growth sync completed: ${run.recordsWritten} observation(s) written, ${run.recordsDeduplicated} duplicate(s) skipped.`,
          output: {
            connectionId,
            runId: run.id,
            status: run.status,
            errorCode: run.errorCode,
            recordsRead: run.recordsRead,
            recordsWritten: run.recordsWritten,
            recordsDeduplicated: run.recordsDeduplicated,
            partial: run.partial,
          },
          externalState: 'not_attempted',
        };
      },
    },
    {
      jobType: 'growth.integration.backfill',
      async execute({ ownerId, job, reportProgress }) {
        const payload = record(job.payload);
        const backfillId = stringValue(payload.backfillId);
        if (!backfillId) {
          throw new JobExecutionError(
            'invalid_payload',
            'A growth backfill id is required.',
            false,
          );
        }
        await reportProgress('Processing one bounded historical backfill chunk.');
        const { getGrowthOperationsService } = await import('@/lib/modules/growth-operations');
        try {
          const result = await getGrowthOperationsService().runBackfillStep(ownerId, backfillId);
          if (result.backfill.status === 'failed') {
            const retryable = ['rate_limited', 'provider_unavailable', 'transport_failed'].includes(
              result.backfill.errorCode ?? '',
            );
            throw new JobExecutionError(
              result.backfill.errorCode ?? 'growth_backfill_failed',
              result.backfill.errorDetail ?? 'The growth backfill chunk did not complete.',
              retryable,
            );
          }
          return {
            status: 'completed',
            summary: result.complete
              ? `Growth backfill ${result.backfill.status}: ${result.backfill.completedDays}/${result.backfill.totalDays} day(s) processed, ${result.backfill.recordsWritten} observation(s) written.`
              : `Growth backfill chunk completed: ${result.backfill.completedDays}/${result.backfill.totalDays} day(s) processed. The next chunk is queued.`,
            output: {
              backfillId,
              status: result.backfill.status,
              complete: result.complete,
              completedDays: result.backfill.completedDays,
              totalDays: result.backfill.totalDays,
              recordsWritten: result.backfill.recordsWritten,
            },
            externalState: 'not_attempted',
          };
        } catch (error) {
          if (error instanceof JobExecutionError) throw error;
          if (error instanceof WorkspaceError) {
            throw new JobExecutionError(error.providerCode, error.message, error.retryable);
          }
          if (error instanceof ConflictError) {
            throw new JobExecutionError('growth_backfill_not_ready', error.message, false);
          }
          throw new JobExecutionError(
            'growth_backfill_failed',
            error instanceof Error ? error.message : 'The growth backfill chunk did not complete.',
            true,
          );
        }
      },
    },
    {
      jobType: 'business.execution.run',
      async execute({ ownerId, job, signal, reportProgress }) {
        const executionId = stringValue(record(job.payload).executionId);
        if (!executionId) {
          throw new JobExecutionError(
            'invalid_payload',
            'A business execution id is required.',
            false,
          );
        }
        const { getBusinessExecutionService } = await import('@/lib/modules/business-execution');
        const result = await getBusinessExecutionService().runExecution(ownerId, executionId, {
          jobId: job.id,
          workerId: `job:${job.id}`,
          signal,
          reportProgress: async (detail, data) => {
            await reportProgress(detail, data);
          },
        });
        if (result.retryableFailure) {
          throw new JobExecutionError('execution_step_retryable', result.detail, true);
        }
        return {
          status: result.status === 'completed' ? 'completed' : 'failed',
          summary: result.detail,
          output: { executionId, status: result.status },
          externalState: result.externalState,
          ...(result.status === 'completed' ? {} : { errorCode: result.status }),
        };
      },
    },
    {
      jobType: 'system.retention',
      async execute({ ownerId }) {
        const notifications = await deps.notifications!.prune(ownerId);
        const cutoff = new Date(Date.now() - 90 * 86_400_000).toISOString();
        const jobs = await deps.jobs!.prune(ownerId, cutoff);
        const outbox = await deps.outbox!.prune(cutoff, cutoff);
        return {
          status: 'completed',
          summary: `Retention removed ${notifications} notification(s), ${jobs} job(s) and ${outbox} outbox event(s).`,
          output: { notifications, jobs, outbox },
          externalState: 'not_attempted',
        };
      },
    },
  ];

  return new Map(handlers.map((handler) => [handler.jobType, handler]));
}

let defaultHandlers: Map<string, JobHandler> | null = null;
export function getJobHandlers(): Map<string, JobHandler> {
  if (!defaultHandlers) {
    try {
      defaultHandlers = createJobHandlers();
    } catch (error) {
      logger.error('jobs.handlers_unavailable', { error });
      defaultHandlers = new Map();
    }
  }
  return defaultHandlers;
}
export function resetJobHandlersForTests(): void {
  defaultHandlers = null;
}
export type { JobExecutionResult };
