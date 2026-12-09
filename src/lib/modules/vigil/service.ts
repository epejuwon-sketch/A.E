import { createHash } from 'node:crypto';

import {
  getOwnerService,
  type AccountEvent,
  type OwnerProfile,
  type OwnerService,
  type OwnerSessionView,
} from '@/lib/modules/account';
import {
  listCapabilities,
  type CapabilityContext,
  type CapabilityRecord,
} from '@/lib/modules/capabilities';
import { readCaravanLinkStatus, type CaravanLinkStatus } from '@/lib/modules/caravan';
import { getBrowserService } from '@/lib/modules/browser';
import { getDevelopmentService } from '@/lib/modules/development/workspace/service';
import { getDriveService, type DriveStatus } from '@/lib/modules/google-drive';
import {
  getGoogleCloudService,
  googleCloudCapabilityContext,
  type CloudStatus,
} from '@/lib/modules/google-cloud';
import {
  getGoogleDigitalService,
  googleDigitalCapabilityContext,
  type DigitalStatus,
} from '@/lib/modules/google-digital';
import { getGoogleIntegrationService, type GoogleIntegrationStatus } from '@/lib/modules/google';
import {
  getPersonalService,
  personalCapabilityContext,
  type PersonalStatus,
} from '@/lib/modules/google-personal';
import {
  getWorkspaceService,
  workspaceCapabilityContext,
  type WorkspaceStatus,
} from '@/lib/modules/google-workspace';
import { getDefaultProvider, type ProviderStatus } from '@/lib/modules/intelligence';
import { REGISTERED_JOB_TYPES } from '@/lib/modules/jobs/registry';
import type { CreateJobInput, JobRecord, JobSystemStatus } from '@/lib/modules/jobs/types';
import { getNotificationService, type NotificationService } from '@/lib/modules/notifications';
import { getResearchService, type ResearchStatusSummary } from '@/lib/modules/research';
import {
  getSkillforgeService,
  skillNeedsProvider,
  type SkillSummary,
  type SkillforgeStatus,
} from '@/lib/modules/skillforge';
import {
  createEnvelope,
  WATERFLOW_TOPICS,
  waterflow,
  type WaterflowBus,
} from '@/lib/modules/waterflow';
import { getEnvStatus, type EnvStatus } from '@/lib/platform/env';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';

import {
  DETECTION_RULES,
  RESPONSE_ACTION_BY_ACTION,
  SEVERITY_WEIGHT,
  VIGIL_RECOMMENDATIONS,
} from './catalog';
import {
  auditFailureDetail,
  defaultDependencyAuditRunner,
  lockfileHash,
  parseNpmAudit,
  type DependencyAuditRunner,
} from './dependencies';
import { normaliseAuditEvent, normaliseOutboxEvent } from './events';
import {
  buildIntegrationSecurityReport,
  buildPermissionInventory,
  highestSeverity,
} from './governance';
import { buildSecurityPosture, postureFingerprint, type PostureSources } from './posture';
import { sanitiseEvidence, sanitiseSecurityText } from './redaction';
import { createVigilRepository, type VigilRepository } from './repository';
import {
  INCIDENT_STATUSES,
  type DependencyScan,
  type IncidentFilters,
  type IncidentPage,
  type IncidentStatus,
  type IntegrationSecurityReport,
  type PermissionInventory,
  type ResponseAction,
  type RetentionResult,
  type ScanResult,
  type SecurityAnomaly,
  type SecurityEvent,
  type SecurityEventFilters,
  type SecurityEventInput,
  type SecurityEventPage,
  type SecurityIncident,
  type SecurityIncidentDetail,
  type SecuritySeverity,
  type VigilDashboard,
  type VigilResponse,
  type VigilSettings,
  type VigilSettingsUpdate,
} from './types';

const DAY_MS = 86_400_000;

export interface VigilSources {
  generatedAt: string;
  env: EnvStatus;
  profile: OwnerProfile | null;
  activity: AccountEvent[];
  sessions: OwnerSessionView[];
  provider: ProviderStatus | null;
  google: GoogleIntegrationStatus | null;
  drive: DriveStatus | null;
  cloud: CloudStatus | null;
  digital: DigitalStatus | null;
  workspace: WorkspaceStatus | null;
  personal: PersonalStatus | null;
  development: Awaited<ReturnType<ReturnType<typeof getDevelopmentService>['status']>> | null;
  skillforge: SkillforgeStatus | null;
  skills: SkillSummary[];
  skillHistory: Awaited<ReturnType<VigilRepository['listSkillPermissionHistory']>>;
  jobs: JobSystemStatus | null;
  browser: Awaited<ReturnType<ReturnType<typeof getBrowserService>['status']>> | null;
  research: ResearchStatusSummary | null;
  caravan: CaravanLinkStatus | null;
  dependencies: DependencyScan[];
}

export interface VigilServiceOptions {
  repository?: VigilRepository;
  owner?: Pick<
    OwnerService,
    'ensureProfile' | 'getProfile' | 'sessions' | 'activity' | 'recordEvent' | 'revokeSession'
  >;
  provider?: Pick<ReturnType<typeof getDefaultProvider>, 'status'>;
  google?: Pick<ReturnType<typeof getGoogleIntegrationService>, 'status' | 'disconnect'>;
  drive?: Pick<ReturnType<typeof getDriveService>, 'status'>;
  cloud?: Pick<ReturnType<typeof getGoogleCloudService>, 'status'>;
  digital?: Pick<ReturnType<typeof getGoogleDigitalService>, 'status'>;
  workspace?: Pick<ReturnType<typeof getWorkspaceService>, 'status'>;
  personal?: Pick<ReturnType<typeof getPersonalService>, 'status'>;
  development?: Pick<ReturnType<typeof getDevelopmentService>, 'status'>;
  skillforge?: Pick<ReturnType<typeof getSkillforgeService>, 'status' | 'list' | 'get' | 'suspend'>;
  notifications?: Pick<NotificationService, 'create'>;
  bus?: Pick<WaterflowBus, 'publish'>;
  queueJob?: (input: CreateJobInput) => Promise<{ job: JobRecord; deduplicated: boolean }>;
  pauseJob?: (ownerId: string, jobId: string) => Promise<JobRecord>;
  env?: EnvStatus;
  dependencyRunner?: DependencyAuditRunner;
  cwd?: string;
  now?: () => Date;
  sourceLoader?: (ownerId: string, currentSessionId: string) => Promise<VigilSources>;
}

export interface CreateIncidentRequest {
  title: string;
  description: string;
  severity: SecuritySeverity;
  affectedResources?: string[];
  sourceEventIds?: string[];
  recommendedContainment?: string[];
}

export interface UpdateIncidentRequest {
  status?: IncidentStatus;
  severity?: SecuritySeverity;
  assignedOwner?: string | null;
  falsePositiveReason?: string | null;
  resolutionSummary?: string | null;
  note?: string;
  escalate?: boolean;
}

export interface RequestResponseInput {
  action: ResponseAction;
  targetId: string;
  actingSessionId: string;
  reason: string;
}

export interface ApprovedResponseJob {
  jobId: string;
  jobType: string;
  payload: Record<string, unknown>;
  approvalRequired: boolean;
  approvalStatus: string;
}

export interface VigilService {
  dashboard(ownerId: string, currentSessionId: string): Promise<VigilDashboard>;
  events(ownerId: string, filters?: SecurityEventFilters): Promise<SecurityEventPage>;
  incidents(ownerId: string, filters?: IncidentFilters): Promise<IncidentPage>;
  incident(ownerId: string, incidentId: string): Promise<SecurityIncidentDetail | null>;
  createIncident(ownerId: string, input: CreateIncidentRequest): Promise<SecurityIncident>;
  updateIncident(
    ownerId: string,
    incidentId: string,
    input: UpdateIncidentRequest,
  ): Promise<SecurityIncident>;
  requestResponse(
    ownerId: string,
    incidentId: string,
    input: RequestResponseInput,
  ): Promise<VigilResponse>;
  executeApprovedResponse(ownerId: string, job: ApprovedResponseJob): Promise<string>;
  runScan(ownerId: string): Promise<ScanResult>;
  dependencies(ownerId: string): Promise<{
    latest: DependencyScan | null;
    recent: DependencyScan[];
  }>;
  scanDependencies(ownerId: string): Promise<DependencyScan>;
  settings(ownerId: string): Promise<VigilSettings>;
  updateSettings(ownerId: string, update: VigilSettingsUpdate): Promise<VigilSettings>;
  pruneRetention(
    ownerId: string,
    retention: {
      eventRetentionDays: number;
      anomalyRetentionDays: number;
      dependencyRetentionDays: number;
    },
    actor: string,
  ): Promise<RetentionResult>;
  ingestEvent(ownerId: string, input: SecurityEventInput, requestId?: string | null): Promise<void>;
}

function iso(now: Date): string {
  return now.toISOString();
}

function cutoff(now: Date, days: number): string {
  return new Date(now.getTime() - days * DAY_MS).toISOString();
}

function maxSeverity(a: SecuritySeverity, b: SecuritySeverity): SecuritySeverity {
  return SEVERITY_WEIGHT[a] >= SEVERITY_WEIGHT[b] ? a : b;
}

