import { createHash } from 'node:crypto';

import type { EnvStatus } from '@/lib/platform/env';

import type {
  DependencyScan,
  PostureStatus,
  SecurityPosture,
  SecurityPostureControl,
} from './types';

export interface PostureSources {
  generatedAt: string;
  env: EnvStatus;
  owner: {
    status: string | null;
    hasPassword: boolean;
    lastLoginAt: string | null;
    recentLogin: boolean;
    securityPreferences: {
      signOutOtherSessionsOnPasswordChange: boolean;
      requireReauthenticationForSensitiveChanges: boolean;
      recoveryDeliveryConfigured: boolean;
    } | null;
  };
  activeSessions: number;
  jobs: {
    storageReady: boolean;
    workerState: 'running' | 'disabled' | 'error';
    approvalRequiredTypes: number;
    failedLast24h: number;
  } | null;
  google: {
    configured: boolean;
    accountConnected: boolean;
    accountVerified: boolean;
    accountExpired: boolean;
    accountRevoked: boolean;
    tokenEncryptionConfigured: boolean;
    connectedServices: number;
    servicesWithMissingScopes: number;
    servicesWithUnexpectedScopes: number;
    lastErrorCode: string | null;
  } | null;
  drive: {
    configured: boolean;
    connected: boolean;
    verified: boolean;
    state: string;
  } | null;
  cloud: {
    accountConnected: boolean;
    accountExpired: boolean;
    accountRevoked: boolean;
    serviceAccountConfigured: boolean;
    projectAllowlistEnforced: boolean;
    projectAllowlistCount: number;
  } | null;
  digital: {
    accountConnected: boolean;
    accountExpired: boolean;
    accountRevoked: boolean;
    adsConfigured: boolean;
    mapsConfigured: boolean;
  } | null;
  caravanConfigured: boolean;
  development: {
    storageReady: boolean;
    commandReady: boolean;
    previewState: string;
  } | null;
  skillforge: {
    storageReady: boolean;
    active: number;
    suspended: number;
    failed: number;
    activeNotRunnable: number;
    policyWarnings: number;
  } | null;
  dependencyScan: DependencyScan | null;
  postureChangedSinceLastScan: boolean | null;
  approvalFailureRecent: boolean;
}

const STATUS_WEIGHT: Record<PostureStatus, number> = {
  secure_verified: 1,
  configured_unverified: 2,
  unknown: 3,
  warning: 4,
  degraded: 5,
  blocked: 6,
};

function control(
  input: Omit<SecurityPostureControl, 'observedAt'> & { observedAt?: string },
  observedAt: string,
): SecurityPostureControl {
  return { ...input, observedAt: input.observedAt ?? observedAt };
}

export function postureFingerprint(controls: readonly SecurityPostureControl[]): string {
  return createHash('sha256')
    .update(
      JSON.stringify(
        controls
          .filter((entry) => entry.id !== 'config.drift')
          .map((entry) => ({
            id: entry.id,
            status: entry.status,
            detail: entry.detail,
            evidence: entry.evidence,
          })),
      ),
    )
    .digest('hex');
}

