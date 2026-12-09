import type { DetectionRule, ResponseAction, SecuritySeverity } from './types';

export const DETECTION_RULES: readonly DetectionRule[] = [
  {
    id: 'AUTH-001',
    title: 'Repeated authentication failures',
    description: 'Five or more failed authentication events for the owner within fifteen minutes.',
    category: 'authentication',
    windowMinutes: 15,
    threshold: 5,
    severity: 'high',
    confidence: 0.65,
    grouping: 'owner',
    suppressionMinutes: 30,
    recommendedResponse:
      'Review the failed authentication evidence. If the owner did not cause it, consider rotating the affected credential and revoking unfamiliar sessions.',
    falsePositiveConsiderations:
      'A forgotten password, password-manager retry loop or intentional credential testing can produce repeated failures.',
  },
  {
    id: 'AUTH-002',
    title: 'Repeated authorization failures',
    description: 'Three or more denied authorization events within fifteen minutes.',
    category: 'authorization',
    windowMinutes: 15,
    threshold: 3,
    severity: 'high',
    confidence: 0.7,
    grouping: 'owner',
    suppressionMinutes: 30,
    recommendedResponse:
      'Inspect the affected resources and session. Revoke a session only after confirming it is not the owner’s active session.',
    falsePositiveConsiderations:
      'Expired sessions, stale browser tabs or a member account trying an owner-only surface can produce denials.',
  },
  {
    id: 'AUTH-003',
    title: 'Unusual session revocation burst',
    description: 'Three or more session revocation events within ten minutes.',
    category: 'session',
    windowMinutes: 10,
    threshold: 3,
    severity: 'medium',
    confidence: 0.6,
    grouping: 'owner',
    suppressionMinutes: 30,
    recommendedResponse:
      'Confirm the owner initiated the revocations. Review remaining active sessions and sign in again if the activity is unexplained.',
    falsePositiveConsiderations:
      'A password change, security cleanup or repeated sign-out can legitimately revoke several sessions.',
  },
  {
    id: 'PERM-001',
    title: 'Security-sensitive owner changes',
    description:
      'Two or more identity, password or permission-related owner changes within one hour.',
    category: 'permission',
    windowMinutes: 60,
    threshold: 2,
    severity: 'medium',
    confidence: 0.65,
    grouping: 'owner',
    suppressionMinutes: 60,
    recommendedResponse:
      'Verify the changes were intentional. Permission changes must continue through the original authorization path.',
    falsePositiveConsiderations:
      'Initial enrollment, a deliberate profile update or planned credential maintenance can create several expected changes.',
  },
  {
    id: 'APPROVAL-001',
    title: 'Approval integrity failure',
    description:
      'A job or skill approval failed its exact-payload or validation-integrity check within thirty minutes.',
    category: 'approval',
    windowMinutes: 30,
    threshold: 1,
    severity: 'medium',
    confidence: 0.55,
    grouping: 'owner',
    suppressionMinutes: 30,
    recommendedResponse:
      'Inspect the exact job payload and validation evidence. Re-request approval only after the target and action are stable.',
    falsePositiveConsiderations:
      'A version or payload may legitimately change while approval is pending; the safety check should reject the stale approval.',
  },
  {
    id: 'EXEC-001',
    title: 'Repeated job execution failures',
    description: 'Three or more failed job executions within thirty minutes.',
    category: 'job',
    windowMinutes: 30,
    threshold: 3,
    severity: 'medium',
    confidence: 0.55,
    grouping: 'owner',
    suppressionMinutes: 30,
    recommendedResponse:
      'Inspect job error codes, pause eligible queued jobs if needed and review the affected integration or runtime.',
    falsePositiveConsiderations:
      'Provider outages, expired credentials and ordinary validation failures can produce clustered job failures.',
  },
  {
    id: 'EXEC-002',
    title: 'Unexpected skill execution boundary',
    description:
      'Two or more skill execution failures involving draft-only, inactive, permission or provider boundaries within fifteen minutes.',
    category: 'skillforge',
    windowMinutes: 15,
    threshold: 2,
    severity: 'high',
    confidence: 0.7,
    grouping: 'resource',
    suppressionMinutes: 30,
    recommendedResponse:
      'Inspect the skill and job evidence. Suspend the skill if it appears to be attempting undeclared capabilities.',
    falsePositiveConsiderations:
      'A provider outage or an owner testing a draft-only manifest can cause a boundary failure.',
  },
  {
    id: 'INTEG-001',
    title: 'Repeated integration authentication failures',
    description: 'Three or more Google OAuth or authorization failures within thirty minutes.',
    category: 'integration',
    windowMinutes: 30,
    threshold: 3,
    severity: 'medium',
    confidence: 0.6,
    grouping: 'resource',
    suppressionMinutes: 60,
    recommendedResponse:
      'Verify the integration state. Reconnect the service or revoke the connection if the failures are unexplained.',
    falsePositiveConsiderations:
      'Expired refresh tokens, an owner-initiated disconnect or a Google consent change can cause expected authentication failures.',
  },
  {
    id: 'INTEG-002',
    title: 'Integration security degradation',
    description: 'A configured integration is revoked, degraded or missing a declared scope.',
    category: 'integration',
    windowMinutes: 1,
    threshold: 1,
    severity: 'high',
    confidence: 0.75,
    grouping: 'resource',
    suppressionMinutes: 60,
    recommendedResponse:
      'Review the provider state and affected scopes. Disconnect an integration only through its existing approved response path.',
    falsePositiveConsiderations:
      'An owner-initiated disconnect, expired consent or provider outage can legitimately change integration state.',
  },
  {
    id: 'API-001',
    title: 'Repeated rate-limit denials',
    description: 'Five or more rate-limit denials within ten minutes.',
    category: 'rate_limit',
    windowMinutes: 10,
    threshold: 5,
    severity: 'high',
    confidence: 0.75,
    grouping: 'owner',
    suppressionMinutes: 30,
    recommendedResponse:
      'Review recent API evidence and confirm whether the traffic came from the owner or an automated client.',
    falsePositiveConsiderations:
      'Load tests, retry storms and owner-configured elevated test limits can create expected denials.',
  },
  {
    id: 'API-002',
    title: 'Repeated API security failures',
    description: 'Three or more security-relevant API denials within fifteen minutes.',
    category: 'api_security',
    windowMinutes: 15,
    threshold: 3,
    severity: 'high',
    confidence: 0.7,
    grouping: 'owner',
    suppressionMinutes: 30,
    recommendedResponse:
      'Inspect authentication and same-origin evidence. Revoke an unfamiliar session only after confirming it is not the current session.',
    falsePositiveConsiderations:
      'Expired sessions, malformed clients and deliberate cross-origin tests can produce denials.',
  },
  {
    id: 'CONFIG-001',
    title: 'Security configuration drift',
    description:
      'A security posture control changed status or evidence since the previous recorded scan.',
    category: 'configuration',
    windowMinutes: 1,
    threshold: 1,
    severity: 'medium',
    confidence: 0.6,
    grouping: 'owner',
    suppressionMinutes: 60,
    recommendedResponse:
      'Compare the previous and current posture evidence. Confirm an intentional configuration change; revert unexplained weakening.',
    falsePositiveConsiderations:
      'Deployments, credential rotation and intentional setting changes legitimately alter posture evidence.',
  },
  {
    id: 'DEP-001',
    title: 'New dependency vulnerability',
    description:
      'A new moderate, high or critical dependency vulnerability appeared since the previous audit.',
    category: 'system',
    windowMinutes: 1,
    threshold: 1,
    severity: 'high',
    confidence: 0.8,
    grouping: 'owner',
    suppressionMinutes: 1_440,
    recommendedResponse:
      'Review the affected packages and version ranges. Upgrade only through an owner-approved dependency change; VIGIL does not auto-remediate.',
    falsePositiveConsiderations:
      'A lockfile update or advisory publication can legitimately introduce a newly reported vulnerability.',
  },
] as const;