interface AnomalyRaiseResult {
  anomaly: SecurityAnomaly | null;
  incidentCreated: boolean;
  grouped: boolean;
}

interface AnomalyContribution {
  alertsCreated: number;
  alertsSuppressed: number;
  incidentsCreated: number;
  incidentsGrouped: number;
  incidents: SecurityIncident[];
}

function emptyContribution(): AnomalyContribution {
  return {
    alertsCreated: 0,
    alertsSuppressed: 0,
    incidentsCreated: 0,
    incidentsGrouped: 0,
    incidents: [],
  };
}

function responsePriority(severity: SecuritySeverity): 'low' | 'normal' | 'high' | 'critical' {
  return severity === 'critical'
    ? 'critical'
    : severity === 'high'
      ? 'high'
      : severity === 'medium'
        ? 'normal'
        : 'low';
}

function fingerprintFor(
  ruleId: string,
  resource: string,
  at: Date,
  suppressionMinutes: number,
): string {
  const bucket = Math.floor(at.getTime() / (suppressionMinutes * 60_000));
  return createHash('sha256').update(`${ruleId}|${resource}|${bucket}`).digest('hex');
}

function isIncidentStatus(value: unknown): value is IncidentStatus {
  return typeof value === 'string' && INCIDENT_STATUSES.includes(value as IncidentStatus);
}

function fallbackProvider(): ProviderStatus {
  return {
    id: 'gemini',
    displayName: 'Gemini',
    state: 'unconfigured',
    verified: false,
    usable: false,
    detail: 'Provider status is unavailable.',
    model: 'unconfigured',
    checkedAt: new Date(0).toISOString(),
    lastVerifiedAt: null,
    lastFailure: null,
  };
}

function matchesRule(ruleId: string, event: SecurityEvent): boolean {
  const code = typeof event.evidence.code === 'string' ? event.evidence.code : '';
  const errorCode = typeof event.evidence.errorCode === 'string' ? event.evidence.errorCode : '';
  switch (ruleId) {
    case 'AUTH-001':
      return event.category === 'authentication' && event.outcome === 'failure';
    case 'AUTH-002':
      return event.category === 'authorization' && event.outcome === 'denied';
    case 'AUTH-003':
      return (
        event.category === 'session' &&
        event.eventType.includes('revoked') &&
        event.actor !== 'owner'
      );
    case 'PERM-001':
      return event.category === 'permission' && event.outcome !== 'info';
    case 'APPROVAL-001':
      return (
        (event.category === 'approval' &&
          (event.outcome === 'failure' || event.outcome === 'denied')) ||
        ['approval_required', 'validation_changed', 'approval_hash_mismatch'].includes(code) ||
        ['approval_required', 'validation_changed'].includes(errorCode)
      );
    case 'EXEC-001':
      return event.category === 'job' && event.outcome === 'failure';
    case 'EXEC-002':
      return (
        event.category === 'skillforge' &&
        event.outcome === 'failure' &&
        [
          'draft_only',
          'not_active',
          'permission_denied',
          'provider_unavailable',
          'validation_failed',
        ].includes(errorCode)
      );
    case 'INTEG-001':
      return (
        (event.category === 'integration' ||
          event.category === 'credential' ||
          event.eventType.startsWith('google.')) &&
        (event.outcome === 'failure' || event.outcome === 'denied')
      );
    case 'API-001':
      return event.category === 'rate_limit';
    case 'API-002':
      return event.category === 'api_security' && event.outcome !== 'success';
    default:
      return false;
  }
}

function isDetectionSuppressedEvent(event: SecurityEvent): boolean {
  return (
    event.eventType.startsWith('vigil.anomaly.') ||
    event.eventType.startsWith('vigil.incident.') ||
    event.eventType.startsWith('vigil.posture.') ||
    event.eventType.startsWith('vigil.response.') ||
    event.eventType.startsWith('vigil.retention.') ||
    event.eventType.startsWith('vigil.scan.')
  );
}

function stringValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function metadataForEvent(input: SecurityEventInput): Record<string, unknown> {
  return sanitiseEvidence({
    eventType: input.eventType ?? 'vigil.security.event',
    category: input.category,
    severity: input.severity,
    sourceModule: input.sourceModule,
    actor: input.actor,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    outcome: input.outcome,
    correlationId: input.correlationId ?? null,
    summary: sanitiseSecurityText(input.summary),
    evidence: input.evidence ?? {},
    detectionRuleId: input.detectionRuleId ?? null,
  });
}