export function buildSecurityPosture(sources: PostureSources): SecurityPosture {
  const at = sources.generatedAt;
  const controls: SecurityPostureControl[] = [];

  const ownerControlStatus: PostureStatus =
    sources.owner.status === 'active' && sources.owner.hasPassword
      ? sources.owner.recentLogin
        ? 'secure_verified'
        : 'configured_unverified'
      : sources.owner.status === null
        ? 'unknown'
        : 'warning';
  controls.push(
    control(
      {
        id: 'auth.owner-account',
        title: 'Owner account protection',
        category: 'authentication',
        status: ownerControlStatus,
        detail:
          sources.owner.status === 'active' && sources.owner.hasPassword
            ? sources.owner.recentLogin
              ? 'The owner account is active, has a password and has a recorded successful login.'
              : 'The owner account is active and has a password, but no recent successful login was observed.'
            : 'The owner account is not active or has no password.',
        evidence: [
          `status=${sources.owner.status ?? 'missing'}`,
          `password=${sources.owner.hasPassword ? 'configured' : 'missing'}`,
          `recentLogin=${sources.owner.recentLogin ? 'yes' : 'no'}`,
        ],
        recommendation:
          ownerControlStatus === 'secure_verified'
            ? null
            : 'Complete owner enrollment and sign in with the owner account.',
      },
      at,
    ),
  );

  controls.push(
    control(
      {
        id: 'auth.session-signing',
        title: 'Session signing',
        category: 'authentication',
        status:
          sources.env.capabilities.sessionSigning === 'configured'
            ? 'secure_verified'
            : sources.env.capabilities.sessionSigning === 'ephemeral'
              ? 'warning'
              : 'blocked',
        detail:
          sources.env.capabilities.sessionSigning === 'configured'
            ? 'A stable server-side signing secret is configured.'
            : sources.env.capabilities.sessionSigning === 'ephemeral'
              ? 'Sessions use an ephemeral development secret and end on restart.'
              : 'No session signing secret is available in production.',
        evidence: [`sessionSigning=${sources.env.capabilities.sessionSigning}`],
        recommendation:
          sources.env.capabilities.sessionSigning === 'configured'
            ? null
            : 'Configure SESSION_SECRET with at least 32 characters.',
      },
      at,
    ),
  );

  controls.push(
    control(
      {
        id: 'auth.development-session',
        title: 'Development session boundary',
        category: 'authentication',
        status: sources.env.capabilities.devSession ? 'blocked' : 'secure_verified',
        detail: sources.env.capabilities.devSession
          ? 'Development sessions are enabled. This bypass must not be used outside an isolated test environment.'
          : 'Development sessions are disabled and cannot exist in production.',
        evidence: [`devSession=${sources.env.capabilities.devSession ? 'enabled' : 'disabled'}`],
        recommendation: sources.env.capabilities.devSession
          ? 'Disable A_E_ALLOW_DEV_SESSION outside isolated tests.'
          : null,
      },
      at,
    ),
  );

  const adminBoundary: PostureStatus =
    sources.env.capabilities.adminAuthentication || sources.env.capabilities.oidcBoundary
      ? 'configured_unverified'
      : sources.caravanConfigured
        ? 'warning'
        : 'secure_verified';
  controls.push(
    control(
      {
        id: 'auth.admin-boundary',
        title: 'Administrative access boundary',
        category: 'authorization',
        status: adminBoundary,
        detail:
          adminBoundary === 'warning'
            ? 'A CARAVAN link is configured but no administrative or OIDC authentication boundary is configured.'
            : adminBoundary === 'configured_unverified'
              ? 'A separate administrative or OIDC authentication path is configured; a live login is not inferred.'
              : 'No separate administrative bypass is configured.',
        evidence: [
          `adminAuthentication=${sources.env.capabilities.adminAuthentication}`,
          `oidcBoundary=${sources.env.capabilities.oidcBoundary}`,
          `caravanConfigured=${sources.caravanConfigured}`,
        ],
        recommendation:
          adminBoundary === 'warning'
            ? 'Configure A_E_ADMIN_PASSPHRASE_HASH or an OIDC issuer for CARAVAN administration.'
            : null,
      },
      at,
    ),
  );

  const prefs = sources.owner.securityPreferences;
  const recoveryStatus: PostureStatus = prefs?.recoveryDeliveryConfigured
    ? 'secure_verified'
    : prefs
      ? 'warning'
      : 'unknown';
  controls.push(
    control(
      {
        id: 'owner.recovery',
        title: 'Owner recovery readiness',
        category: 'account',
        status: recoveryStatus,
        detail:
          recoveryStatus === 'secure_verified'
            ? 'A recovery delivery path is recorded as configured.'
            : recoveryStatus === 'warning'
              ? 'No recovery delivery path is recorded. A lost credential may require manual intervention.'
              : 'Owner security preferences are unavailable.',
        evidence: [`recoveryDeliveryConfigured=${prefs?.recoveryDeliveryConfigured ?? 'unknown'}`],
        recommendation:
          recoveryStatus === 'warning'
            ? 'Configure an owner-controlled recovery delivery path.'
            : null,
      },
      at,
    ),
  );

  const sessionHygiene: PostureStatus =
    sources.activeSessions === 0
      ? 'unknown'
      : sources.activeSessions > 5
        ? 'warning'
        : 'secure_verified';
  controls.push(
    control(
      {
        id: 'owner.session-hygiene',
        title: 'Active session inventory',
        category: 'session',
        status: sessionHygiene,
        detail:
          sources.activeSessions === 0
            ? 'No active owner session was observed from this request context.'
            : `${sources.activeSessions} active owner session(s) are recorded.`,
        evidence: [`activeSessions=${sources.activeSessions}`],
        recommendation:
          sessionHygiene === 'warning'
            ? 'Review active sessions and revoke any unfamiliar session.'
            : null,
      },
      at,
    ),
  );

  const approvalStatus: PostureStatus = !sources.jobs
    ? 'unknown'
    : !sources.jobs.storageReady
      ? 'blocked'
      : sources.jobs.approvalRequiredTypes > 0
        ? sources.approvalFailureRecent
          ? 'warning'
          : 'secure_verified'
        : 'warning';
  controls.push(
    control(
      {
        id: 'approval.enforcement',
        title: 'Approval enforcement',
        category: 'approval',
        status: approvalStatus,
        detail: !sources.jobs
          ? 'Durable job status is unavailable, so approval enforcement cannot be observed.'
          : !sources.jobs.storageReady
            ? 'Durable job storage is unavailable.'
            : sources.approvalFailureRecent
              ? 'Recent approval-integrity evidence requires review. Exact-payload checks remain enforced.'
              : `${sources.jobs.approvalRequiredTypes} registered job type(s) require exact-payload approval.`,
        evidence: [
          `jobStorageReady=${sources.jobs?.storageReady ?? 'unknown'}`,
          `approvalRequiredTypes=${sources.jobs?.approvalRequiredTypes ?? 0}`,
          `recentApprovalFailure=${sources.approvalFailureRecent}`,
        ],
        recommendation:
          approvalStatus === 'warning'
            ? 'Inspect approval-integrity incidents and keep consequential operations behind fresh approval.'
            : null,
      },
      at,
    ),
  );

  const google = sources.google;
  let integrationStatus: PostureStatus = 'unknown';
  let integrationDetail = 'Google integration status is unavailable.';
  if (!google) {
    integrationStatus = 'unknown';
  } else if (!google.configured) {
    integrationStatus = 'unknown';
    integrationDetail = 'Google OAuth is not configured. No connection is claimed.';
  } else if (google.accountRevoked) {
    integrationStatus = 'degraded';
    integrationDetail = 'The Google account connection was revoked.';
  } else if (google.accountExpired || google.lastErrorCode) {
    integrationStatus = 'degraded';
    integrationDetail = 'The Google connection is configured but expired or has an observed error.';
  } else if (google.accountConnected && google.accountVerified) {
    integrationStatus = 'secure_verified';
    integrationDetail = 'The Google account is connected and a verification timestamp exists.';
  } else if (google.accountConnected) {
    integrationStatus = 'configured_unverified';
    integrationDetail = 'The Google account is connected but has not been verified.';
  } else if (sources.drive?.connected) {
    integrationStatus = 'configured_unverified';
    integrationDetail =
      'Drive is connected through the legacy connection path and is not fully verified.';
  } else {
    integrationStatus = 'unknown';
    integrationDetail = 'Google OAuth is configured but no account is connected.';
  }
  controls.push(
    control(
      {
        id: 'integration.google-connection',
        title: 'Google connection security',
        category: 'integration',
        status: integrationStatus,
        detail: integrationDetail,
        evidence: [
          `configured=${google?.configured ?? 'unknown'}`,
          `connected=${google?.accountConnected ?? false}`,
          `verified=${google?.accountVerified ?? false}`,
          `revoked=${google?.accountRevoked ?? false}`,
          `lastError=${google?.lastErrorCode ?? 'none'}`,
        ],
        recommendation:
          integrationStatus === 'degraded'
            ? 'Reconnect Google or remove the stored connection if it is no longer needed.'
            : null,
      },
      at,
    ),
  );

  const encryptionStatus: PostureStatus =
    google?.configured || sources.drive?.configured
      ? google?.tokenEncryptionConfigured
        ? 'secure_verified'
        : 'blocked'
      : 'unknown';
  controls.push(
    control(
      {
        id: 'credential.encryption',
        title: 'Credential encryption at rest',
        category: 'credential',
        status: encryptionStatus,
        detail:
          encryptionStatus === 'secure_verified'
            ? 'A token encryption key is configured for stored integration credentials.'
            : encryptionStatus === 'blocked'
              ? 'An integration is configured without a token encryption key.'
              : 'No integration credential store is configured.',
        evidence: [
          `tokenEncryptionConfigured=${google?.tokenEncryptionConfigured ?? 'unknown'}`,
          `driveConfigured=${sources.drive?.configured ?? false}`,
        ],
        recommendation:
          encryptionStatus === 'blocked'
            ? 'Configure A_E_TOKEN_ENCRYPTION_KEY before connecting an OAuth provider.'
            : null,
      },
      at,
    ),
  );

  const scopeWarnings =
    (google?.servicesWithMissingScopes ?? 0) + (google?.servicesWithUnexpectedScopes ?? 0);
  const scopeStatus: PostureStatus =
    scopeWarnings > 0 ? 'warning' : google?.connectedServices ? 'secure_verified' : 'unknown';
  controls.push(
    control(
      {
        id: 'integration.scopes',
        title: 'Integration scope review',
        category: 'integration',
        status: scopeStatus,
        detail:
          scopeWarnings > 0
            ? `${scopeWarnings} connected Google service(s) have missing or unexpected scopes.`
            : google?.connectedServices
              ? 'Connected Google services match their declared scope requirements.'
              : 'No connected Google service scopes are available to compare.',
        evidence: [
          `connectedServices=${google?.connectedServices ?? 0}`,
          `missingScopes=${google?.servicesWithMissingScopes ?? 0}`,
          `unexpectedScopes=${google?.servicesWithUnexpectedScopes ?? 0}`,
        ],
        recommendation:
          scopeWarnings > 0
            ? 'Review the integration page and grant only the documented service scopes.'
            : null,
      },
      at,
    ),
  );

  const cloud = sources.cloud;
  const cloudStatus: PostureStatus = !cloud
    ? 'unknown'
    : cloud.accountRevoked
      ? 'degraded'
      : cloud.accountExpired
        ? 'degraded'
        : cloud.projectAllowlistEnforced
          ? 'secure_verified'
          : cloud.accountConnected || cloud.serviceAccountConfigured
            ? 'warning'
            : 'configured_unverified';
  controls.push(
    control(
      {
        id: 'integration.cloud-project-boundary',
        title: 'Google Cloud project boundary',
        category: 'integration',
        status: cloudStatus,
        detail: !cloud
          ? 'Google Cloud status is unavailable.'
          : cloud.projectAllowlistEnforced
            ? `A project allowlist is enforced for ${cloud.projectAllowlistCount} project(s).`
            : 'Cloud credentials are configured without an enforced project allowlist.',
        evidence: [
          `allowlistEnforced=${cloud?.projectAllowlistEnforced ?? 'unknown'}`,
          `allowlistCount=${cloud?.projectAllowlistCount ?? 0}`,
          `serviceAccount=${cloud?.serviceAccountConfigured ?? false}`,
        ],
        recommendation:
          cloudStatus === 'warning'
            ? 'Configure GOOGLE_CLOUD_PROJECT_ALLOWLIST for all cloud project operations.'
            : null,
      },
      at,
    ),
  );

  const digital = sources.digital;
  const digitalConfigured = Boolean(
    digital && (digital.adsConfigured || digital.mapsConfigured || digital.accountConnected),
  );
  const digitalStatus: PostureStatus = !digital
    ? 'unknown'
    : digital.accountRevoked
      ? 'degraded'
      : digital.accountExpired
        ? 'degraded'
        : digitalConfigured
          ? 'configured_unverified'
          : 'unknown';
  controls.push(
    control(
      {
        id: 'integration.digital-credentials',
        title: 'Google Digital credentials',
        category: 'integration',
        status: digitalStatus,
        detail: !digital
          ? 'Google Digital status is unavailable.'
          : digitalConfigured
            ? 'Digital credentials are configured. A live provider operation is not inferred.'
            : 'No Google Digital credential is configured.',
        evidence: [
          `adsConfigured=${digital?.adsConfigured ?? false}`,
          `mapsConfigured=${digital?.mapsConfigured ?? false}`,
          `connected=${digital?.accountConnected ?? false}`,
        ],
        recommendation: null,
      },
      at,
    ),
  );

  const secretWarnings = sources.env.issues.filter((issue) =>
    issue.message.toLowerCase().includes('next_public_'),
  ).length;
  controls.push(
    control(
      {
        id: 'secret.exposure',
        title: 'Secret exposure indicators',
        category: 'configuration',
        status: secretWarnings > 0 ? 'blocked' : 'configured_unverified',
        detail:
          secretWarnings > 0
            ? 'A secret-looking NEXT_PUBLIC_ environment variable was detected in the runtime environment.'
            : 'The runtime environment contains no detected NEXT_PUBLIC_ secret exposure. Repository history and external systems are outside this check.',
        evidence: [
          `publicSecretWarnings=${secretWarnings}`,
          `environmentIssues=${sources.env.issues.length}`,
        ],
        recommendation:
          secretWarnings > 0
            ? 'Move the exposed value out of NEXT_PUBLIC_ and rotate it if it was bundled to the browser.'
            : null,
      },
      at,
    ),
  );

  controls.push(
    control(
      {
        id: 'api.origin-and-validation',
        title: 'API mutation controls',
        category: 'api_security',
        status: 'configured_unverified',
        detail:
          'Same-origin checks, Zod validation and request-size limits are implemented in A E routes. Runtime posture does not claim a live penetration test.',
        evidence: [
          'Same-origin guard: src/lib/platform/http.ts',
          'Owner-only guard: requireOwnerSession',
          'E2E coverage: tests/e2e/security.spec.ts and tests/e2e/vigil.spec.ts',
        ],
        recommendation: null,
      },
      at,
    ),
  );

  controls.push(
    control(
      {
        id: 'api.rate-limits',
        title: 'API rate limiting',
        category: 'api_security',
        status: 'configured_unverified',
        detail:
          'Authentication, research, jobs, Skillforge and VIGIL mutating routes use the existing in-process rate limiter. A live load test is not inferred.',
        evidence: ['RateLimiter: src/lib/platform/rate-limit.ts'],
        recommendation: null,
      },
      at,
    ),
  );

  const dependency = sources.dependencyScan;
  const dependencyStatus: PostureStatus = !dependency
    ? 'unknown'
    : dependency.status === 'failed'
      ? 'degraded'
      : dependency.counts.critical > 0
        ? 'blocked'
        : dependency.counts.high > 0
          ? 'degraded'
          : dependency.counts.moderate > 0 || dependency.counts.low > 0
            ? 'warning'
            : 'secure_verified';
  controls.push(
    control(
      {
        id: 'dependency.audit',
        title: 'Dependency vulnerability audit',
        category: 'supply_chain',
        status: dependencyStatus,
        detail: !dependency
          ? 'No dependency audit has been recorded.'
          : dependency.status === 'failed'
            ? 'The latest dependency audit failed to complete.'
            : `Latest npm audit: ${dependency.counts.critical} critical, ${dependency.counts.high} high, ${dependency.counts.moderate} moderate, ${dependency.counts.low} low. This is not a complete security assessment.`,
        evidence: [
          `scanId=${dependency?.id ?? 'none'}`,
          `scannedAt=${dependency?.scannedAt ?? 'none'}`,
          `advisorySource=${dependency?.advisorySource ?? 'none'}`,
          `lockfileHash=${dependency?.lockfileHash ?? 'none'}`,
        ],
        recommendation:
          dependencyStatus === 'blocked' || dependencyStatus === 'degraded'
            ? 'Review affected packages and plan an owner-approved dependency update.'
            : dependencyStatus === 'unknown'
              ? 'Run an explicit npm dependency audit from VIGIL.'
              : null,
      },
      at,
    ),
  );

  const jobs = sources.jobs;
  const jobsStatus: PostureStatus = !jobs
    ? 'unknown'
    : !jobs.storageReady
      ? 'blocked'
      : jobs.workerState === 'error'
        ? 'degraded'
        : jobs.failedLast24h > 5
          ? 'warning'
          : jobs.workerState === 'disabled'
            ? 'configured_unverified'
            : 'secure_verified';
  controls.push(
    control(
      {
        id: 'jobs.execution-integrity',
        title: 'Durable job execution integrity',
        category: 'job',
        status: jobsStatus,
        detail: !jobs
          ? 'Job status is unavailable.'
          : !jobs.storageReady
            ? 'Job storage is unavailable.'
            : jobs.workerState === 'error'
              ? 'The job worker reports an error state.'
              : jobs.failedLast24h > 5
                ? `${jobs.failedLast24h} failed or blocked jobs were observed in the last 24 hours.`
                : jobs.workerState === 'disabled'
                  ? 'Job storage is ready but the background worker is disabled.'
                  : 'Job storage and the background worker are operational; no unusual failure cluster is recorded.',
        evidence: [
          `storageReady=${jobs?.storageReady ?? 'unknown'}`,
          `worker=${jobs?.workerState ?? 'unknown'}`,
          `failedLast24h=${jobs?.failedLast24h ?? 0}`,
        ],
        recommendation:
          jobsStatus === 'warning' || jobsStatus === 'degraded'
            ? 'Review failed jobs and their incident evidence before retrying.'
            : null,
      },
      at,
    ),
  );

  const skill = sources.skillforge;
  const skillStatus: PostureStatus = !skill
    ? 'unknown'
    : !skill.storageReady
      ? 'blocked'
      : skill.policyWarnings > 0 || skill.suspended > 0 || skill.failed > 0
        ? 'warning'
        : skill.activeNotRunnable > 0
          ? 'configured_unverified'
          : 'secure_verified';
  controls.push(
    control(
      {
        id: 'skillforge.permissions',
        title: 'Skillforge permission compliance',
        category: 'skillforge',
        status: skillStatus,
        detail: !skill
          ? 'Skillforge status is unavailable.'
          : !skill.storageReady
            ? 'Skillforge storage is unavailable.'
            : skill.policyWarnings > 0 || skill.suspended > 0 || skill.failed > 0
              ? 'Skillforge has permission warnings, suspended skills or failed skills that require review.'
              : skill.activeNotRunnable > 0
                ? 'Active skills are recorded but are not currently runnable because a provider is unavailable.'
                : `${skill.active} active skill(s) pass the current permission boundary.`,
        evidence: [
          `active=${skill?.active ?? 0}`,
          `suspended=${skill?.suspended ?? 0}`,
          `failed=${skill?.failed ?? 0}`,
          `policyWarnings=${skill?.policyWarnings ?? 0}`,
        ],
        recommendation:
          skillStatus === 'warning'
            ? 'Review suspended skills and permission warnings in Skillforge.'
            : null,
      },
      at,
    ),
  );

  const development = sources.development;
  const workspaceStatus: PostureStatus = !development
    ? 'unknown'
    : !development.storageReady
      ? 'blocked'
      : development.commandReady
        ? 'secure_verified'
        : 'configured_unverified';
  controls.push(
    control(
      {
        id: 'workspace.isolation',
        title: 'Workspace isolation',
        category: 'workspace',
        status: workspaceStatus,
        detail: !development
          ? 'Development runtime status is unavailable.'
          : !development.storageReady
            ? 'Development workspace storage is unavailable.'
            : development.commandReady
              ? 'Owner-scoped workspace storage and the isolated command runner are available.'
              : 'Workspace storage is available, but isolated command execution is blocked.',
        evidence: [
          `storageReady=${development?.storageReady ?? 'unknown'}`,
          `commandReady=${development?.commandReady ?? 'unknown'}`,
        ],
        recommendation:
          workspaceStatus === 'blocked'
            ? 'Restore owner-scoped workspace storage before using development actions.'
            : null,
      },
      at,
    ),
  );

  const previewStatus: PostureStatus = !development
    ? 'unknown'
    : development.previewState === 'ready'
      ? 'secure_verified'
      : development.previewState === 'error'
        ? 'degraded'
        : development.previewState === 'blocked'
          ? 'blocked'
          : 'configured_unverified';
  controls.push(
    control(
      {
        id: 'preview.runtime',
        title: 'Preview runtime configuration',
        category: 'preview',
        status: previewStatus,
        detail: !development
          ? 'Preview runtime status is unavailable.'
          : development.previewState === 'ready'
            ? 'The isolated preview provider is available.'
            : development.previewState === 'blocked'
              ? 'The preview provider is blocked by its security configuration.'
              : 'The preview provider is configured but not verified as ready.',
        evidence: [`previewState=${development?.previewState ?? 'unknown'}`],
        recommendation:
          previewStatus === 'degraded' || previewStatus === 'blocked'
            ? 'Inspect preview isolation configuration before starting a preview.'
            : null,
      },
      at,
    ),
  );

  const driftStatus: PostureStatus =
    sources.postureChangedSinceLastScan === null
      ? 'unknown'
      : sources.postureChangedSinceLastScan
        ? 'warning'
        : 'secure_verified';
  controls.push(
    control(
      {
        id: 'config.drift',
        title: 'Security configuration drift',
        category: 'configuration',
        status: driftStatus,
        detail:
          sources.postureChangedSinceLastScan === null
            ? 'No previous security posture snapshot exists, so drift cannot be evaluated yet.'
            : sources.postureChangedSinceLastScan
              ? 'Security posture differs from the previous recorded scan.'
              : 'Security posture matches the previous recorded scan.',
        evidence: [`changedSinceLastScan=${sources.postureChangedSinceLastScan ?? 'unknown'}`],
        recommendation: sources.postureChangedSinceLastScan
          ? 'Review the changed controls and confirm the change was intentional.'
          : null,
      },
      at,
    ),
  );

  const counts = Object.fromEntries(
    Object.keys(STATUS_WEIGHT).map((status) => [status, 0]),
  ) as Record<PostureStatus, number>;
  for (const entry of controls) counts[entry.status] += 1;
  const overallStatus =
    [...controls]
      .sort((a, b) => STATUS_WEIGHT[b.status] - STATUS_WEIGHT[a.status])
      .map((entry) => entry.status)[0] ?? 'unknown';

  return {
    overallStatus,
    controls,
    counts,
    generatedAt: at,
    score: null,
    scoreNote:
      'No security score is shown. A single weighted number would hide missing evidence; review each control status instead.',
  };
}
