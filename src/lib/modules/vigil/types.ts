import type { CapabilityRecord } from '@/lib/modules/capabilities';

export const SECURITY_EVENT_CATEGORIES = [
  'authentication',
  'session',
  'authorization',
  'permission',
  'approval',
  'job',
  'integration',
  'credential',
  'skillforge',
  'workspace',
  'preview',
  'rate_limit',
  'api_security',
  'administrative',
  'configuration',
  'system',
] as const;
export type SecurityEventCategory = (typeof SECURITY_EVENT_CATEGORIES)[number];

export const SECURITY_SEVERITIES = ['info', 'low', 'medium', 'high', 'critical'] as const;
export type SecuritySeverity = (typeof SECURITY_SEVERITIES)[number];

export const POSTURE_STATUSES = [
  'secure_verified',
  'configured_unverified',
  'warning',
  'degraded',
  'blocked',
  'unknown',
] as const;
export type PostureStatus = (typeof POSTURE_STATUSES)[number];

export const INCIDENT_STATUSES = [
  'detected',
  'open',
  'investigating',
  'contained',
  'resolved',
  'closed',
  'false_positive',
  'reopened',
  'escalated',
] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const RESPONSE_ACTIONS = [
  'revoke_session',
  'suspend_skill',
  'pause_job',
  'disconnect_integration',
] as const;
export type ResponseAction = (typeof RESPONSE_ACTIONS)[number];

export type SecurityOutcome = 'success' | 'failure' | 'denied' | 'info';

export interface SecurityEventInput {
  category: SecurityEventCategory;
  severity: SecuritySeverity;
  sourceModule: string;
  actor: string;
  resourceType: string;
  resourceId: string | null;
  outcome: SecurityOutcome;
  correlationId?: string | null;
  summary: string;
  evidence?: Record<string, unknown>;
  detectionRuleId?: string | null;
  eventType?: string;
}

export interface SecurityEvent {
  id: string;
  eventType: string;
  category: SecurityEventCategory;
  severity: SecuritySeverity;
  sourceModule: string;
  actor: string;
  occurredAt: string;
  resourceType: string;
  resourceId: string | null;
  outcome: SecurityOutcome;
  correlationId: string | null;
  summary: string;
  evidence: Record<string, unknown>;
  detectionRuleId: string | null;
  origin: 'audit' | 'waterflow';
}

export interface SecurityEventFilters {
  severity?: SecuritySeverity | null;
  category?: SecurityEventCategory | null;
  sourceModule?: string | null;
  outcome?: SecurityOutcome | null;
  from?: string | null;
  to?: string | null;
  limit?: number;
  offset?: number;
}

export interface SecurityEventPage {
  items: SecurityEvent[];
  total: number;
  offset: number;
  limit: number;
  truncated: boolean;
}

export interface SecurityPostureControl {
  id: string;
  title: string;
  category: string;
  status: PostureStatus;
  detail: string;
  evidence: string[];
  recommendation: string | null;
  observedAt: string;
}

export interface SecurityPosture {
  overallStatus: PostureStatus;
  controls: SecurityPostureControl[];
  counts: Record<PostureStatus, number>;
  generatedAt: string;
  score: null;
  scoreNote: string;
}

export interface DetectionRule {
  id: string;
  title: string;
  description: string;
  category: SecurityEventCategory | 'configuration';
  windowMinutes: number;
  threshold: number;
  severity: SecuritySeverity;
  confidence: number;
  grouping: 'owner' | 'resource';
  suppressionMinutes: number;
  recommendedResponse: string;
  falsePositiveConsiderations: string;
}

export interface SecurityAnomaly {
  id: string;
  ruleId: string;
  fingerprint: string;
  severity: SecuritySeverity;
  confidence: number;
  windowStart: string;
  windowEnd: string;
  threshold: number;
  observedCount: number;
  groupingKey: string;
  affectedResource: string;
  evidence: Array<{
    eventId: string;
    eventType: string;
    occurredAt: string;
    severity: SecuritySeverity;
    resourceId: string | null;
    summary: string;
  }>;
  recommendedResponse: string;
  falsePositiveConsiderations: string;
  status: 'open' | 'grouped' | 'dismissed';
  incidentId: string | null;
  detectedAt: string;
  updatedAt: string;
}