export function createVigilService(options: VigilServiceOptions = {}): VigilService {
  const repository = options.repository ?? createVigilRepository();
  const owner = options.owner ?? getOwnerService();
  const notifications = options.notifications ?? getNotificationService();
  const bus = options.bus ?? waterflow;
  const now = options.now ?? (() => new Date());
  const cwd = options.cwd ?? process.cwd();
  const dependencyRunner = options.dependencyRunner ?? defaultDependencyAuditRunner;
  const envStatus = options.env ?? getEnvStatus();

  function publish(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): void {
    void bus.publish(createEnvelope(topic, 'vigil', payload)).catch((error: unknown) => {
      logger.warn('vigil.waterflow_publish_failed', { topic, error });
    });
  }

  async function safe<T>(operation: () => Promise<T>, label: string): Promise<T | null> {
    try {
      return await operation();
    } catch (error) {
      logger.warn('vigil.source_unavailable', { source: label, error });
      return null;
    }
  }

  async function defaultSourceLoader(
    ownerId: string,
    currentSessionId: string,
  ): Promise<VigilSources> {
    const providerService = options.provider ?? getDefaultProvider();
    const googleService = options.google ?? getGoogleIntegrationService();
    const driveService = options.drive ?? getDriveService();
    const cloudService = options.cloud ?? getGoogleCloudService();
    const digitalService = options.digital ?? getGoogleDigitalService();
    const workspaceService = options.workspace ?? getWorkspaceService();
    const personalService = options.personal ?? getPersonalService();
    const developmentService = options.development ?? getDevelopmentService();
    const skillforgeService = options.skillforge ?? getSkillforgeService();
    const browserService = getBrowserService();
    const researchService = getResearchService();

    const [
      profile,
      activity,
      sessions,
      provider,
      google,
      drive,
      cloud,
      digital,
      workspace,
      personal,
      development,
      skillforgeStatus,
      skillList,
      skillHistory,
      jobs,
      browser,
      research,
      dependencies,
    ] = await Promise.all([
      safe(() => owner.ensureProfile().then(() => owner.getProfile()), 'owner-profile'),
      safe(() => owner.activity(100), 'owner-activity'),
      safe(() => owner.sessions(currentSessionId), 'owner-sessions'),
      safe(() => providerService.status(), 'provider'),
      safe(() => googleService.status(ownerId), 'google'),
      safe(() => driveService.status(ownerId), 'drive'),
      safe(() => cloudService.status(ownerId), 'cloud'),
      safe(() => digitalService.status(ownerId), 'digital'),
      safe(() => workspaceService.status(ownerId), 'workspace'),
      safe(() => personalService.status(ownerId), 'personal'),
      safe(() => developmentService.status(), 'development'),
      safe(() => skillforgeService.status(ownerId), 'skillforge-status'),
      safe(
        () => skillforgeService.list(ownerId, { limit: 200 }).then((result) => result.items),
        'skillforge-list',
      ),
      safe(() => repository.listSkillPermissionHistory(ownerId), 'skill-permission-history'),
      safe(async () => {
        const { getJobService } = await import('@/lib/modules/jobs');
        return getJobService().status(ownerId);
      }, 'jobs'),
      safe(() => browserService.status(), 'browser'),
      safe(() => researchService.status(ownerId), 'research'),
      safe(() => repository.listDependencyScans(ownerId, 5), 'dependency-scans'),
    ]);

    const caravan = await safe(() => Promise.resolve(readCaravanLinkStatus()), 'caravan');
    return {
      generatedAt: iso(now()),
      env: envStatus,
      profile,
      activity: activity ?? [],
      sessions: sessions ?? [],
      provider,
      google,
      drive,
      cloud,
      digital,
      workspace,
      personal,
      development,
      skillforge: skillforgeStatus,
      skills: skillList ?? [],
      skillHistory: skillHistory ?? [],
      jobs,
      browser,
      research,
      caravan,
      dependencies: dependencies ?? [],
    };
  }

  const sourceLoader = options.sourceLoader ?? defaultSourceLoader;

  async function allEvents(
    ownerId: string,
    filters: SecurityEventFilters = {},
  ): Promise<SecurityEventPage> {
    const settings = await repository.settings(ownerId);
    const at = now();
    const from = filters.from ?? cutoff(at, settings.eventRetentionDays);
    const to = filters.to ?? null;
    const [audit, outbox] = await Promise.all([
      repository.listAuditEvents(ownerId, { from, to, limit: 2_000 }),
      repository.listOutboxEvents(ownerId, { from, to, limit: 2_000 }),
    ]);
    const seen = new Set<string>();
    const events: SecurityEvent[] = [];
    for (const row of audit) {
      const event = normaliseAuditEvent(row);
      if (event && !seen.has(event.id)) {
        seen.add(event.id);
        events.push(event);
      }
    }
    for (const row of outbox) {
      const event = normaliseOutboxEvent(row);
      if (event && !seen.has(event.id)) {
        seen.add(event.id);
        events.push(event);
      }
    }
    const filtered = events.filter(
      (event) =>
        (!filters.severity || event.severity === filters.severity) &&
        (!filters.category || event.category === filters.category) &&
        (!filters.sourceModule || event.sourceModule === filters.sourceModule) &&
        (!filters.outcome || event.outcome === filters.outcome),
    );
    filtered.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    const limit = Math.min(250, Math.max(1, filters.limit ?? 50));
    const offset = Math.max(0, filters.offset ?? 0);
    return {
      items: filtered.slice(offset, offset + limit),
      total: filtered.length,
      offset,
      limit,
      truncated: audit.length >= 2_000 || outbox.length >= 2_000,
    };
  }

  function recentOwnerLogin(sources: VigilSources): boolean {
    const thirtyDays = now().getTime() - 30 * DAY_MS;
    if (sources.profile?.lastLoginAt && Date.parse(sources.profile.lastLoginAt) >= thirtyDays) {
      return true;
    }
    return sources.activity.some(
      (event) =>
        Date.parse(event.createdAt) >= thirtyDays &&
        (event.eventType === 'account.login_succeeded' ||
          event.metadata.eventType === 'vigil.authentication.succeeded'),
    );
  }

  function activeSkillPermissionWarnings(sources: VigilSources): number {
    return sources.skills.filter(
      (skill) =>
        skill.lifecycleStatus === 'active' &&
        skill.permissions.some((permission) => permission !== 'read_only_research'),
    ).length;
  }

  function capabilityRecordsFor(sources: VigilSources): CapabilityRecord[] {
    const provider = sources.provider ?? fallbackProvider();
    const context: CapabilityContext = {
      provider,
      storageReady: sources.jobs?.storage.state === 'ready',
      memoryReady: sources.jobs?.storage.state === 'ready',
      documentsReady: sources.jobs?.storage.state === 'ready',
      driveConfigured: sources.drive?.configured ?? false,
      driveState: sources.drive?.state,
      googleConfigured: sources.google?.config.configured ?? false,
      ...(sources.workspace ? { workspace: workspaceCapabilityContext(sources.workspace) } : {}),
      ...(sources.personal ? { personal: personalCapabilityContext(sources.personal) } : {}),
      ...(sources.cloud ? { cloud: googleCloudCapabilityContext(sources.cloud) } : {}),
      ...(sources.digital ? { digital: googleDigitalCapabilityContext(sources.digital) } : {}),
      ...(sources.development
        ? {
            development: {
              storageReady: sources.development.storage.state === 'ready',
              commandReady: sources.development.commandRunner.state === 'ready',
              previewState: sources.development.preview.state,
            },
          }
        : {}),
      ...(sources.browser ? { browser: { runtimeReady: sources.browser.state === 'ready' } } : {}),
      ...(sources.research
        ? {
            research: {
              storageReady: sources.research.storage.state === 'ready',
              searchConfigured: sources.research.searchProvider.configured,
              searchVerified: sources.research.searchProvider.verified,
              searchAvailable: sources.research.searchProvider.available,
            },
          }
        : {}),
      ...(sources.jobs
        ? {
            jobs: {
              storageReady: sources.jobs.storage.state === 'ready',
              workerState:
                sources.jobs.worker.state === 'running'
                  ? 'running'
                  : sources.jobs.worker.state === 'error'
                    ? 'error'
                    : 'disabled',
            },
          }
        : {}),
      skills: {
        records: sources.skills.map((skill) => {
          const providerReady = !skillNeedsProvider(skill.type) || provider.usable;
          return {
            id: skill.id,
            name: skill.name,
            description: skill.description,
            status: !providerReady
              ? 'unavailable'
              : skill.health === 'healthy'
                ? 'operational'
                : skill.health === 'degraded'
                  ? 'configured_unverified'
                  : 'unavailable',
            runnable: skill.runnable && providerReady,
            version: skill.activeVersion ?? skill.latestVersion,
            permissions: skill.permissions,
            risk: skill.permissions.includes('financial_or_consequential')
              ? 'critical'
              : skill.permissions.some((permission) =>
                    [
                      'file_write',
                      'external_api',
                      'google_workspace',
                      'business_system',
                      'network',
                    ].includes(permission),
                  )
                ? 'high'
                : 'low',
            approvalPolicy: 'task',
          };
        }),
      },
    };
    return listCapabilities(context);
  }

  function postureFor(
    sources: VigilSources,
    events: readonly SecurityEvent[],
    changed: boolean | null,
    capabilityRecords: CapabilityRecord[],
    failedJobs24h: number,
  ) {
    const generatedAt = iso(now());
    const google = sources.google;
    const settings = { generatedAt } as const;
    const approvalFailureRecent = events.some(
      (event) =>
        event.category === 'approval' &&
        (event.outcome === 'failure' || event.outcome === 'denied') &&
        Date.parse(event.occurredAt) >= now().getTime() - DAY_MS,
    );
    const input: PostureSources = {
      ...settings,
      env: sources.env,
      owner: {
        status: sources.profile?.status ?? null,
        hasPassword: sources.profile?.hasPassword ?? false,
        lastLoginAt: sources.profile?.lastLoginAt ?? null,
        recentLogin: recentOwnerLogin(sources),
        securityPreferences: sources.profile?.securityPreferences ?? null,
      },
      activeSessions: sources.sessions.length,
      jobs: sources.jobs
        ? {
            storageReady: sources.jobs.storage.state === 'ready',
            workerState:
              sources.jobs.worker.state === 'running'
                ? 'running'
                : sources.jobs.worker.state === 'error'
                  ? 'error'
                  : 'disabled',
            approvalRequiredTypes: REGISTERED_JOB_TYPES.filter(
              (type) => type.approvalPolicy === 'required',
            ).length,
            failedLast24h: failedJobs24h,
          }
        : null,
      google: google
        ? {
            configured: google.config.configured,
            accountConnected: google.account.connected,
            accountVerified: google.account.lastVerifiedAt !== null,
            accountExpired: google.account.expired,
            accountRevoked: google.account.revoked,
            tokenEncryptionConfigured: google.config.tokenEncryptionConfigured,
            connectedServices: google.services.filter(
              (service) => service.connectionState === 'connected',
            ).length,
            servicesWithMissingScopes: google.services.filter(
              (service) => service.missingScopes.length > 0,
            ).length,
            servicesWithUnexpectedScopes: google.services.filter((service) =>
              service.grantedScopes.some((scope) => !service.scopes.includes(scope)),
            ).length,
            lastErrorCode: google.account.lastErrorCode,
          }
        : null,
      drive: sources.drive
        ? {
            configured: sources.drive.configured,
            connected: sources.drive.connected,
            verified: sources.drive.verified,
            state: sources.drive.state,
          }
        : null,
      cloud: sources.cloud
        ? {
            accountConnected: sources.cloud.account.connected,
            accountExpired: sources.cloud.account.expired,
            accountRevoked: sources.cloud.account.revoked,
            serviceAccountConfigured: sources.cloud.serviceAccount.configured,
            projectAllowlistEnforced: sources.cloud.projectAllowlist.enforced,
            projectAllowlistCount: sources.cloud.projectAllowlist.count,
          }
        : null,
      digital: sources.digital
        ? {
            accountConnected: sources.digital.account.connected,
            accountExpired: sources.digital.account.expired,
            accountRevoked: sources.digital.account.revoked,
            adsConfigured: sources.digital.credentials.adsDeveloperToken.configured,
            mapsConfigured: sources.digital.credentials.mapsApiKey.configured,
          }
        : null,
      caravanConfigured: sources.caravan !== null && sources.caravan.state !== 'unconfigured',
      development: sources.development
        ? {
            storageReady: sources.development.storage.state === 'ready',
            commandReady: sources.development.commandRunner.state === 'ready',
            previewState: sources.development.preview.state,
          }
        : null,
      skillforge: sources.skillforge
        ? {
            storageReady: sources.skillforge.storage.state === 'ready',
            active: sources.skillforge.counts.active,
            suspended: sources.skillforge.counts.suspended,
            failed: sources.skillforge.counts.failed,
            activeNotRunnable: sources.skills.filter(
              (skill) => skill.lifecycleStatus === 'active' && !skill.runnable,
            ).length,
            policyWarnings: activeSkillPermissionWarnings(sources),
          }
        : null,
      dependencyScan: sources.dependencies[0] ?? null,
      postureChangedSinceLastScan: changed,
      approvalFailureRecent,
    };
    const posture = buildSecurityPosture(input);
    const fingerprint = postureFingerprint(posture.controls);
    void capabilityRecords;
    return { posture, fingerprint, input };
  }

  async function computePosture(
    ownerId: string,
    sources: VigilSources,
    events: readonly SecurityEvent[],
    capabilityRecords: CapabilityRecord[],
    failedJobs24h: number,
  ) {
    const latest = await repository.latestPosture(ownerId);
    const base = postureFor(sources, events, null, capabilityRecords, failedJobs24h);
    const changed = latest ? latest.fingerprint !== base.fingerprint : null;
    return {
      ...postureFor(sources, events, changed, capabilityRecords, failedJobs24h),
      latest,
      changed,
    };
  }

  function buildPermissions(
    sources: VigilSources,
    events: readonly SecurityEvent[],
    capabilityRecords: CapabilityRecord[],
  ): PermissionInventory {
    return buildPermissionInventory({
      generatedAt: iso(now()),
      capabilities: capabilityRecords,
      jobs: REGISTERED_JOB_TYPES,
      skills: sources.skills,
      skillHistory: sources.skillHistory,
      events,
      ownerActive: sources.profile?.status === 'active',
      adminConfigured: sources.env.capabilities.adminAuthentication,
      oidcConfigured: sources.env.capabilities.oidcBoundary,
    });
  }

  function buildIntegrations(sources: VigilSources): IntegrationSecurityReport {
    return buildIntegrationSecurityReport({
      generatedAt: iso(now()),
      env: sources.env,
      provider: sources.provider,
      google: sources.google,
      drive: sources.drive,
      cloud: sources.cloud,
      digital: sources.digital,
      caravan: sources.caravan,
    });
  }

  async function notifyIncident(incident: SecurityIncident): Promise<void> {
    try {
      await notifications.create({
        ownerId: 'owner',
        category: 'security',
        priority: responsePriority(incident.severity),
        title: `VIGIL ${incident.severity.toUpperCase()}: ${incident.title}`,
        message: `${incident.description}\n\nThis is a detection, not proof of malicious intent. Review the evidence before acting.`,
        actionHref: `/vigil?incident=${incident.id}`,
        dedupeKey: `vigil-incident:${incident.id}:${incident.severity}`,
        metadata: {
          incidentId: incident.id,
          severity: incident.severity,
          ruleId: incident.detectionRuleId,
        },
      });
    } catch (error) {
      logger.warn('vigil.incident_notification_failed', { incidentId: incident.id, error });
    }
  }

  async function raiseAnomaly(input: {
    ownerId: string;
    ruleId: string;
    severity: SecuritySeverity;
    confidence: number;
    resource: string;
    groupResource: string;
    windowStart: string;
    windowEnd: string;
    observedCount: number;
    evidence: SecurityAnomaly['evidence'];
    fingerprint: string;
  }): Promise<AnomalyRaiseResult> {
    const rule = DETECTION_RULES.find((entry) => entry.id === input.ruleId);
    if (!rule) return { anomaly: null, incidentCreated: false, grouped: false };
    const existing = await repository.findAnomaly(input.ownerId, input.fingerprint);
    if (existing) return { anomaly: existing, incidentCreated: false, grouped: false };
    const anomaly = await repository.createAnomaly({
      ownerId: input.ownerId,
      ruleId: rule.id,
      fingerprint: input.fingerprint,
      severity: input.severity,
      confidence: input.confidence,
      windowStart: input.windowStart,
      windowEnd: input.windowEnd,
      threshold: rule.threshold,
      observedCount: input.observedCount,
      groupingKey: `${rule.id}:${input.groupResource}`,
      affectedResource: input.resource,
      evidence: input.evidence,
      recommendedResponse: rule.recommendedResponse,
      falsePositiveConsiderations: rule.falsePositiveConsiderations,
      detectedAt: iso(now()),
    });

    const groupingKey = `${rule.id}:${input.groupResource}`;
    const active = await repository.findActiveIncident(input.ownerId, groupingKey);
    let incidentCreated = false;
    let grouped = false;
    let incident: SecurityIncident;
    if (active) {
      const previousSeverity = active.severity;
      const reopened = active.status === 'resolved';
      incident =
        (await repository.updateIncident(input.ownerId, active.id, {
          status: reopened ? 'reopened' : undefined,
          severity: maxSeverity(active.severity, anomaly.severity),
          updatedAt: iso(now()),
          appendAffectedResources: [input.resource],
          appendSourceEventIds: input.evidence.map((entry) => entry.eventId),
        })) ?? active;
      grouped = true;
      await repository.attachAnomaly(input.ownerId, anomaly.id, incident.id, iso(now()));
      await repository.appendTimeline({
        ownerId: input.ownerId,
        incidentId: incident.id,
        kind: reopened ? 'reopened' : 'anomaly.grouped',
        actor: 'vigil',
        message: reopened
          ? `${rule.id} matched ${input.observedCount} new event(s) after resolution. The incident was reopened for review.`
          : `${rule.id} matched ${input.observedCount} event(s) for ${input.resource}.`,
        metadata: {
          anomalyId: anomaly.id,
          ruleId: rule.id,
          previousStatus: active.status,
          status: incident.status,
          previousSeverity,
          severity: incident.severity,
        },
        createdAt: iso(now()),
      });
      if (reopened || SEVERITY_WEIGHT[incident.severity] > SEVERITY_WEIGHT[previousSeverity]) {
        await notifyIncident(incident);
        publish(
          reopened
            ? WATERFLOW_TOPICS.vigilIncidentUpdated
            : WATERFLOW_TOPICS.vigilIncidentEscalated,
          {
            incidentId: incident.id,
            severity: incident.severity,
            ruleId: rule.id,
            reopened,
          },
        );
      } else {
        publish(WATERFLOW_TOPICS.vigilIncidentUpdated, {
          incidentId: incident.id,
          severity: incident.severity,
          ruleId: rule.id,
          grouped: true,
        });
      }
    } else {
      incident = await repository.createIncident({
        ownerId: input.ownerId,
        severity: anomaly.severity,
        status: 'detected',
        title: rule.title,
        description: `${rule.description} Observed ${input.observedCount} matching event(s) for ${input.resource}. This is a detection, not proof of malicious intent.`,
        detectionRuleId: rule.id,
        groupingKey,
        affectedResources: [input.resource],
        sourceEventIds: input.evidence.map((entry) => entry.eventId),
        assignedOwner: null,
        recommendedContainment: [
          rule.recommendedResponse,
          VIGIL_RECOMMENDATIONS.requireReview,
          VIGIL_RECOMMENDATIONS.noDestructiveAutomation,
        ],
        timestamp: iso(now()),
      });
      incidentCreated = true;
      await repository.attachAnomaly(input.ownerId, anomaly.id, incident.id, iso(now()));
      await repository.appendTimeline({
        ownerId: input.ownerId,
        incidentId: incident.id,
        kind: 'detected',
        actor: 'vigil',
        message: `${rule.id} matched ${input.observedCount} event(s) for ${input.resource}.`,
        metadata: {
          anomalyId: anomaly.id,
          ruleId: rule.id,
          threshold: rule.threshold,
          confidence: rule.confidence,
        },
        createdAt: iso(now()),
      });
      await notifyIncident(incident);
      publish(WATERFLOW_TOPICS.vigilIncidentCreated, {
        incidentId: incident.id,
        severity: incident.severity,
        ruleId: rule.id,
      });
    }

    await ingestEvent(input.ownerId, {
      category: 'system',
      severity: anomaly.severity,
      sourceModule: 'vigil',
      actor: 'vigil',
      resourceType: 'incident',
      resourceId: incident.id,
      outcome: 'info',
      summary: `Anomaly ${rule.id} recorded: ${rule.title}.`,
      evidence: {
        anomalyId: anomaly.id,
        ruleId: rule.id,
        incidentId: incident.id,
        observedCount: input.observedCount,
        confidence: input.confidence,
      },
      detectionRuleId: rule.id,
      eventType: 'vigil.anomaly.detected',
    });
    publish(WATERFLOW_TOPICS.vigilAnomalyDetected, {
      anomalyId: anomaly.id,
      incidentId: incident.id,
      ruleId: rule.id,
      severity: anomaly.severity,
      observedCount: input.observedCount,
    });
    return { anomaly, incidentCreated, grouped };
  }

  async function mergeContribution(
    ownerId: string,
    result: AnomalyRaiseResult,
    contribution: AnomalyContribution,
  ): Promise<void> {
    if (!result.anomaly) return;
    if (!result.incidentCreated && !result.grouped) {
      contribution.alertsSuppressed += 1;
      return;
    }
    contribution.alertsCreated += 1;
    if (result.incidentCreated) contribution.incidentsCreated += 1;
    if (result.grouped) contribution.incidentsGrouped += 1;
    if (result.anomaly.incidentId) {
      const detail = await repository.getIncident(ownerId, result.anomaly.incidentId);
      if (detail) contribution.incidents.push(detail);
    }
  }

  async function detectEventAnomalies(
    ownerId: string,
    events: readonly SecurityEvent[],
    at: Date,
  ): Promise<ScanResult & { incidents: SecurityIncident[] }> {
    let alertsCreated = 0;
    let alertsSuppressed = 0;
    let incidentsCreated = 0;
    let incidentsGrouped = 0;
    const incidents: SecurityIncident[] = [];
    for (const rule of DETECTION_RULES) {
      if (['CONFIG-001', 'DEP-001', 'INTEG-002'].includes(rule.id)) continue;
      const windowStart = new Date(at.getTime() - rule.windowMinutes * 60_000).toISOString();
      const matching = events.filter(
        (event) => event.occurredAt >= windowStart && matchesRule(rule.id, event),
      );
      if (matching.length === 0) continue;
      const groups = new Map<string, SecurityEvent[]>();
      for (const event of matching) {
        const key = rule.grouping === 'resource' ? (event.resourceId ?? 'owner') : 'owner';
        const list = groups.get(key) ?? [];
        list.push(event);
        groups.set(key, list);
      }
      for (const [groupKey, groupEvents] of groups) {
        if (groupEvents.length < rule.threshold) continue;
        const sorted = [...groupEvents].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
        const latest = sorted[0];
        if (!latest) continue;
        const resource =
          rule.grouping === 'resource'
            ? groupKey
            : (groupEvents.find((event) => event.resourceId)?.resourceId ?? 'owner');
        const fingerprint = fingerprintFor(rule.id, resource, at, rule.suppressionMinutes);
        const result = await raiseAnomaly({
          ownerId,
          ruleId: rule.id,
          severity: maxSeverity(
            rule.severity,
            highestSeverity(sorted.map((event) => event.severity)),
          ),
          confidence: rule.confidence,
          resource,
          groupResource: rule.grouping === 'resource' ? groupKey : 'owner',
          windowStart: sorted[sorted.length - 1]?.occurredAt ?? latest.occurredAt,
          windowEnd: latest.occurredAt,
          observedCount: groupEvents.length,
          evidence: sorted.slice(0, 10).map((event) => ({
            eventId: event.id,
            eventType: event.eventType,
            occurredAt: event.occurredAt,
            severity: event.severity,
            resourceId: event.resourceId,
            summary: event.summary,
          })),
          fingerprint,
        });
        if (result.anomaly && !result.incidentCreated && !result.grouped) {
          alertsSuppressed += 1;
        } else if (result.anomaly) {
          alertsCreated += 1;
          if (result.incidentCreated) incidentsCreated += 1;
          if (result.grouped) incidentsGrouped += 1;
          const detail = await repository.getIncident(ownerId, result.anomaly.incidentId ?? '');
          if (detail) incidents.push(detail);
        }
      }
    }
    return {
      scannedAt: iso(at),
      rulesEvaluated: DETECTION_RULES.length,
      alertsCreated,
      alertsSuppressed,
      incidentsCreated,
      incidentsGrouped,
      integrationWarnings: 0,
      permissionWarnings: 0,
      dependencyWarnings: 0,
      incidents,
    };
  }

  async function raiseIntegrationAnomalies(
    ownerId: string,
    integrations: IntegrationSecurityReport,
    at: Date,
  ): Promise<AnomalyContribution & { warnings: number }> {
    const contribution = emptyContribution();
    let warnings = 0;
    for (const provider of integrations.providers) {
      const degraded =
        provider.state === 'degraded' ||
        provider.state === 'revoked' ||
        provider.missingScopes.length > 0;
      if (!degraded) continue;
      warnings += 1;
      const resource = provider.id;
      const severity: SecuritySeverity = provider.state === 'revoked' ? 'high' : 'medium';
      const result = await raiseAnomaly({
        ownerId,
        ruleId: 'INTEG-002',
        severity,
        confidence: 0.75,
        resource,
        groupResource: resource,
        windowStart: at.toISOString(),
        windowEnd: at.toISOString(),
        observedCount: 1,
        evidence: [
          {
            eventId: `integration:${provider.id}:${at.toISOString()}`,
            eventType: 'integration.state',
            occurredAt: at.toISOString(),
            severity,
            resourceId: provider.id,
            summary: `${provider.name}: ${provider.detail}`,
          },
        ],
        fingerprint: createHash('sha256')
          .update(`INTEG-002|${provider.id}|${provider.state}|${provider.missingScopes.join(',')}`)
          .digest('hex'),
      });
      await mergeContribution(ownerId, result, contribution);
    }
    return { ...contribution, warnings };
  }

  async function raiseConfigDrift(
    ownerId: string,
    previousControls: readonly unknown[],
    currentControls: readonly { id: string; status: string; detail: string }[],
    at: Date,
  ): Promise<AnomalyContribution> {
    const previous = new Map<string, { status: string; detail: string }>();
    for (const entry of previousControls) {
      if (
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as { id?: unknown }).id === 'string'
      ) {
        const record = entry as { id: string; status?: unknown; detail?: unknown };
        previous.set(record.id, {
          status: typeof record.status === 'string' ? record.status : 'unknown',
          detail: typeof record.detail === 'string' ? record.detail : '',
        });
      }
    }
    const changed = currentControls
      .filter((entry) => entry.id !== 'config.drift')
      .filter((entry) => {
        const old = previous.get(entry.id);
        return !old || old.status !== entry.status;
      });
    if (changed.length === 0) return emptyContribution();
    const result = await raiseAnomaly({
      ownerId,
      ruleId: 'CONFIG-001',
      severity: 'medium',
      confidence: 0.6,
      resource: 'owner',
      groupResource: 'owner',
      windowStart: at.toISOString(),
      windowEnd: at.toISOString(),
      observedCount: changed.length,
      evidence: changed.slice(0, 10).map((entry) => ({
        eventId: `posture:${entry.id}:${at.toISOString()}`,
        eventType: 'config.drift',
        occurredAt: at.toISOString(),
        severity: 'medium' as const,
        resourceId: entry.id,
        summary: `${entry.id} changed to ${entry.status}: ${entry.detail}`,
      })),
      fingerprint: createHash('sha256')
        .update(
          `CONFIG-001|${changed
            .map((entry) => `${entry.id}:${entry.status}`)
            .sort()
            .join('|')}`,
        )
        .digest('hex'),
    });
    const contribution = emptyContribution();
    await mergeContribution(ownerId, result, contribution);
    return contribution;
  }

  async function ingestEvent(
    ownerId: string,
    input: SecurityEventInput,
    requestId: string | null = null,
  ): Promise<void> {
    const metadata = metadataForEvent(input);
    await owner.recordEvent('vigil.security.event', input.outcome, metadata, requestId);
    publish(WATERFLOW_TOPICS.vigilSecurityEvent, {
      eventType: input.eventType ?? 'vigil.security.event',
      category: input.category,
      severity: input.severity,
      outcome: input.outcome,
      sourceModule: input.sourceModule,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      correlationId: input.correlationId ?? requestId,
      summary: sanitiseSecurityText(input.summary),
    });
  }

  async function queueJob(ownerId: string, input: CreateJobInput) {
    if (options.queueJob) return options.queueJob(input);
    const { getJobService } = await import('@/lib/modules/jobs');
    return getJobService().createJob(ownerId, input);
  }

  async function pauseJob(ownerId: string, jobId: string) {
    if (options.pauseJob) return options.pauseJob(ownerId, jobId);
    const { getJobService } = await import('@/lib/modules/jobs');
    return getJobService().pauseJob(ownerId, jobId);
  }

  const service: VigilService = {
    async events(ownerId, filters = {}) {
      return allEvents(ownerId, filters);
    },

    async incidents(ownerId, filters = {}) {
      return repository.listIncidents(ownerId, filters);
    },

    async incident(ownerId, incidentId) {
      const incident = await repository.getIncident(ownerId, incidentId);
      if (!incident) return null;
      return repository.getIncidentDetail(ownerId, incidentId, () =>
        repository.listResponses(ownerId, incidentId, 50),
      );
    },

    async dashboard(ownerId, currentSessionId) {
      const settings = await repository.settings(ownerId);
      const sources = await sourceLoader(ownerId, currentSessionId);
      const eventPage = await allEvents(ownerId, {
        from: cutoff(now(), settings.eventRetentionDays),
        limit: 1_000,
      });
      const recent = eventPage.items;
      const events24h = recent.filter(
        (event) => Date.parse(event.occurredAt) >= now().getTime() - DAY_MS,
      );
      const capabilityRecords = capabilityRecordsFor(sources);
      const failedJobs24h = await repository.countFailedJobs(ownerId, cutoff(now(), 1));
      const { posture } = await computePosture(
        ownerId,
        sources,
        recent,
        capabilityRecords,
        failedJobs24h,
      );
      const permissions = buildPermissions(sources, recent, capabilityRecords);
      const integrations = buildIntegrations(sources);
      const [incidents, anomalies, openIncidentCounts, openAnomalyCount] = await Promise.all([
        repository.listIncidents(ownerId, { limit: 25 }),
        repository.listAnomalies(ownerId, { status: 'open', limit: 25 }),
        repository.countOpenIncidents(ownerId),
        repository.countOpenAnomalies(ownerId),
      ]);
      const latestDependency = sources.dependencies[0] ?? null;
      const dependencies =
        latestDependency === null
          ? null
          : {
              ...latestDependency,
              newVulnerabilityKeys: await repository.newDependencyVulnerabilityKeys(
                ownerId,
                latestDependency.id,
                latestDependency.vulnerabilities,
              ),
            };
      return {
        generatedAt: iso(now()),
        posture,
        counts: {
          events24h: events24h.length,
          highSeverityEvents24h: events24h.filter(
            (event) => event.severity === 'high' || event.severity === 'critical',
          ).length,
          openIncidents: openIncidentCounts.total,
          criticalIncidents: openIncidentCounts.critical,
          highIncidents: openIncidentCounts.high,
          openAnomalies: openAnomalyCount,
          activeSessions: sources.sessions.length,
          failedJobs24h,
        },
        incidents: incidents.items,
        anomalies,
        events: recent.slice(0, 60),
        permissions,
        integrations,
        dependencies: {
          latest: dependencies,
          recent: sources.dependencies,
        },
        settings,
        sessions: sources.sessions.map((session) => ({
          id: session.id,
          role: session.role,
          authMethod: session.authMethod,
          createdAt: session.createdAt,
          expiresAt: session.expiresAt,
          lastSeenAt: session.lastSeenAt,
          current: session.current,
        })),
        limitations: [
          'VIGIL derives events from the existing account audit and Waterflow outbox. It does not create a second event bus.',
          'A single failed request is never treated as proof of malicious intent. Detection rules require context and thresholds.',
          'Automatic emergency containment is not enabled. Response actions require explicit owner approval in the Job Centre.',
          'Rate-limit and API-security evidence is recorded where routes call the VIGIL ingestion helper; VIGIL does not retroactively instrument unrelated routes.',
          'Dependency scanning uses npm audit only and is not a complete security assessment.',
          'Incidents are not deleted by this prompt. Retention cleanup removes only unreferenced VIGIL-owned evidence.',
        ],
      } satisfies VigilDashboard;
    },

    async createIncident(ownerId, input) {
      const at = iso(now());
      const groupingKey = `manual:${createHash('sha256')
        .update(`${input.title}|${at}`)
        .digest('hex')
        .slice(0, 16)}`;
      const incident = await repository.createIncident({
        ownerId,
        severity: input.severity,
        status: 'detected',
        title: sanitiseSecurityText(input.title),
        description: sanitiseSecurityText(input.description),
        detectionRuleId: null,
        groupingKey,
        affectedResources: (input.affectedResources ?? []).slice(0, 20),
        sourceEventIds: (input.sourceEventIds ?? []).slice(0, 100),
        assignedOwner: null,
        recommendedContainment: [
          ...(input.recommendedContainment ?? []),
          VIGIL_RECOMMENDATIONS.requireReview,
          VIGIL_RECOMMENDATIONS.noDestructiveAutomation,
        ].slice(0, 10),
        timestamp: at,
      });
      await repository.appendTimeline({
        ownerId,
        incidentId: incident.id,
        kind: 'created',
        actor: 'owner',
        message: 'Incident created manually from the VIGIL interface.',
        metadata: {},
        createdAt: at,
      });
      await ingestEvent(ownerId, {
        category: 'system',
        severity: incident.severity,
        sourceModule: 'vigil',
        actor: 'owner',
        resourceType: 'incident',
        resourceId: incident.id,
        outcome: 'info',
        summary: `Manual incident created: ${incident.title}.`,
        evidence: { incidentId: incident.id },
        eventType: 'vigil.incident.created',
      });
      publish(WATERFLOW_TOPICS.vigilIncidentCreated, {
        incidentId: incident.id,
        severity: incident.severity,
        manual: true,
      });
      return incident;
    },

    async updateIncident(ownerId, incidentId, input) {
      const current = await repository.getIncident(ownerId, incidentId);
      if (!current) throw new NotFoundError('Incident not found.');
      const nextStatus = input.escalate ? 'escalated' : (input.status ?? current.status);
      if (!isIncidentStatus(nextStatus)) throw new ValidationError('Invalid incident status.');
      if (
        nextStatus === 'false_positive' &&
        !input.falsePositiveReason?.trim() &&
        !current.falsePositiveReason?.trim()
      ) {
        throw new ValidationError('A false-positive reason is required.');
      }
      if (
        (nextStatus === 'resolved' || nextStatus === 'closed') &&
        !input.resolutionSummary?.trim() &&
        !current.resolutionSummary
      ) {
        throw new ValidationError('A resolution summary is required before resolving or closing.');
      }
      if (
        nextStatus !== 'closed' &&
        nextStatus !== 'false_positive' &&
        current.status === 'closed'
      ) {
        const active = await repository.findActiveIncident(ownerId, current.groupingKey);
        if (active && active.id !== current.id) {
          throw new ConflictError('Another active incident already uses this detection group.');
        }
      }
      const at = iso(now());
      const nextSeverity = input.escalate
        ? maxSeverity(current.severity, 'high')
        : (input.severity ?? current.severity);
      const updated = await repository.updateIncident(ownerId, incidentId, {
        status: nextStatus,
        severity: nextSeverity,
        assignedOwner:
          input.assignedOwner === undefined ? current.assignedOwner : input.assignedOwner,
        falsePositiveReason: input.falsePositiveReason ?? current.falsePositiveReason,
        resolutionSummary: input.resolutionSummary ?? current.resolutionSummary,
        updatedAt: at,
        closedAt: nextStatus === 'closed' ? (current.closedAt ?? at) : null,
      });
      if (!updated) throw new NotFoundError('Incident not found.');
      const messages: string[] = [];
      if (current.status !== nextStatus) messages.push(`Status: ${current.status} → ${nextStatus}`);
      if (current.severity !== nextSeverity) {
        messages.push(`Severity: ${current.severity} → ${nextSeverity}`);
      }
      if (input.note?.trim()) messages.push(sanitiseSecurityText(input.note.trim()));
      await repository.appendTimeline({
        ownerId,
        incidentId,
        kind: input.escalate ? 'escalated' : 'updated',
        actor: 'owner',
        message: messages.join('\n') || 'Incident updated by the owner.',
        metadata: {
          previousStatus: current.status,
          nextStatus,
          previousSeverity: current.severity,
          nextSeverity,
        },
        createdAt: at,
      });
      await ingestEvent(ownerId, {
        category: 'system',
        severity: nextSeverity,
        sourceModule: 'vigil',
        actor: 'owner',
        resourceType: 'incident',
        resourceId: incidentId,
        outcome: 'info',
        summary: `Incident updated: ${updated.title}.`,
        evidence: {
          previousStatus: current.status,
          nextStatus,
          previousSeverity: current.severity,
          nextSeverity,
        },
        eventType: 'vigil.incident.updated',
      });
      publish(
        input.escalate
          ? WATERFLOW_TOPICS.vigilIncidentEscalated
          : WATERFLOW_TOPICS.vigilIncidentUpdated,
        { incidentId, severity: nextSeverity, status: nextStatus },
      );
      if (SEVERITY_WEIGHT[nextSeverity] > SEVERITY_WEIGHT[current.severity]) {
        await notifyIncident(updated);
      }
      return updated;
    },

    async requestResponse(ownerId, incidentId, input) {
      const spec = RESPONSE_ACTION_BY_ACTION.get(input.action);
      if (!spec) throw new ValidationError('Unsupported VIGIL response action.');
      const incident = await repository.getIncident(ownerId, incidentId);
      if (!incident) throw new NotFoundError('Incident not found.');
      if (['closed', 'false_positive'].includes(incident.status)) {
        throw new ConflictError('A closed or false-positive incident cannot start a response.');
      }
      if (!input.targetId.trim() || !input.reason.trim()) {
        throw new ValidationError('A response target and reason are required.');
      }
      const existing = (await repository.listResponses(ownerId, incidentId, 50)).find(
        (response) =>
          response.action === input.action &&
          response.targetId === input.targetId &&
          ['requested', 'running'].includes(response.status) &&
          response.jobStatus !== null &&
          ['queued', 'awaiting_approval', 'running', 'paused', 'retry_waiting'].includes(
            response.jobStatus,
          ),
      );
      if (existing) return existing;

      const payload: Record<string, unknown> = {
        incidentId,
        reason: sanitiseSecurityText(input.reason.trim().slice(0, 500)),
      };
      if (input.action === 'revoke_session') {
        if (input.targetId === input.actingSessionId) {
          throw new ValidationError('Use sign out to end the current session.');
        }
        payload.sessionId = input.targetId;
        payload.actingSessionId = input.actingSessionId;
      } else if (input.action === 'suspend_skill') {
        payload.skillId = input.targetId;
      } else if (input.action === 'pause_job') {
        payload.jobId = input.targetId;
      } else {
        payload.serviceId = input.targetId;
      }

      const created = await queueJob(ownerId, {
        jobType: spec.jobType,
        title: `VIGIL response: ${spec.label}`,
        description: `Owner-approved security response for incident ${incidentId}.`,
        payload,
        priority: 85,
        maxRetries: 0,
        timeoutMs: 30_000,
        approvalRequired: true,
        notifyOn: 'always',
      });
      const at = iso(now());
      const response = await repository.createResponse({
        ownerId,
        incidentId,
        action: input.action,
        targetType: spec.targetType,
        targetId: input.targetId,
        jobId: created.job.id,
        detail: sanitiseSecurityText(input.reason.trim().slice(0, 500)),
        requestedAt: at,
      });
      await repository.appendTimeline({
        ownerId,
        incidentId,
        kind: 'response.requested',
        actor: 'owner',
        message: `${spec.label} requested for ${input.targetId}. Approval is required in the Job Centre.`,
        metadata: { jobId: created.job.id, action: input.action, targetId: input.targetId },
        createdAt: at,
      });
      await ingestEvent(ownerId, {
        category: 'approval',
        severity: 'medium',
        sourceModule: 'vigil',
        actor: 'owner',
        resourceType: spec.targetType,
        resourceId: input.targetId,
        outcome: 'info',
        summary: `VIGIL response requested: ${spec.label}.`,
        evidence: { incidentId, jobId: created.job.id, action: input.action },
        eventType: 'vigil.response.requested',
      });
      publish(WATERFLOW_TOPICS.vigilResponseRequested, {
        responseId: response.id,
        incidentId,
        action: input.action,
        targetType: spec.targetType,
        jobId: created.job.id,
      });
      if (['detected', 'open', 'reopened'].includes(incident.status)) {
        await repository.updateIncident(ownerId, incidentId, {
          status: 'investigating',
          updatedAt: at,
        });
      }
      return response;
    },

    async executeApprovedResponse(ownerId, job) {
      if (!job.approvalRequired || job.approvalStatus !== 'approved') {
        throw new ValidationError('This response requires explicit owner approval.');
      }
      const response = await repository.getResponseForJob(ownerId, job.jobId);
      if (!response) throw new NotFoundError('VIGIL response record not found for this job.');
      const spec = RESPONSE_ACTION_BY_ACTION.get(response.action);
      if (!spec || spec.jobType !== job.jobType) {
        throw new ValidationError('The response action does not match the job type.');
      }
      if (!['requested', 'running'].includes(response.status)) {
        throw new ConflictError(
          'This VIGIL response has already been handled. Request a fresh approval.',
        );
      }
      await repository.updateResponse(ownerId, response.id, {
        status: 'running',
        updatedAt: iso(now()),
      });
      try {
        const payload = job.payload;
        const targetKey =
          response.action === 'revoke_session'
            ? 'sessionId'
            : response.action === 'suspend_skill'
              ? 'skillId'
              : response.action === 'pause_job'
                ? 'jobId'
                : 'serviceId';
        if (
          stringValue(payload.incidentId) !== response.incidentId ||
          stringValue(payload[targetKey]) !== response.targetId
        ) {
          throw new ConflictError(
            'The approved job payload no longer matches the response target. Request a fresh approval.',
          );
        }
        let summary: string;
        if (response.action === 'revoke_session') {
          const sessionId = stringValue(payload.sessionId);
          const actingSessionId = stringValue(payload.actingSessionId);
          const revoked = await owner.revokeSession(sessionId, actingSessionId);
          if (!revoked)
            throw new ValidationError('The target session was not found or is inactive.');
          summary = `Session ${sessionId} revoked.`;
        } else if (response.action === 'suspend_skill') {
          const skillId = stringValue(payload.skillId);
          const skillforgeService = options.skillforge ?? getSkillforgeService();
          const skill = await skillforgeService.get(ownerId, skillId);
          if (!skill) throw new ValidationError('The target skill was not found.');
          await skillforgeService.suspend(
            ownerId,
            skillId,
            sanitiseSecurityText(
              stringValue(payload.reason, 'Security response.'),
              'Security response.',
            ),
          );
          summary = `Skill ${skillId} suspended.`;
        } else if (response.action === 'pause_job') {
          const jobId = stringValue(payload.jobId);
          if (jobId === job.jobId) throw new ValidationError('A response job cannot pause itself.');
          const paused = await pauseJob(ownerId, jobId);
          summary = `Job ${paused.id} paused.`;
        } else {
          const serviceId = stringValue(payload.serviceId);
          const googleService = options.google ?? getGoogleIntegrationService();
          const status = await googleService.status(ownerId);
          const target = status.services.find((entry) => entry.id === serviceId);
          if (!target) throw new ValidationError('The target Google service was not found.');
          if (
            ![
              'connected',
              'connected_unverified',
              'permission_insufficient',
              'expired',
              'error',
            ].includes(target.connectionState)
          ) {
            throw new ValidationError('The target Google service is not currently connected.');
          }
          await googleService.disconnect(ownerId, serviceId);
          summary = `Google service ${serviceId} disconnected.`;
        }
        const at = iso(now());
        await repository.updateResponse(ownerId, response.id, {
          status: 'completed',
          completedAt: at,
          updatedAt: at,
          errorCode: null,
          errorDetail: null,
        });
        await repository.appendTimeline({
          ownerId,
          incidentId: response.incidentId,
          kind: 'response.completed',
          actor: 'owner',
          message: summary,
          metadata: { jobId: job.jobId, action: response.action },
          createdAt: at,
        });
        await repository.updateIncident(ownerId, response.incidentId, {
          status: 'contained',
          updatedAt: at,
        });
        await ingestEvent(ownerId, {
          category: 'approval',
          severity: 'medium',
          sourceModule: 'vigil',
          actor: 'owner',
          resourceType: response.targetType,
          resourceId: response.targetId,
          outcome: 'success',
          summary,
          evidence: { incidentId: response.incidentId, jobId: job.jobId, action: response.action },
          eventType: 'vigil.response.completed',
        });
        publish(WATERFLOW_TOPICS.vigilResponseCompleted, {
          responseId: response.id,
          incidentId: response.incidentId,
          action: response.action,
          jobId: job.jobId,
        });
        return summary;
      } catch (error) {
        const at = iso(now());
        const detail =
          error instanceof Error ? sanitiseSecurityText(error.message) : 'Response failed.';
        await repository.updateResponse(ownerId, response.id, {
          status: 'failed',
          completedAt: at,
          updatedAt: at,
          errorCode: 'response_failed',
          errorDetail: detail,
        });
        await repository.appendTimeline({
          ownerId,
          incidentId: response.incidentId,
          kind: 'response.failed',
          actor: 'owner',
          message: detail,
          metadata: { jobId: job.jobId, action: response.action },
          createdAt: at,
        });
        await ingestEvent(ownerId, {
          category: 'approval',
          severity: 'high',
          sourceModule: 'vigil',
          actor: 'owner',
          resourceType: response.targetType,
          resourceId: response.targetId,
          outcome: 'failure',
          summary: `VIGIL response failed: ${response.action}.`,
          evidence: { incidentId: response.incidentId, jobId: job.jobId, detail },
          eventType: 'vigil.response.failed',
        });
        publish(WATERFLOW_TOPICS.vigilResponseFailed, {
          responseId: response.id,
          incidentId: response.incidentId,
          action: response.action,
          jobId: job.jobId,
        });
        throw error;
      }
    },

    async runScan(ownerId) {
      const settings = await repository.settings(ownerId);
      const at = now();
      if (!settings.monitoringEnabled) {
        return {
          scannedAt: iso(at),
          rulesEvaluated: 0,
          alertsCreated: 0,
          alertsSuppressed: 0,
          incidentsCreated: 0,
          incidentsGrouped: 0,
          integrationWarnings: 0,
          permissionWarnings: 0,
          dependencyWarnings: 0,
        };
      }
      const sources = await sourceLoader(ownerId, '');
      const eventPage = await allEvents(ownerId, {
        from: new Date(at.getTime() - 60 * 60_000).toISOString(),
        limit: 2_000,
      });
      const detectionEvents = eventPage.items.filter((event) => !isDetectionSuppressedEvent(event));
      const detection = await detectEventAnomalies(ownerId, detectionEvents, at);
      const capabilityRecords = capabilityRecordsFor(sources);
      const failedJobs24h = await repository.countFailedJobs(ownerId, cutoff(at, 1));
      const postureState = await computePosture(
        ownerId,
        sources,
        eventPage.items,
        capabilityRecords,
        failedJobs24h,
      );
      const configContribution =
        postureState.latest && postureState.changed
          ? await raiseConfigDrift(
              ownerId,
              postureState.latest.controls,
              postureState.posture.controls,
              at,
            )
          : emptyContribution();
      await repository.savePosture({
        ownerId,
        overallStatus: postureState.posture.overallStatus,
        fingerprint: postureState.fingerprint,
        controls: postureState.posture.controls,
        generatedAt: postureState.posture.generatedAt,
      });
      const permissions = buildPermissions(sources, eventPage.items, capabilityRecords);
      const integrations = buildIntegrations(sources);
      const integrationContribution = await raiseIntegrationAnomalies(ownerId, integrations, at);
      const integrationWarnings = integrationContribution.warnings;
      const dependencyScan = sources.dependencies[0] ?? null;
      const dependencyWarnings = dependencyScan
        ? dependencyScan.counts.critical + dependencyScan.counts.high
        : 0;
      if (permissions.warnings.length > 0) {
        publish(WATERFLOW_TOPICS.vigilPermissionWarning, {
          count: permissions.warnings.length,
          highestSeverity: highestSeverity(permissions.warnings.map((warning) => warning.severity)),
        });
      }
      if (integrations.warnings.length > 0) {
        publish(WATERFLOW_TOPICS.vigilIntegrationWarning, {
          count: integrations.warnings.length,
          providers: integrations.counts.degraded,
        });
      }
      if (dependencyWarnings > 0) {
        publish(WATERFLOW_TOPICS.vigilDependencyWarning, { count: dependencyWarnings });
      }
      await ingestEvent(ownerId, {
        category: 'system',
        severity: integrationWarnings > 0 || dependencyWarnings > 0 ? 'medium' : 'info',
        sourceModule: 'vigil',
        actor: 'vigil',
        resourceType: 'owner',
        resourceId: 'owner',
        outcome: 'success',
        summary: `VIGIL scan completed: ${detection.alertsCreated + configContribution.alertsCreated + integrationContribution.alertsCreated} alert(s), ${detection.incidentsCreated + configContribution.incidentsCreated + integrationContribution.incidentsCreated} new incident(s).`,
        evidence: {
          alertsCreated:
            detection.alertsCreated +
            configContribution.alertsCreated +
            integrationContribution.alertsCreated,
          alertsSuppressed:
            detection.alertsSuppressed +
            configContribution.alertsSuppressed +
            integrationContribution.alertsSuppressed,
          incidentsCreated:
            detection.incidentsCreated +
            configContribution.incidentsCreated +
            integrationContribution.incidentsCreated,
          incidentsGrouped:
            detection.incidentsGrouped +
            configContribution.incidentsGrouped +
            integrationContribution.incidentsGrouped,
          integrationWarnings,
          permissionWarnings: permissions.warnings.length,
          dependencyWarnings,
        },
        eventType: 'vigil.scan.completed',
      });
      publish(WATERFLOW_TOPICS.vigilPostureUpdated, {
        overallStatus: postureState.posture.overallStatus,
        counts: postureState.posture.counts,
      });
      return {
        scannedAt: iso(at),
        rulesEvaluated: DETECTION_RULES.length,
        alertsCreated:
          detection.alertsCreated +
          configContribution.alertsCreated +
          integrationContribution.alertsCreated,
        alertsSuppressed:
          detection.alertsSuppressed +
          configContribution.alertsSuppressed +
          integrationContribution.alertsSuppressed,
        incidentsCreated:
          detection.incidentsCreated +
          configContribution.incidentsCreated +
          integrationContribution.incidentsCreated,
        incidentsGrouped:
          detection.incidentsGrouped +
          configContribution.incidentsGrouped +
          integrationContribution.incidentsGrouped,
        integrationWarnings,
        permissionWarnings: permissions.warnings.length,
        dependencyWarnings,
      };
    },

    async dependencies(ownerId) {
      const recent = await repository.listDependencyScans(ownerId, 10);
      return { latest: recent[0] ?? null, recent };
    },

    async scanDependencies(ownerId) {
      const started = Date.now();
      const scanAt = now();
      const hash = await lockfileHash(cwd);
      let run;
      try {
        run = await dependencyRunner(cwd);
      } catch (error) {
        run = {
          exitCode: null,
          stdout: '',
          stderr: error instanceof Error ? error.message : 'npm audit could not start.',
          timedOut: false,
        };
      }
      let parsed;
      try {
        parsed = run.exitCode === 0 || run.exitCode === 1 ? parseNpmAudit(run.stdout) : null;
      } catch {
        parsed = null;
      }
      const failed = !parsed;
      const failure = failed ? auditFailureDetail(run) : null;
      const created = await repository.createDependencyScan({
        ownerId,
        status: failed ? 'failed' : 'completed',
        source: 'npm_audit',
        lockfileHash: hash,
        packageCount: parsed?.packageCount ?? 0,
        counts: parsed?.counts ?? { critical: 0, high: 0, moderate: 0, low: 0, info: 0, total: 0 },
        vulnerabilities: parsed?.vulnerabilities ?? [],
        advisorySource: 'npm audit',
        scannedAt: iso(scanAt),
        durationMs: Date.now() - started,
        errorCode: failure?.code ?? null,
        errorDetail: failure?.detail ?? null,
      });
      if (failed) {
        await ingestEvent(ownerId, {
          category: 'system',
          severity: 'medium',
          sourceModule: 'vigil',
          actor: 'vigil',
          resourceType: 'owner',
          resourceId: 'owner',
          outcome: 'failure',
          summary: 'Dependency audit could not complete.',
          evidence: { errorCode: failure?.code, detail: failure?.detail },
          eventType: 'vigil.dependency.scan_failed',
        });
        return created;
      }
      const newKeys = await repository.newDependencyVulnerabilityKeys(
        ownerId,
        created.id,
        created.vulnerabilities,
      );
      if (newKeys.length > 0) {
        const newVulnerabilities = created.vulnerabilities.filter((vulnerability) =>
          newKeys.includes(
            `${vulnerability.packageName}|${vulnerability.range}|${vulnerability.advisory ?? ''}`,
          ),
        );
        const severity = highestSeverity(
          newVulnerabilities.map((vulnerability) => vulnerability.severity),
        );
        const result = await raiseAnomaly({
          ownerId,
          ruleId: 'DEP-001',
          severity,
          confidence: 0.8,
          resource: 'dependencies',
          groupResource: 'owner',
          windowStart: iso(scanAt),
          windowEnd: iso(scanAt),
          observedCount: newKeys.length,
          evidence: newVulnerabilities.slice(0, 10).map((vulnerability) => ({
            eventId: `dependency:${created.id}:${vulnerability.packageName}:${vulnerability.range}`,
            eventType: 'dependency.vulnerability',
            occurredAt: iso(scanAt),
            severity: vulnerability.severity,
            resourceId: vulnerability.packageName,
            summary: `${vulnerability.packageName} ${vulnerability.range}: ${vulnerability.advisory ?? vulnerability.severity}`,
          })),
          fingerprint: createHash('sha256')
            .update(`DEP-001|${[...newKeys].sort().join('|')}`)
            .digest('hex'),
        });
        if (result.anomaly) {
          publish(WATERFLOW_TOPICS.vigilDependencyWarning, {
            count: newKeys.length,
            severity,
            scanId: created.id,
          });
        }
      }
      await ingestEvent(ownerId, {
        category: 'system',
        severity:
          created.counts.critical > 0
            ? 'critical'
            : created.counts.high > 0
              ? 'high'
              : created.counts.moderate > 0
                ? 'medium'
                : 'info',
        sourceModule: 'vigil',
        actor: 'vigil',
        resourceType: 'owner',
        resourceId: 'owner',
        outcome: 'success',
        summary: `Dependency audit completed: ${created.counts.total} vulnerability record(s).`,
        evidence: {
          scanId: created.id,
          counts: created.counts,
          lockfileHash: created.lockfileHash,
          newVulnerabilityKeys: newKeys.length,
        },
        eventType: 'vigil.dependency.scan.completed',
      });
      return { ...created, newVulnerabilityKeys: newKeys };
    },

    async settings(ownerId) {
      return repository.settings(ownerId);
    },

    async updateSettings(ownerId, update) {
      if (
        update.eventRetentionDays !== undefined &&
        (update.eventRetentionDays < 1 || update.eventRetentionDays > 3_650)
      ) {
        throw new ValidationError('Event retention must be between 1 and 3650 days.');
      }
      if (
        update.anomalyRetentionDays !== undefined &&
        (update.anomalyRetentionDays < 1 || update.anomalyRetentionDays > 3_650)
      ) {
        throw new ValidationError('Anomaly retention must be between 1 and 3650 days.');
      }
      if (
        update.dependencyRetentionDays !== undefined &&
        (update.dependencyRetentionDays < 1 || update.dependencyRetentionDays > 3_650)
      ) {
        throw new ValidationError('Dependency retention must be between 1 and 3650 days.');
      }
      if (
        update.notificationDedupeMinutes !== undefined &&
        (update.notificationDedupeMinutes < 1 || update.notificationDedupeMinutes > 10_080)
      ) {
        throw new ValidationError('Notification dedupe must be between 1 and 10080 minutes.');
      }
      const updated = await repository.updateSettings(ownerId, update, iso(now()));
      await ingestEvent(ownerId, {
        category: 'configuration',
        severity: 'low',
        sourceModule: 'vigil',
        actor: 'owner',
        resourceType: 'settings',
        resourceId: 'vigil',
        outcome: 'success',
        summary: 'VIGIL security settings changed.',
        evidence: { ...update },
        eventType: 'vigil.settings.updated',
      });
      return updated;
    },

    async pruneRetention(ownerId, retention, actor) {
      if (
        retention.eventRetentionDays < 1 ||
        retention.eventRetentionDays > 3_650 ||
        retention.anomalyRetentionDays < 1 ||
        retention.anomalyRetentionDays > 3_650 ||
        retention.dependencyRetentionDays < 1 ||
        retention.dependencyRetentionDays > 3_650
      ) {
        throw new ValidationError('Retention values must be between 1 and 3650 days.');
      }
      const at = now();
      const protectedEventIds = await repository.protectedIncidentEventIds(ownerId);
      const result = await repository.pruneRetention({
        ownerId,
        cutoff: cutoff(at, retention.eventRetentionDays),
        anomalyCutoff: cutoff(at, retention.anomalyRetentionDays),
        dependencyCutoff: cutoff(at, retention.dependencyRetentionDays),
        protectedEventIds,
      });
      await ingestEvent(
        ownerId,
        {
          category: 'configuration',
          severity: 'low',
          sourceModule: 'vigil',
          actor,
          resourceType: 'owner',
          resourceId: 'owner',
          outcome: 'success',
          summary: `VIGIL retention removed ${result.deletedAuditEvents} unreferenced VIGIL event(s), ${result.deletedAnomalies} anomaly record(s) and ${result.deletedDependencyScans} dependency scan(s).`,
          evidence: {
            retention,
            protectedIncidentEventIds: result.protectedIncidentEventIds,
            deletedAuditEvents: result.deletedAuditEvents,
            deletedAnomalies: result.deletedAnomalies,
            deletedDependencyScans: result.deletedDependencyScans,
          },
          eventType: 'vigil.retention.completed',
        },
        null,
      );
      return result;
    },

    async ingestEvent(ownerId, input, requestId = null) {
      await ingestEvent(ownerId, input, requestId);
    },
  };

  return service;
}

let defaultService: VigilService | null = null;

export function getVigilService(): VigilService {
  defaultService ??= createVigilService();
  return defaultService;
}

export function resetVigilServiceForTests(): void {
  defaultService = null;
}
