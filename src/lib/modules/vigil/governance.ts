import type { CapabilityRecord } from '@/lib/modules/capabilities';
import type { DriveStatus } from '@/lib/modules/google-drive';
import type { CloudStatus } from '@/lib/modules/google-cloud';
import type { DigitalStatus } from '@/lib/modules/google-digital';
import type { GoogleIntegrationStatus } from '@/lib/modules/google';
import type { ProviderStatus } from '@/lib/modules/intelligence';
import type { RegisteredJobType } from '@/lib/modules/jobs';
import type { SkillSummary } from '@/lib/modules/skillforge';
import type { CaravanLinkStatus } from '@/lib/modules/caravan';
import type { EnvStatus } from '@/lib/platform/env';

import { RESPONSE_ACTION_CATALOG } from './catalog';
import type {
  IntegrationSecurityProvider,
  IntegrationSecurityReport,
  PermissionInventory,
  SecurityEvent,
  SecuritySeverity,
} from './types';

export interface PermissionInventorySources {
  generatedAt: string;
  capabilities: CapabilityRecord[];
  jobs: readonly RegisteredJobType[];
  skills: SkillSummary[];
  skillHistory: Array<{
    skillId: string;
    name: string;
    version: number;
    permissions: string[];
    lifecycleStatus: string;
    createdAt: string;
    manifest: Record<string, unknown>;
  }>;
  events: readonly SecurityEvent[];
  ownerActive: boolean;
  adminConfigured: boolean;
  oidcConfigured: boolean;
}

function permissionChangeEvent(event: SecurityEvent): boolean {
  return (
    event.category === 'permission' ||
    (event.category === 'administrative' && event.eventType !== 'owner.enrollment_denied')
  );
}