export const DETECTION_RULE_BY_ID = new Map(DETECTION_RULES.map((rule) => [rule.id, rule]));

export const SEVERITY_WEIGHT: Record<SecuritySeverity, number> = {
  info: 1,
  low: 2,
  medium: 3,
  high: 4,
  critical: 5,
};

export interface ResponseActionSpec {
  action: ResponseAction;
  jobType: string;
  label: string;
  description: string;
  targetType: string;
  targetLabel: string;
  risk: 'medium' | 'high' | 'critical';
  reversible: string;
  approvalRequired: true;
}

export const RESPONSE_ACTION_CATALOG: readonly ResponseActionSpec[] = [
  {
    action: 'revoke_session',
    jobType: 'vigil.response.revoke_session',
    label: 'Revoke session',
    description:
      'Revokes one selected owner session through the existing server-side session registry. The current session cannot be revoked this way.',
    targetType: 'session',
    targetLabel: 'Session ID',
    risk: 'medium',
    reversible: 'The owner can sign in again to create a new session.',
    approvalRequired: true,
  },
  {
    action: 'suspend_skill',
    jobType: 'vigil.response.suspend_skill',
    label: 'Suspend Skillforge skill',
    description:
      'Suspends one Skillforge skill through its existing lifecycle service. The skill becomes non-runnable until revalidated and activated.',
    targetType: 'skill',
    targetLabel: 'Skill ID',
    risk: 'medium',
    reversible: 'Fresh validation and a new activation approval can restore the skill.',
    approvalRequired: true,
  },
  {
    action: 'pause_job',
    jobType: 'vigil.response.pause_job',
    label: 'Pause queued job',
    description:
      'Pauses one eligible queued, retry-waiting or approval-waiting job through the existing durable job service.',
    targetType: 'job',
    targetLabel: 'Job ID',
    risk: 'medium',
    reversible: 'The owner can resume the paused job from the Job Centre.',
    approvalRequired: true,
  },
  {
    action: 'disconnect_integration',
    jobType: 'vigil.response.disconnect_integration',
    label: 'Disconnect Google service',
    description:
      'Disconnects one configured Google service through the existing integration service and revokes its stored access where supported.',
    targetType: 'integration',
    targetLabel: 'Google service ID',
    risk: 'high',
    reversible: 'The owner can reconnect and grant consent again.',
    approvalRequired: true,
  },
] as const;

export const RESPONSE_ACTION_BY_ACTION = new Map(
  RESPONSE_ACTION_CATALOG.map((spec) => [spec.action, spec]),
);

export const VIGIL_RECOMMENDATIONS = {
  requireReview:
    'Keep the incident open for owner review. A single failed request is not proof of malicious intent.',
  rotateCredentials:
    'Credential rotation remains an owner action. VIGIL does not change passwords or rotate credentials automatically.',
  configuration:
    'Security configuration changes must go through their original settings and authorization path.',
  noDestructiveAutomation:
    'VIGIL does not delete accounts, change passwords, rotate credentials, delete audit evidence or perform unauthorised external actions.',
} as const;