export interface IncidentTimelineEntry {
  id: string;
  incidentId: string;
  kind: string;
  actor: string;
  message: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface SecurityIncident {
  id: string;
  severity: SecuritySeverity;
  status: IncidentStatus;
  title: string;
  description: string;
  detectionRuleId: string | null;
  groupingKey: string;
  affectedResources: string[];
  sourceEventIds: string[];
  assignedOwner: string | null;
  recommendedContainment: string[];
  falsePositiveReason: string | null;
  resolutionSummary: string | null;
  createdAt: string;
  updatedAt: string;
  detectedAt: string;
  closedAt: string | null;
}

export interface SecurityIncidentDetail extends SecurityIncident {
  timeline: IncidentTimelineEntry[];
  anomalies: SecurityAnomaly[];
  responses: VigilResponse[];
}

export interface IncidentFilters {
  status?: IncidentStatus | null;
  severity?: SecuritySeverity | null;
  limit?: number;
  offset?: number;
}

export interface IncidentPage {
  items: SecurityIncident[];
  total: number;
  offset: number;
  limit: number;
}

export interface VigilResponse {
  id: string;
  incidentId: string;
  action: ResponseAction;
  targetType: string;
  targetId: string;
  jobId: string;
  status: 'requested' | 'running' | 'completed' | 'failed' | 'rejected' | 'cancelled';
  detail: string;
  errorCode: string | null;
  errorDetail: string | null;
  requestedAt: string;
  completedAt: string | null;
  updatedAt: string;
  jobStatus: string | null;
  approvalStatus: string | null;
  approvalRequired: boolean;
  resultSummary: string | null;
}

export interface DependencyVulnerability {
  packageName: string;
  severity: SecuritySeverity;
  direct: boolean;
  range: string;
  advisory: string | null;
  fixAvailable: boolean;
  url: string | null;
}

export interface DependencyScan {
  id: string;
  status: 'completed' | 'failed';
  source: string;
  lockfileHash: string | null;
  packageCount: number;
  counts: {
    critical: number;
    high: number;
    moderate: number;
    low: number;
    info: number;
    total: number;
  };
  vulnerabilities: DependencyVulnerability[];
  advisorySource: string;
  scannedAt: string;
  durationMs: number;
  errorCode: string | null;
  errorDetail: string | null;
  newVulnerabilityKeys: string[];
}

export interface PermissionInventory {
  generatedAt: string;
  roles: Array<{
    role: string;
    access: string;
    subjects: number;
    evidence: string;
  }>;
  capabilities: Array<{
    permission: 'member' | 'admin';
    count: number;
    items: Array<{
      id: string;
      name: string;
      module: string;
      status: string;
      runnable: boolean;
      risk: CapabilityRecord['risk'];
      approvalPolicy: CapabilityRecord['approvalPolicy'];
    }>;
  }>;
  jobs: Array<{
    permission: string;
    jobTypes: string[];
    approvalRequired: number;
  }>;
  skills: Array<{
    skillId: string;
    name: string;
    lifecycleStatus: string;
    type: string;
    permissions: string[];
    runnable: boolean;
    activeVersion: number | null;
  }>;
  sensitiveOperations: Array<{
    id: string;
    name: string;
    module: string;
    approvalPolicy: string;
    risk: string;
    detail: string;
  }>;
  warnings: Array<{
    id: string;
    severity: SecuritySeverity;
    title: string;
    detail: string;
    resource: string;
    recommendation: string;
  }>;
  changes: Array<{
    eventId: string;
    occurredAt: string;
    title: string;
    detail: string;
    actor: string;
  }>;
}

export interface IntegrationSecurityProvider {
  id: string;
  name: string;
  kind: string;
  state:
    | 'configured'
    | 'connected_unverified'
    | 'connected_verified'
    | 'degraded'
    | 'revoked'
    | 'unavailable'
    | 'unconfigured'
    | 'unknown';
  configured: boolean;
  connected: boolean;
  verified: boolean;
  encryptedAtRest: boolean;
  revoked: boolean;
  scopes: string[];
  grantedScopes: string[];
  missingScopes: string[];
  lastVerifiedAt: string | null;
  lastErrorCode: string | null;
  detail: string;
  limitations: string[];
}

export interface IntegrationSecurityReport {
  generatedAt: string;
  providers: IntegrationSecurityProvider[];
  counts: {
    configured: number;
    verified: number;
    degraded: number;
    revoked: number;
    unconfigured: number;
  };
  warnings: string[];
  limitations: string[];
}

export interface VigilSettings {
  eventRetentionDays: number;
  anomalyRetentionDays: number;
  dependencyRetentionDays: number;
  monitoringEnabled: boolean;
  notificationDedupeMinutes: number;
  updatedAt: string;
}

export interface VigilSettingsUpdate {
  eventRetentionDays?: number;
  anomalyRetentionDays?: number;
  dependencyRetentionDays?: number;
  monitoringEnabled?: boolean;
  notificationDedupeMinutes?: number;
}

export interface VigilOverviewCounts {
  events24h: number;
  highSeverityEvents24h: number;
  openIncidents: number;
  criticalIncidents: number;
  highIncidents: number;
  openAnomalies: number;
  activeSessions: number;
  failedJobs24h: number;
}

export interface VigilDashboard {
  generatedAt: string;
  posture: SecurityPosture;
  counts: VigilOverviewCounts;
  incidents: SecurityIncident[];
  anomalies: SecurityAnomaly[];
  events: SecurityEvent[];
  permissions: PermissionInventory;
  integrations: IntegrationSecurityReport;
  dependencies: {
    latest: DependencyScan | null;
    recent: DependencyScan[];
  };
  settings: VigilSettings;
  sessions: Array<{
    id: string;
    role: string;
    authMethod: string;
    createdAt: string;
    expiresAt: string;
    lastSeenAt: string;
    current: boolean;
  }>;
  limitations: string[];
}

export interface ScanResult {
  scannedAt: string;
  rulesEvaluated: number;
  alertsCreated: number;
  alertsSuppressed: number;
  incidentsCreated: number;
  incidentsGrouped: number;
  integrationWarnings: number;
  permissionWarnings: number;
  dependencyWarnings: number;
}

export interface RetentionPreview {
  cutoff: string;
  auditEventsOwnedByVigil: number;
  protectedIncidentEventIds: number;
  anomaliesEligible: number;
  dependencyScansEligible: number;
}

export interface RetentionResult extends RetentionPreview {
  deletedAuditEvents: number;
  deletedAnomalies: number;
  deletedDependencyScans: number;
}