export function buildPermissionInventory(sources: PermissionInventorySources): PermissionInventory {
  const capabilityGroups = new Map<
    'member' | 'admin',
    PermissionInventory['capabilities'][number]
  >();
  for (const permission of ['member', 'admin'] as const) {
    capabilityGroups.set(permission, { permission, count: 0, items: [] });
  }
  for (const capability of sources.capabilities) {
    const group = capabilityGroups.get(capability.permission);
    if (!group) continue;
    group.count += 1;
    if (group.items.length < 50) {
      group.items.push({
        id: capability.id,
        name: capability.name,
        module: capability.module ?? capability.id.split('.')[0] ?? 'internal',
        status: capability.status,
        runnable: capability.runnable,
        risk: capability.risk,
        approvalPolicy: capability.approvalPolicy,
      });
    }
  }

  const jobGroups = new Map<
    string,
    { permission: string; jobTypes: string[]; approvalRequired: number }
  >();
  for (const type of sources.jobs) {
    for (const permission of type.requiredPermissions.length
      ? type.requiredPermissions
      : ['none']) {
      const group = jobGroups.get(permission) ?? {
        permission,
        jobTypes: [],
        approvalRequired: 0,
      };
      group.jobTypes.push(type.id);
      if (type.approvalPolicy === 'required') group.approvalRequired += 1;
      jobGroups.set(permission, group);
    }
  }

  const warnings: PermissionInventory['warnings'] = [];
  for (const capability of sources.capabilities) {
    if (
      capability.runnable &&
      (capability.risk === 'high' || capability.risk === 'critical') &&
      capability.approvalPolicy === 'none'
    ) {
      warnings.push({
        id: `capability-approval:${capability.id}`,
        severity: 'medium',
        title: 'High-risk capability has no approval gate',
        detail: `${capability.name} is registered as ${capability.risk} risk and runnable without a declared approval policy.`,
        resource: capability.id,
        recommendation:
          'Review whether the capability is genuinely read-only or should be routed through an approved plan task.',
      });
    }
    if (capability.permission === 'admin' && capability.status === 'operational') {
      warnings.push({
        id: `admin-capability:${capability.id}`,
        severity: 'low',
        title: 'Administrative capability is operational',
        detail: `${capability.name} requires administrative access and is currently runnable.`,
        resource: capability.id,
        recommendation: 'Confirm administrative access remains owner-controlled and scoped.',
      });
    }
  }

  const executablePermissions = new Set(['read_only_research']);
  for (const skill of sources.skills) {
    const unsafe = skill.permissions.filter((permission) => !executablePermissions.has(permission));
    if (skill.lifecycleStatus === 'active' && unsafe.length > 0) {
      warnings.push({
        id: `skill-active-permission:${skill.id}`,
        severity: 'high',
        title: 'Active skill declares a non-executable permission',
        detail: `${skill.name} is active while declaring: ${unsafe.join(', ')}. The bounded runtime should prevent this state.`,
        resource: skill.id,
        recommendation:
          'Suspend the skill and inspect its validation evidence before reactivation.',
      });
    } else if (skill.lifecycleStatus !== 'active' && unsafe.length > 0) {
      warnings.push({
        id: `skill-draft-permission:${skill.id}`,
        severity: 'low',
        title: 'Draft skill declares non-executable permissions',
        detail: `${skill.name} remains draft-only because it declares: ${unsafe.join(', ')}.`,
        resource: skill.id,
        recommendation:
          'Remove undeclared permissions or keep the skill draft-only until an enforced boundary exists.',
      });
    }
  }

  const changes: PermissionInventory['changes'] = [];
  for (const event of sources.events.filter(permissionChangeEvent).slice(0, 25)) {
    changes.push({
      eventId: event.id,
      occurredAt: event.occurredAt,
      title: event.summary,
      detail:
        typeof event.evidence.changed === 'object'
          ? JSON.stringify(event.evidence.changed)
          : typeof event.evidence.detail === 'string'
            ? event.evidence.detail
            : event.eventType,
      actor: event.actor,
    });
  }
  const bySkill = new Map<string, typeof sources.skillHistory>();
  for (const version of sources.skillHistory) {
    const list = bySkill.get(version.skillId) ?? [];
    list.push(version);
    bySkill.set(version.skillId, list);
  }
  for (const versions of bySkill.values()) {
    const sorted = [...versions].sort((a, b) => a.version - b.version);
    for (let index = 1; index < sorted.length; index += 1) {
      const previous = sorted[index - 1];
      const current = sorted[index];
      if (!previous || !current) continue;
      if (previous.permissions.join('|') === current.permissions.join('|')) continue;
      changes.push({
        eventId: `skill-version:${current.skillId}:${current.version}`,
        occurredAt: current.createdAt,
        title: `Skill permission set changed: ${current.name}`,
        detail: `v${previous.version} [${previous.permissions.join(', ') || 'none'}] → v${current.version} [${current.permissions.join(', ') || 'none'}]`,
        actor: 'owner',
      });
    }
  }
  changes.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  const sensitiveOperations: PermissionInventory['sensitiveOperations'] = [
    ...sources.capabilities
      .filter((capability) => capability.risk === 'high' || capability.risk === 'critical')
      .slice(0, 50)
      .map((capability) => ({
        id: capability.id,
        name: capability.name,
        module: capability.module ?? capability.id.split('.')[0] ?? 'internal',
        approvalPolicy: capability.approvalPolicy ?? 'none',
        risk: capability.risk ?? 'high',
        detail: capability.description,
      })),
    ...sources.jobs
      .filter((type) => type.approvalPolicy === 'required')
      .map((type) => ({
        id: type.id,
        name: type.name,
        module: 'jobs',
        approvalPolicy: 'required',
        risk: 'high',
        detail: type.description,
      })),
    ...RESPONSE_ACTION_CATALOG.map((spec) => ({
      id: spec.jobType,
      name: spec.label,
      module: 'vigil',
      approvalPolicy: 'required',
      risk: spec.risk,
      detail: spec.description,
    })),
  ];

  return {
    generatedAt: sources.generatedAt,
    roles: [
      {
        role: 'owner',
        access: 'Full owner-scoped access. VIGIL routes require this owner subject.',
        subjects: sources.ownerActive ? 1 : 0,
        evidence: 'owner_profiles + requireOwnerSession',
      },
      {
        role: 'member',
        access:
          'Session role for ordinary account access. The role alone does not grant VIGIL access; the session subject must still be the owner.',
        subjects: sources.ownerActive ? 1 : 0,
        evidence: 'signed session role + owner subject guard',
      },
      {
        role: 'admin',
        access:
          'CARAVAN administrative role. The role alone does not grant VIGIL access; an admin session issued to the owner subject still passes the owner-subject VIGIL guard.',
        subjects: sources.adminConfigured || sources.oidcConfigured ? 1 : 0,
        evidence: 'A_E_ADMIN_PASSPHRASE_HASH or OIDC issuer + owner subject guard',
      },
    ],
    capabilities: [...capabilityGroups.values()],
    jobs: [...jobGroups.values()].sort((a, b) => a.permission.localeCompare(b.permission)),
    skills: sources.skills.map((skill) => ({
      skillId: skill.id,
      name: skill.name,
      lifecycleStatus: skill.lifecycleStatus,
      type: skill.type,
      permissions: skill.permissions,
      runnable: skill.runnable,
      activeVersion: skill.activeVersion,
    })),
    sensitiveOperations,
    warnings,
    changes: changes.slice(0, 25),
  };
}

export interface IntegrationReportSources {
  generatedAt: string;
  env: EnvStatus;
  provider: ProviderStatus | null;
  google: GoogleIntegrationStatus | null;
  drive: DriveStatus | null;
  cloud: CloudStatus | null;
  digital: DigitalStatus | null;
  caravan: CaravanLinkStatus | null;
}

function providerBase(
  input: Omit<IntegrationSecurityProvider, 'limitations'> & { limitations?: string[] },
): IntegrationSecurityProvider {
  return { ...input, limitations: input.limitations ?? [] };
}

export function buildIntegrationSecurityReport(
  sources: IntegrationReportSources,
): IntegrationSecurityReport {
  const providers: IntegrationSecurityProvider[] = [];
  const tokenEncryptionConfigured = sources.google?.config.tokenEncryptionConfigured === true;

  if (sources.provider) {
    providers.push(
      providerBase({
        id: 'gemini',
        name: 'Gemini intelligence',
        kind: 'api_key',
        state:
          sources.provider.state === 'connected'
            ? 'connected_verified'
            : sources.provider.state === 'configured_unverified'
              ? 'configured'
              : sources.provider.state === 'unconfigured'
                ? 'unconfigured'
                : 'degraded',
        configured: sources.provider.state !== 'unconfigured',
        connected: sources.provider.state === 'connected',
        verified: sources.provider.verified,
        encryptedAtRest: false,
        revoked: false,
        scopes: [],
        grantedScopes: [],
        missingScopes: [],
        lastVerifiedAt: sources.provider.lastVerifiedAt,
        lastErrorCode: sources.provider.lastFailure?.code ?? null,
        detail: sources.provider.detail,
        limitations: [
          'The API key is read from the server environment; VIGIL does not inspect its raw value.',
        ],
      }),
    );
  } else {
    providers.push(
      providerBase({
        id: 'gemini',
        name: 'Gemini intelligence',
        kind: 'api_key',
        state: 'unknown',
        configured: false,
        connected: false,
        verified: false,
        encryptedAtRest: false,
        revoked: false,
        scopes: [],
        grantedScopes: [],
        missingScopes: [],
        lastVerifiedAt: null,
        lastErrorCode: null,
        detail: 'Provider status is unavailable.',
      }),
    );
  }

  if (sources.google) {
    const google = sources.google;
    const state = google.account.revoked
      ? 'revoked'
      : google.account.expired
        ? 'degraded'
        : google.account.connected && google.account.lastVerifiedAt
          ? 'connected_verified'
          : google.account.connected
            ? 'connected_unverified'
            : google.config.configured
              ? 'configured'
              : 'unconfigured';
    providers.push(
      providerBase({
        id: 'google-account',
        name: 'Google account',
        kind: 'oauth2',
        state,
        configured: google.config.configured,
        connected: google.account.connected,
        verified: google.account.lastVerifiedAt !== null,
        encryptedAtRest: google.config.tokenEncryptionConfigured,
        revoked: google.account.revoked,
        scopes: google.config.redirectUri ? ['oauth2'] : [],
        grantedScopes: [...google.account.scopes],
        missingScopes: [],
        lastVerifiedAt: google.account.lastVerifiedAt,
        lastErrorCode: google.account.lastErrorCode,
        detail: google.account.connected
          ? `Connected Google account: ${google.account.email ?? 'email not exposed'}.`
          : google.config.configured
            ? 'OAuth configuration exists, but no Google account is connected.'
            : 'Google OAuth is not configured.',
        limitations: [
          'Connected services: ' +
            `${google.services.filter((service) => service.connectionState === 'connected').length}.`,
        ],
      }),
    );
    for (const family of ['workspace', 'media', 'measurement', 'development'] as const) {
      const services = google.services.filter((service) => service.family === family);
      if (services.length === 0) continue;
      const connected = services.filter((service) => service.connectionState === 'connected');
      const degraded = services.filter((service) =>
        ['expired', 'permission_insufficient', 'revoked', 'error'].includes(
          service.connectionState,
        ),
      );
      providers.push(
        providerBase({
          id: `google-${family}`,
          name: `Google ${family}`,
          kind: 'oauth_services',
          state:
            degraded.length > 0
              ? 'degraded'
              : connected.length > 0
                ? connected.some((service) => service.lastVerifiedAt)
                  ? 'connected_verified'
                  : 'connected_unverified'
                : google.config.configured
                  ? 'configured'
                  : 'unconfigured',
          configured: google.config.configured,
          connected: connected.length > 0,
          verified: connected.some((service) => service.lastVerifiedAt !== null),
          encryptedAtRest: google.config.tokenEncryptionConfigured,
          revoked: services.some((service) => service.connectionState === 'revoked'),
          scopes: [...new Set(services.flatMap((service) => [...service.scopes]))],
          grantedScopes: [...new Set(connected.flatMap((service) => [...service.grantedScopes]))],
          missingScopes: [...new Set(services.flatMap((service) => [...service.missingScopes]))],
          lastVerifiedAt:
            connected
              .map((service) => service.lastVerifiedAt)
              .filter((value): value is string => Boolean(value))
              .sort()
              .at(-1) ?? null,
          lastErrorCode: degraded[0]?.lastErrorCode ?? null,
          detail: `${connected.length}/${services.length} ${family} service(s) connected; ${degraded.length} degraded.`,
          limitations: [
            'Credential values are never returned. Service state is read from the existing Google integration status.',
          ],
        }),
      );
    }
  } else {
    providers.push(
      providerBase({
        id: 'google-account',
        name: 'Google account',
        kind: 'oauth2',
        state: 'unknown',
        configured: false,
        connected: false,
        verified: false,
        encryptedAtRest: false,
        revoked: false,
        scopes: [],
        grantedScopes: [],
        missingScopes: [],
        lastVerifiedAt: null,
        lastErrorCode: null,
        detail: 'Google integration status is unavailable.',
      }),
    );
  }

  if (sources.drive) {
    providers.push(
      providerBase({
        id: 'google-drive',
        name: 'Google Drive index',
        kind: 'oauth2_legacy',
        state: sources.drive.connected
          ? sources.drive.verified
            ? 'connected_verified'
            : 'connected_unverified'
          : sources.drive.state === 'revoked'
            ? 'revoked'
            : sources.drive.state === 'error'
              ? 'degraded'
              : sources.drive.configured
                ? 'configured'
                : 'unconfigured',
        configured: sources.drive.configured,
        connected: sources.drive.connected,
        verified: sources.drive.verified,
        encryptedAtRest: tokenEncryptionConfigured,
        revoked: sources.drive.state === 'revoked',
        scopes: [...sources.drive.scopes],
        grantedScopes: [...sources.drive.scopes],
        missingScopes: [...sources.drive.missing],
        lastVerifiedAt: sources.drive.lastVerifiedAt,
        lastErrorCode: null,
        detail: sources.drive.detail,
        limitations: ['Drive metadata and indexed documents are reported, never file contents.'],
      }),
    );
  }

  if (sources.cloud) {
    providers.push(
      providerBase({
        id: 'google-cloud',
        name: 'Google Cloud',
        kind: 'oauth2_service_account',
        state: sources.cloud.account.revoked
          ? 'revoked'
          : sources.cloud.account.expired
            ? 'degraded'
            : sources.cloud.account.connected
              ? 'connected_unverified'
              : sources.cloud.serviceAccount.configured
                ? 'configured'
                : 'unconfigured',
        configured: sources.cloud.account.connected || sources.cloud.serviceAccount.configured,
        connected: sources.cloud.account.connected,
        verified: false,
        encryptedAtRest: tokenEncryptionConfigured,
        revoked: sources.cloud.account.revoked,
        scopes: [],
        grantedScopes: [],
        missingScopes: [],
        lastVerifiedAt: sources.cloud.checkedAt,
        lastErrorCode: sources.cloud.account.expired ? 'account_expired' : null,
        detail: sources.cloud.projectAllowlist.enforced
          ? `Project allowlist enforced for ${sources.cloud.projectAllowlist.count} project(s).`
          : 'No project allowlist is enforced.',
        limitations: [
          'Service-account details are masked by the existing Cloud status surface.',
          ...sources.cloud.limitations,
        ],
      }),
    );
  }

  if (sources.digital) {
    providers.push(
      providerBase({
        id: 'google-digital',
        name: 'Google Digital',
        kind: 'api_credentials',
        state: sources.digital.account.revoked
          ? 'revoked'
          : sources.digital.account.expired
            ? 'degraded'
            : sources.digital.credentials.adsDeveloperToken.configured ||
                sources.digital.credentials.mapsApiKey.configured ||
                sources.digital.account.connected
              ? 'configured'
              : 'unconfigured',
        configured:
          sources.digital.credentials.adsDeveloperToken.configured ||
          sources.digital.credentials.mapsApiKey.configured ||
          sources.digital.account.connected,
        connected: sources.digital.account.connected,
        verified: sources.digital.providers.some((provider) => provider.verified),
        encryptedAtRest: sources.digital.credentials.mapsApiKey.configured
          ? tokenEncryptionConfigured
          : false,
        revoked: sources.digital.account.revoked,
        scopes: [],
        grantedScopes: [],
        missingScopes: [],
        lastVerifiedAt: null,
        lastErrorCode: sources.digital.account.expired ? 'account_expired' : null,
        detail:
          'Google Ads and Maps credential status is reported without exposing credential values.',
        limitations: sources.digital.limitations,
      }),
    );
  }

  if (sources.caravan) {
    providers.push(
      providerBase({
        id: 'caravan',
        name: 'CARAVAN API',
        kind: 'bearer_api',
        state:
          sources.caravan.state === 'connected'
            ? 'connected_verified'
            : sources.caravan.state === 'configured_unverified'
              ? 'configured'
              : sources.caravan.state === 'error'
                ? 'degraded'
                : 'unconfigured',
        configured: sources.caravan.state !== 'unconfigured',
        connected: sources.caravan.state === 'connected',
        verified: sources.caravan.state === 'connected',
        encryptedAtRest: false,
        revoked: false,
        scopes: [],
        grantedScopes: [],
        missingScopes: [],
        lastVerifiedAt: null,
        lastErrorCode: sources.caravan.state === 'error' ? 'link_error' : null,
        detail: sources.caravan.detail,
        limitations: [
          'A E communicates only through CARAVAN’s authorised HTTP API. No CARAVAN database is accessed.',
        ],
      }),
    );
  }

  const counts = {
    configured: providers.filter(
      (provider) => provider.configured && provider.state !== 'unconfigured',
    ).length,
    verified: providers.filter((provider) => provider.verified).length,
    degraded: providers.filter(
      (provider) => provider.state === 'degraded' || provider.state === 'revoked',
    ).length,
    revoked: providers.filter((provider) => provider.revoked).length,
    unconfigured: providers.filter((provider) => provider.state === 'unconfigured').length,
  };
  const warnings: string[] = [];
  if (providers.some((provider) => provider.configured && !provider.encryptedAtRest)) {
    warnings.push(
      'At least one configured provider does not report credential encryption at rest.',
    );
  }
  if (providers.some((provider) => provider.state === 'connected_unverified')) {
    warnings.push('A provider is connected but not verified by a live check.');
  }
  if (providers.some((provider) => provider.state === 'degraded' || provider.state === 'revoked')) {
    warnings.push('A provider is degraded or revoked. Dependent services may be unavailable.');
  }
  if (providers.some((provider) => provider.missingScopes.length > 0)) {
    warnings.push('At least one Google service is missing a declared scope.');
  }

  return {
    generatedAt: sources.generatedAt,
    providers,
    counts,
    warnings,
    limitations: [
      'Provider readiness is not a security certification. A configured provider is not automatically secure.',
      `Runtime environment: ${sources.env.environment}. Secret values are never included.`,
    ],
  };
}

export function highestSeverity(severities: readonly SecuritySeverity[]): SecuritySeverity {
  const order: SecuritySeverity[] = ['info', 'low', 'medium', 'high', 'critical'];
  return severities.reduce<SecuritySeverity>(
    (current, candidate) =>
      order.indexOf(candidate) > order.indexOf(current) ? candidate : current,
    'info',
  );
}
