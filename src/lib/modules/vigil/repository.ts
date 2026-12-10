/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous. */
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';

import type { AuditEventSource, OutboxEventSource } from './events';
import type {
  DependencyScan,
  DependencyVulnerability,
  IncidentPage,
  IncidentStatus,
  IncidentTimelineEntry,
  RetentionPreview,
  RetentionResult,
  ScanResult,
  SecurityAnomaly,
  SecurityIncident,
  SecurityIncidentDetail,
  SecuritySeverity,
  VigilResponse,
  VigilSettings,
  VigilSettingsUpdate,
} from './types';
import { SECURITY_SEVERITIES, type ResponseAction } from './types';

const DEFAULT_SETTINGS: Omit<VigilSettings, 'updatedAt'> = {
  eventRetentionDays: 365,
  anomalyRetentionDays: 90,
  dependencyRetentionDays: 365,
  monitoringEnabled: true,
  notificationDedupeMinutes: 60,
};

interface AuditRow {
  id: string;
  event_type: string;
  outcome: string;
  request_id: string | null;
  metadata_json: string;
  created_at: string;
}

interface OutboxRow {
  event_id: string;
  topic: string;
  source: string;
  occurred_at: string;
  payload_json: string;
}

interface IncidentRow {
  id: string;
  owner_id: string;
  severity: SecuritySeverity;
  status: IncidentStatus;
  title: string;
  description: string;
  detection_rule_id: string | null;
  grouping_key: string;
  affected_resources_json: string;
  source_event_ids_json: string;
  assigned_owner: string | null;
  recommended_containment_json: string;
  false_positive_reason: string | null;
  resolution_summary: string | null;
  created_at: string;
  updated_at: string;
  detected_at: string;
  closed_at: string | null;
}

interface TimelineRow {
  id: string;
  incident_id: string;
  kind: string;
  actor: string;
  message: string;
  metadata_json: string;
  created_at: string;
}

interface AnomalyRow {
  id: string;
  owner_id: string;
  rule_id: string;
  fingerprint: string;
  severity: SecuritySeverity;
  confidence: number;
  window_start: string;
  window_end: string;
  threshold: number;
  observed_count: number;
  grouping_key: string;
  affected_resource: string;
  evidence_json: string;
  recommended_response: string;
  false_positive_considerations: string;
  status: SecurityAnomaly['status'];
  incident_id: string | null;
  detected_at: string;
  updated_at: string;
}

interface ResponseRow {
  id: string;
  owner_id: string;
  incident_id: string;
  action: ResponseAction;
  target_type: string;
  target_id: string;
  job_id: string;
  status: VigilResponse['status'];
  detail: string;
  error_code: string | null;
  error_detail: string | null;
  requested_at: string;
  completed_at: string | null;
  updated_at: string;
  job_status: string | null;
  approval_status: string | null;
  approval_required: number | null;
  result_summary: string | null;
}

interface DependencyScanRow {
  id: string;
  owner_id: string;
  status: 'completed' | 'failed';
  source: string;
  lockfile_hash: string | null;
  package_count: number;
  critical: number;
  high: number;
  moderate: number;
  low: number;
  info: number;
  total: number;
  vulnerabilities_json: string;
  advisory_source: string;
  scanned_at: string;
  duration_ms: number;
  error_code: string | null;
  error_detail: string | null;
  created_at: string;
}

interface SettingsRow {
  owner_id: string;
  event_retention_days: number;
  anomaly_retention_days: number;
  dependency_retention_days: number;
  monitoring_enabled: number;
  notification_dedupe_minutes: number;
  updated_at: string;
}

interface PostureRow {
  id: string;
  owner_id: string;
  overall_status: string;
  fingerprint: string;
  controls_json: string;
  generated_at: string;
}

function parseObject(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function parseArray<T>(value: string): T[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function stringArray(value: string): string[] {
  return parseArray<unknown>(value).filter((entry): entry is string => typeof entry === 'string');
}

function toIncident(row: IncidentRow): SecurityIncident {
  return {
    id: row.id,
    severity: row.severity,
    status: row.status,
    title: row.title,
    description: row.description,
    detectionRuleId: row.detection_rule_id,
    groupingKey: row.grouping_key,
    affectedResources: stringArray(row.affected_resources_json),
    sourceEventIds: stringArray(row.source_event_ids_json),
    assignedOwner: row.assigned_owner,
    recommendedContainment: stringArray(row.recommended_containment_json),
    falsePositiveReason: row.false_positive_reason,
    resolutionSummary: row.resolution_summary,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    detectedAt: row.detected_at,
    closedAt: row.closed_at,
  };
}

function toTimeline(row: TimelineRow): IncidentTimelineEntry {
  return {
    id: row.id,
    incidentId: row.incident_id,
    kind: row.kind,
    actor: row.actor,
    message: row.message,
    metadata: parseObject(row.metadata_json),
    createdAt: row.created_at,
  };
}

function toAnomaly(row: AnomalyRow): SecurityAnomaly {
  return {
    id: row.id,
    ruleId: row.rule_id,
    fingerprint: row.fingerprint,
    severity: row.severity,
    confidence: Number(row.confidence),
    windowStart: row.window_start,
    windowEnd: row.window_end,
    threshold: Number(row.threshold),
    observedCount: Number(row.observed_count),
    groupingKey: row.grouping_key,
    affectedResource: row.affected_resource,
    evidence: parseArray<SecurityAnomaly['evidence'][number]>(row.evidence_json),
    recommendedResponse: row.recommended_response,
    falsePositiveConsiderations: row.false_positive_considerations,
    status: row.status,
    incidentId: row.incident_id,
    detectedAt: row.detected_at,
    updatedAt: row.updated_at,
  };
}

function toResponse(row: ResponseRow): VigilResponse {
  return {
    id: row.id,
    incidentId: row.incident_id,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    jobId: row.job_id,
    status: row.status,
    detail: row.detail,
    errorCode: row.error_code,
    errorDetail: row.error_detail,
    requestedAt: row.requested_at,
    completedAt: row.completed_at,
    updatedAt: row.updated_at,
    jobStatus: row.job_status,
    approvalStatus: row.approval_status,
    approvalRequired: Number(row.approval_required ?? 0) === 1,
    resultSummary: row.result_summary,
  };
}

function toDependencyVulnerability(value: unknown): DependencyVulnerability | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const severity = SECURITY_SEVERITIES.includes(record.severity as SecuritySeverity)
    ? (record.severity as SecuritySeverity)
    : null;
  if (!severity || typeof record.packageName !== 'string') return null;
  return {
    packageName: record.packageName.slice(0, 200),
    severity,
    direct: record.direct === true,
    range: typeof record.range === 'string' ? record.range.slice(0, 200) : '',
    advisory: typeof record.advisory === 'string' ? record.advisory.slice(0, 300) : null,
    fixAvailable: record.fixAvailable === true,
    url:
      typeof record.url === 'string' && record.url.startsWith('https://')
        ? record.url.slice(0, 300)
        : null,
  };
}

function toDependencyScan(row: DependencyScanRow, newKeys: string[] = []): DependencyScan {
  return {
    id: row.id,
    status: row.status,
    source: row.source,
    lockfileHash: row.lockfile_hash,
    packageCount: Number(row.package_count),
    counts: {
      critical: Number(row.critical),
      high: Number(row.high),
      moderate: Number(row.moderate),
      low: Number(row.low),
      info: Number(row.info),
      total: Number(row.total),
    },
    vulnerabilities: parseArray<unknown>(row.vulnerabilities_json)
      .map(toDependencyVulnerability)
      .filter((entry): entry is DependencyVulnerability => entry !== null),
    advisorySource: row.advisory_source,
    scannedAt: row.scanned_at,
    durationMs: Number(row.duration_ms),
    errorCode: row.error_code,
    errorDetail: row.error_detail,
    newVulnerabilityKeys: newKeys,
  };
}

function toSettings(row: SettingsRow | undefined): VigilSettings {
  if (!row) {
    return { ...DEFAULT_SETTINGS, updatedAt: new Date(0).toISOString() };
  }
  return {
    eventRetentionDays: Number(row.event_retention_days),
    anomalyRetentionDays: Number(row.anomaly_retention_days),
    dependencyRetentionDays: Number(row.dependency_retention_days),
    monitoringEnabled: Number(row.monitoring_enabled) === 1,
    notificationDedupeMinutes: Number(row.notification_dedupe_minutes),
    updatedAt: row.updated_at,
  };
}

export interface CreateIncidentInput {
  ownerId: string;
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
  timestamp: string;
}

export interface IncidentPatch {
  status?: IncidentStatus;
  severity?: SecuritySeverity;
  assignedOwner?: string | null;
  falsePositiveReason?: string | null;
  resolutionSummary?: string | null;
  updatedAt?: string;
  closedAt?: string | null;
  appendAffectedResources?: string[];
  appendSourceEventIds?: string[];
  detectionRuleId?: string | null;
}

export interface CreateAnomalyInput {
  ownerId: string;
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
  evidence: SecurityAnomaly['evidence'];
  recommendedResponse: string;
  falsePositiveConsiderations: string;
  detectedAt: string;
}

export interface CreateResponseInput {
  ownerId: string;
  incidentId: string;
  action: ResponseAction;
  targetType: string;
  targetId: string;
  jobId: string;
  detail: string;
  requestedAt: string;
}

export interface CreateDependencyScanInput {
  ownerId: string;
  status: 'completed' | 'failed';
  source: string;
  lockfileHash: string | null;
  packageCount: number;
  counts: DependencyScan['counts'];
  vulnerabilities: DependencyVulnerability[];
  advisorySource: string;
  scannedAt: string;
  durationMs: number;
  errorCode: string | null;
  errorDetail: string | null;
}

export interface VigilRepository {
  listAuditEvents(
    ownerId: string,
    options?: { from?: string | null; to?: string | null; limit?: number },
  ): Promise<AuditEventSource[]>;
  listOutboxEvents(
    ownerId: string,
    options?: { from?: string | null; to?: string | null; limit?: number },
  ): Promise<OutboxEventSource[]>;
  countFailedJobs(ownerId: string, since: string): Promise<number>;
  countActiveSessions(ownerId: string): Promise<number>;
  listSkillPermissionHistory(ownerId: string): Promise<
    Array<{
      skillId: string;
      name: string;
      version: number;
      permissions: string[];
      lifecycleStatus: string;
      createdAt: string;
      manifest: Record<string, unknown>;
    }>
  >;

  findActiveIncident(ownerId: string, groupingKey: string): Promise<SecurityIncident | null>;
  createIncident(input: CreateIncidentInput): Promise<SecurityIncident>;
  getIncident(ownerId: string, id: string): Promise<SecurityIncident | null>;
  listIncidents(
    ownerId: string,
    options?: {
      status?: IncidentStatus | null;
      severity?: SecuritySeverity | null;
      limit?: number;
      offset?: number;
    },
  ): Promise<IncidentPage>;
  countOpenIncidents(ownerId: string): Promise<{
    total: number;
    critical: number;
    high: number;
  }>;
  updateIncident(
    ownerId: string,
    id: string,
    patch: IncidentPatch,
  ): Promise<SecurityIncident | null>;
  listTimeline(
    ownerId: string,
    incidentId: string,
    limit?: number,
  ): Promise<IncidentTimelineEntry[]>;
  appendTimeline(input: {
    ownerId: string;
    incidentId: string;
    kind: string;
    actor: string;
    message: string;
    metadata?: Record<string, unknown>;
    createdAt: string;
  }): Promise<IncidentTimelineEntry>;
  getIncidentDetail(
    ownerId: string,
    id: string,
    includeResponses: () => Promise<VigilResponse[]>,
  ): Promise<SecurityIncidentDetail | null>;
  protectedIncidentEventIds(ownerId: string): Promise<string[]>;

  findAnomaly(ownerId: string, fingerprint: string): Promise<SecurityAnomaly | null>;
  createAnomaly(input: CreateAnomalyInput): Promise<SecurityAnomaly>;
  getAnomaly(ownerId: string, id: string): Promise<SecurityAnomaly | null>;
  listAnomalies(
    ownerId: string,
    options?: { status?: SecurityAnomaly['status'] | null; limit?: number },
  ): Promise<SecurityAnomaly[]>;
  countOpenAnomalies(ownerId: string): Promise<number>;
  listAnomaliesForIncident(ownerId: string, incidentId: string): Promise<SecurityAnomaly[]>;
  attachAnomaly(ownerId: string, id: string, incidentId: string, updatedAt: string): Promise<void>;

  createResponse(input: CreateResponseInput): Promise<VigilResponse>;
  getResponse(ownerId: string, id: string): Promise<VigilResponse | null>;
  getResponseForJob(ownerId: string, jobId: string): Promise<VigilResponse | null>;
  listResponses(
    ownerId: string,
    incidentId?: string | null,
    limit?: number,
  ): Promise<VigilResponse[]>;
  updateResponse(
    ownerId: string,
    id: string,
    patch: {
      status: VigilResponse['status'];
      errorCode?: string | null;
      errorDetail?: string | null;
      completedAt?: string | null;
      updatedAt: string;
    },
  ): Promise<VigilResponse | null>;

  createDependencyScan(input: CreateDependencyScanInput): Promise<DependencyScan>;
  latestDependencyScan(ownerId: string): Promise<DependencyScan | null>;
  previousDependencyScan(ownerId: string, id: string): Promise<DependencyScan | null>;
  listDependencyScans(ownerId: string, limit?: number): Promise<DependencyScan[]>;
  newDependencyVulnerabilityKeys(
    ownerId: string,
    scanId: string,
    current: DependencyVulnerability[],
  ): Promise<string[]>;

  settings(ownerId: string): Promise<VigilSettings>;
  updateSettings(
    ownerId: string,
    update: VigilSettingsUpdate,
    updatedAt: string,
  ): Promise<VigilSettings>;

  latestPosture(ownerId: string): Promise<{
    overallStatus: string;
    fingerprint: string;
    controls: unknown[];
    generatedAt: string;
  } | null>;
  savePosture(input: {
    ownerId: string;
    overallStatus: string;
    fingerprint: string;
    controls: unknown[];
    generatedAt: string;
  }): Promise<void>;

  retentionPreview(
    ownerId: string,
    cutoffs: { event: string; anomaly: string; dependency: string },
  ): Promise<RetentionPreview>;
  pruneRetention(input: {
    ownerId: string;
    cutoff: string;
    anomalyCutoff: string;
    dependencyCutoff: string;
    protectedEventIds: string[];
  }): Promise<RetentionResult>;
  sourceCounts(ownerId: string, since: string): Promise<{ events: number; highSeverity: number }>;
  saveScanSummary(ownerId: string, result: ScanResult): Promise<void>;
}

export interface VigilRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

export function createVigilRepository(options: VigilRepositoryOptions = {}): VigilRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => randomUUID());

  function readIncident(ownerId: string, id: string): IncidentRow | null {
    return (
      (db
        .prepare('SELECT * FROM vigil_incidents WHERE owner_id = ? AND id = ?')
        .get(ownerId, id) as IncidentRow | undefined) ?? null
    );
  }

  function readAnomaly(ownerId: string, id: string): AnomalyRow | null {
    return (
      (db
        .prepare('SELECT * FROM vigil_anomalies WHERE owner_id = ? AND id = ?')
        .get(ownerId, id) as AnomalyRow | undefined) ?? null
    );
  }

  function readResponse(ownerId: string, id: string): ResponseRow | null {
    return (
      (db
        .prepare(
          `SELECT r.*, j.status AS job_status, j.approval_status AS approval_status,
                  j.approval_required AS approval_required, j.result_summary AS result_summary
           FROM vigil_responses r
           LEFT JOIN jobs j ON j.id = r.job_id AND j.owner_id = r.owner_id
           WHERE r.owner_id = ? AND r.id = ?`,
        )
        .get(ownerId, id) as ResponseRow | undefined) ?? null
    );
  }

  function readResponseByJob(ownerId: string, jobId: string): ResponseRow | null {
    return (
      (db
        .prepare(
          `SELECT r.*, j.status AS job_status, j.approval_status AS approval_status,
                  j.approval_required AS approval_required, j.result_summary AS result_summary
           FROM vigil_responses r
           LEFT JOIN jobs j ON j.id = r.job_id AND j.owner_id = r.owner_id
           WHERE r.owner_id = ? AND r.job_id = ?`,
        )
        .get(ownerId, jobId) as ResponseRow | undefined) ?? null
    );
  }

  return {
    async listAuditEvents(ownerId, listOptions = {}) {
      const limit = Math.min(2_000, Math.max(1, listOptions.limit ?? 500));
      const where = ['owner_id = ?'];
      const params: Array<string | number> = [ownerId];
      if (listOptions.from) {
        where.push('created_at >= ?');
        params.push(listOptions.from);
      }
      if (listOptions.to) {
        where.push('created_at <= ?');
        params.push(listOptions.to);
      }
      const rows = db
        .prepare(
          `SELECT id, event_type, outcome, request_id, metadata_json, created_at
           FROM account_events WHERE ${where.join(' AND ')}
           ORDER BY created_at DESC LIMIT ?`,
        )
        .all(...params, limit) as unknown as AuditRow[];
      return rows.map((row) => ({
        id: row.id,
        eventType: row.event_type,
        outcome: row.outcome,
        requestId: row.request_id,
        metadata: parseObject(row.metadata_json),
        createdAt: row.created_at,
      }));
    },

    async listOutboxEvents(ownerId, listOptions = {}) {
      const limit = Math.min(2_000, Math.max(1, listOptions.limit ?? 500));
      const where = ['owner_id = ?'];
      const params: Array<string | number> = [ownerId];
      if (listOptions.from) {
        where.push('occurred_at >= ?');
        params.push(listOptions.from);
      }
      if (listOptions.to) {
        where.push('occurred_at <= ?');
        params.push(listOptions.to);
      }
      const rows = db
        .prepare(
          `SELECT event_id, topic, source, occurred_at, payload_json
           FROM waterflow_outbox WHERE ${where.join(' AND ')}
           ORDER BY occurred_at DESC LIMIT ?`,
        )
        .all(...params, limit) as unknown as OutboxRow[];
      return rows.map((row) => ({
        eventId: row.event_id,
        topic: row.topic,
        source: row.source,
        occurredAt: row.occurred_at,
        payload: parseObject(row.payload_json),
      }));
    },

    async countFailedJobs(ownerId, since) {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS count FROM jobs
           WHERE owner_id = ? AND status IN ('failed', 'blocked')
             AND COALESCE(failed_at, completed_at, scheduled_for) >= ?`,
        )
        .get(ownerId, since) as { count: number };
      return Number(row.count);
    },

    async countActiveSessions(ownerId) {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS count FROM sessions
           WHERE subject = ? AND revoked_at IS NULL AND expires_at > ?`,
        )
        .get(ownerId, now()) as { count: number };
      return Number(row.count);
    },

    async listSkillPermissionHistory(ownerId) {
      const rows = db
        .prepare(
          `SELECT v.skill_id, s.name, v.version, v.permissions_json, v.status, v.created_at,
                  v.manifest_json
           FROM skillforge_skill_versions v
           JOIN skillforge_skills s ON s.id = v.skill_id
           WHERE v.owner_id = ? AND s.deleted_at IS NULL
           ORDER BY v.skill_id ASC, v.version ASC`,
        )
        .all(ownerId) as unknown as Array<{
        skill_id: string;
        name: string;
        version: number;
        permissions_json: string;
        status: string;
        created_at: string;
        manifest_json: string;
      }>;
      return rows.map((row) => ({
        skillId: row.skill_id,
        name: row.name,
        version: Number(row.version),
        permissions: stringArray(row.permissions_json),
        lifecycleStatus: row.status,
        createdAt: row.created_at,
        manifest: parseObject(row.manifest_json),
      }));
    },

    async findActiveIncident(ownerId, groupingKey) {
      const row = db
        .prepare(
          `SELECT * FROM vigil_incidents
           WHERE owner_id = ? AND grouping_key = ?
             AND status NOT IN ('closed', 'false_positive')
           LIMIT 1`,
        )
        .get(ownerId, groupingKey) as IncidentRow | undefined;
      return row ? toIncident(row) : null;
    },

    async createIncident(input) {
      db.prepare(
        `INSERT INTO vigil_incidents (
           id, owner_id, severity, status, title, description, detection_rule_id,
           grouping_key, affected_resources_json, source_event_ids_json, assigned_owner,
           recommended_containment_json, false_positive_reason, resolution_summary,
           created_at, updated_at, detected_at, closed_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, NULL)`,
      ).run(
        generateId(),
        input.ownerId,
        input.severity,
        input.status,
        input.title,
        input.description,
        input.detectionRuleId,
        input.groupingKey,
        JSON.stringify(input.affectedResources),
        JSON.stringify(input.sourceEventIds),
        input.assignedOwner,
        JSON.stringify(input.recommendedContainment),
        input.timestamp,
        input.timestamp,
        input.timestamp,
      );
      const row = db
        .prepare(
          `SELECT * FROM vigil_incidents WHERE owner_id = ? AND grouping_key = ?
           AND status NOT IN ('closed', 'false_positive') LIMIT 1`,
        )
        .get(input.ownerId, input.groupingKey) as IncidentRow | undefined;
      if (!row) throw new Error('The incident could not be read after creation.');
      return toIncident(row);
    },

    async getIncident(ownerId, id) {
      const row = readIncident(ownerId, id);
      return row ? toIncident(row) : null;
    },

    async listIncidents(ownerId, listOptions = {}) {
      const limit = Math.min(100, Math.max(1, listOptions.limit ?? 25));
      const offset = Math.max(0, listOptions.offset ?? 0);
      const where = ['owner_id = ?'];
      const params: Array<string | number> = [ownerId];
      if (listOptions.status) {
        where.push('status = ?');
        params.push(listOptions.status);
      }
      if (listOptions.severity) {
        where.push('severity = ?');
        params.push(listOptions.severity);
      }
      const totalRow = db
        .prepare(`SELECT COUNT(*) AS count FROM vigil_incidents WHERE ${where.join(' AND ')}`)
        .get(...params) as { count: number };
      const rows = db
        .prepare(
          `SELECT * FROM vigil_incidents WHERE ${where.join(' AND ')}
           ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
        )
        .all(...params, limit, offset) as unknown as IncidentRow[];
      return { items: rows.map(toIncident), total: Number(totalRow.count), offset, limit };
    },

    async updateIncident(ownerId, id, patch) {
      const current = readIncident(ownerId, id);
      if (!current) return null;
      const affected = new Set(stringArray(current.affected_resources_json));
      for (const resource of patch.appendAffectedResources ?? []) affected.add(resource);
      const sources = new Set(stringArray(current.source_event_ids_json));
      for (const eventId of patch.appendSourceEventIds ?? []) sources.add(eventId);
      const nextStatus = patch.status ?? current.status;
      const next = {
        severity: patch.severity ?? current.severity,
        status: nextStatus,
        assigned_owner:
          patch.assignedOwner === undefined ? current.assigned_owner : patch.assignedOwner,
        false_positive_reason:
          patch.falsePositiveReason === undefined
            ? current.false_positive_reason
            : patch.falsePositiveReason,
        resolution_summary:
          patch.resolutionSummary === undefined
            ? current.resolution_summary
            : patch.resolutionSummary,
        updated_at: patch.updatedAt ?? now(),
        closed_at:
          patch.closedAt === undefined
            ? nextStatus === 'closed'
              ? (current.closed_at ?? patch.updatedAt ?? now())
              : null
            : patch.closedAt,
        affected_resources_json: JSON.stringify([...affected].slice(0, 50)),
        source_event_ids_json: JSON.stringify([...sources].slice(0, 500)),
        detection_rule_id:
          patch.detectionRuleId === undefined ? current.detection_rule_id : patch.detectionRuleId,
      };
      db.prepare(
        `UPDATE vigil_incidents SET severity = ?, status = ?, assigned_owner = ?,
           false_positive_reason = ?, resolution_summary = ?, updated_at = ?, closed_at = ?,
           affected_resources_json = ?, source_event_ids_json = ?, detection_rule_id = ?
         WHERE owner_id = ? AND id = ?`,
      ).run(
        next.severity,
        next.status,
        next.assigned_owner,
        next.false_positive_reason,
        next.resolution_summary,
        next.updated_at,
        next.closed_at,
        next.affected_resources_json,
        next.source_event_ids_json,
        next.detection_rule_id,
        ownerId,
        id,
      );
      const row = readIncident(ownerId, id);
      return row ? toIncident(row) : null;
    },

    async listTimeline(ownerId, incidentId, limit = 200) {
      const rows = db
        .prepare(
          `SELECT * FROM vigil_incident_timeline
           WHERE owner_id = ? AND incident_id = ?
           ORDER BY created_at ASC LIMIT ?`,
        )
        .all(ownerId, incidentId, Math.min(500, Math.max(1, limit))) as unknown as TimelineRow[];
      return rows.map(toTimeline);
    },

    async appendTimeline(input) {
      const id = generateId();
      db.prepare(
        `INSERT INTO vigil_incident_timeline
           (id, owner_id, incident_id, kind, actor, message, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.ownerId,
        input.incidentId,
        input.kind,
        input.actor,
        input.message.slice(0, 2_000),
        JSON.stringify(input.metadata ?? {}),
        input.createdAt,
      );
      return {
        id,
        incidentId: input.incidentId,
        kind: input.kind,
        actor: input.actor,
        message: input.message.slice(0, 2_000),
        metadata: input.metadata ?? {},
        createdAt: input.createdAt,
      };
    },

    async getIncidentDetail(ownerId, id, includeResponses) {
      const row = readIncident(ownerId, id);
      if (!row) return null;
      const incident = toIncident(row);
      const [timeline, anomalies, responses] = await Promise.all([
        this.listTimeline(ownerId, id),
        this.listAnomaliesForIncident(ownerId, id),
        includeResponses(),
      ]);
      return { ...incident, timeline, anomalies, responses };
    },

    async protectedIncidentEventIds(ownerId) {
      const rows = db
        .prepare('SELECT source_event_ids_json FROM vigil_incidents WHERE owner_id = ?')
        .all(ownerId) as unknown as Array<{ source_event_ids_json: string }>;
      const ids = new Set<string>();
      for (const row of rows) {
        for (const id of stringArray(row.source_event_ids_json)) {
          ids.add(id.replace(/^audit:/, '').replace(/^waterflow:/, ''));
        }
      }
      return [...ids];
    },

    async findAnomaly(ownerId, fingerprint) {
      const row = db
        .prepare('SELECT * FROM vigil_anomalies WHERE owner_id = ? AND fingerprint = ?')
        .get(ownerId, fingerprint) as AnomalyRow | undefined;
      return row ? toAnomaly(row) : null;
    },

    async createAnomaly(input) {
      const id = generateId();
      db.prepare(
        `INSERT INTO vigil_anomalies (
           id, owner_id, rule_id, fingerprint, severity, confidence, window_start, window_end,
           threshold, observed_count, grouping_key, affected_resource, evidence_json,
           recommended_response, false_positive_considerations, status, incident_id,
           detected_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', NULL, ?, ?)`,
      ).run(
        id,
        input.ownerId,
        input.ruleId,
        input.fingerprint,
        input.severity,
        input.confidence,
        input.windowStart,
        input.windowEnd,
        input.threshold,
        input.observedCount,
        input.groupingKey,
        input.affectedResource,
        JSON.stringify(input.evidence.slice(0, 20)),
        input.recommendedResponse,
        input.falsePositiveConsiderations,
        input.detectedAt,
        input.detectedAt,
      );
      const row = readAnomaly(input.ownerId, id);
      if (!row) throw new Error('The anomaly could not be read after creation.');
      return toAnomaly(row);
    },

    async getAnomaly(ownerId, id) {
      const row = readAnomaly(ownerId, id);
      return row ? toAnomaly(row) : null;
    },

    async listAnomalies(ownerId, listOptions = {}) {
      const where = ['owner_id = ?'];
      const params: Array<string | number> = [ownerId];
      if (listOptions.status) {
        where.push('status = ?');
        params.push(listOptions.status);
      }
      const rows = db
        .prepare(
          `SELECT * FROM vigil_anomalies WHERE ${where.join(' AND ')}
           ORDER BY detected_at DESC LIMIT ?`,
        )
        .all(
          ...params,
          Math.min(100, Math.max(1, listOptions.limit ?? 25)),
        ) as unknown as AnomalyRow[];
      return rows.map(toAnomaly);
    },

    async countOpenAnomalies(ownerId) {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS count FROM vigil_anomalies
           WHERE owner_id = ? AND status = 'open'`,
        )
        .get(ownerId) as { count: number };
      return Number(row.count);
    },

    async countOpenIncidents(ownerId) {
      const row = db
        .prepare(
          `SELECT
             COUNT(*) AS total,
             SUM(CASE WHEN severity = 'critical' THEN 1 ELSE 0 END) AS critical,
             SUM(CASE WHEN severity = 'high' THEN 1 ELSE 0 END) AS high
           FROM vigil_incidents
           WHERE owner_id = ? AND status NOT IN ('closed', 'false_positive', 'resolved')`,
        )
        .get(ownerId) as { total: number; critical: number | null; high: number | null };
      return {
        total: Number(row.total),
        critical: Number(row.critical ?? 0),
        high: Number(row.high ?? 0),
      };
    },

    async listAnomaliesForIncident(ownerId, incidentId) {
      const rows = db
        .prepare(
          `SELECT * FROM vigil_anomalies WHERE owner_id = ? AND incident_id = ?
           ORDER BY detected_at DESC`,
        )
        .all(ownerId, incidentId) as unknown as AnomalyRow[];
      return rows.map(toAnomaly);
    },

    async attachAnomaly(ownerId, id, incidentId, updatedAt) {
      db.prepare(
        `UPDATE vigil_anomalies SET incident_id = ?, status = 'grouped', updated_at = ?
         WHERE owner_id = ? AND id = ?`,
      ).run(incidentId, updatedAt, ownerId, id);
    },

    async createResponse(input) {
      const id = generateId();
      db.prepare(
        `INSERT INTO vigil_responses
           (id, owner_id, incident_id, action, target_type, target_id, job_id, status,
            detail, error_code, error_detail, requested_at, completed_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'requested', ?, NULL, NULL, ?, NULL, ?)`,
      ).run(
        id,
        input.ownerId,
        input.incidentId,
        input.action,
        input.targetType,
        input.targetId,
        input.jobId,
        input.detail,
        input.requestedAt,
        input.requestedAt,
      );
      const row = readResponse(input.ownerId, id);
      if (!row) throw new Error('The response request could not be read after creation.');
      return toResponse(row);
    },

    async getResponse(ownerId, id) {
      const row = readResponse(ownerId, id);
      return row ? toResponse(row) : null;
    },

    async getResponseForJob(ownerId, jobId) {
      const row = readResponseByJob(ownerId, jobId);
      return row ? toResponse(row) : null;
    },

    async listResponses(ownerId, incidentId = null, limit = 50) {
      const where = incidentId ? 'r.owner_id = ? AND r.incident_id = ?' : 'r.owner_id = ?';
      const params = incidentId ? [ownerId, incidentId] : [ownerId];
      const rows = db
        .prepare(
          `SELECT r.*, j.status AS job_status, j.approval_status AS approval_status,
                  j.approval_required AS approval_required, j.result_summary AS result_summary
           FROM vigil_responses r
           LEFT JOIN jobs j ON j.id = r.job_id AND j.owner_id = r.owner_id
           WHERE ${where}
           ORDER BY r.requested_at DESC LIMIT ?`,
        )
        .all(...params, Math.min(100, Math.max(1, limit))) as unknown as ResponseRow[];
      return rows.map(toResponse);
    },

    async updateResponse(ownerId, id, patch) {
      const current = readResponse(ownerId, id);
      if (!current) return null;
      db.prepare(
        `UPDATE vigil_responses SET status = ?, error_code = ?, error_detail = ?,
           completed_at = ?, updated_at = ? WHERE owner_id = ? AND id = ?`,
      ).run(
        patch.status,
        patch.errorCode === undefined ? current.error_code : patch.errorCode,
        patch.errorDetail === undefined ? current.error_detail : patch.errorDetail,
        patch.completedAt === undefined ? current.completed_at : patch.completedAt,
        patch.updatedAt,
        ownerId,
        id,
      );
      const row = readResponse(ownerId, id);
      return row ? toResponse(row) : null;
    },

    async createDependencyScan(input) {
      const id = generateId();
      db.prepare(
        `INSERT INTO vigil_dependency_scans (
           id, owner_id, status, source, lockfile_hash, package_count, critical, high,
           moderate, low, info, total, vulnerabilities_json, advisory_source,
           scanned_at, duration_ms, error_code, error_detail, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.ownerId,
        input.status,
        input.source,
        input.lockfileHash,
        input.packageCount,
        input.counts.critical,
        input.counts.high,
        input.counts.moderate,
        input.counts.low,
        input.counts.info,
        input.counts.total,
        JSON.stringify(input.vulnerabilities.slice(0, 200)),
        input.advisorySource,
        input.scannedAt,
        input.durationMs,
        input.errorCode,
        input.errorDetail,
        input.scannedAt,
      );
      const row = db
        .prepare('SELECT * FROM vigil_dependency_scans WHERE owner_id = ? AND id = ?')
        .get(input.ownerId, id) as DependencyScanRow | undefined;
      if (!row) throw new Error('The dependency scan could not be read after creation.');
      return toDependencyScan(row);
    },

    async latestDependencyScan(ownerId) {
      const row = db
        .prepare(
          `SELECT * FROM vigil_dependency_scans WHERE owner_id = ?
           ORDER BY scanned_at DESC LIMIT 1`,
        )
        .get(ownerId) as DependencyScanRow | undefined;
      return row ? toDependencyScan(row) : null;
    },

    async previousDependencyScan(ownerId, id) {
      const current = db
        .prepare('SELECT scanned_at FROM vigil_dependency_scans WHERE owner_id = ? AND id = ?')
        .get(ownerId, id) as { scanned_at: string } | undefined;
      if (!current) return null;
      const row = db
        .prepare(
          `SELECT * FROM vigil_dependency_scans WHERE owner_id = ? AND id <> ?
             AND status = 'completed' AND scanned_at <= ?
           ORDER BY scanned_at DESC LIMIT 1`,
        )
        .get(ownerId, id, current.scanned_at) as DependencyScanRow | undefined;
      return row ? toDependencyScan(row) : null;
    },

    async listDependencyScans(ownerId, limit = 10) {
      const rows = db
        .prepare(
          `SELECT * FROM vigil_dependency_scans WHERE owner_id = ?
           ORDER BY scanned_at DESC LIMIT ?`,
        )
        .all(ownerId, Math.min(50, Math.max(1, limit))) as unknown as DependencyScanRow[];
      return rows.map((row) => toDependencyScan(row));
    },

    async newDependencyVulnerabilityKeys(ownerId, scanId, current) {
      const previous = await this.previousDependencyScan(ownerId, scanId);
      const previousKeys = new Set(
        (previous?.vulnerabilities ?? []).map(
          (vulnerability) =>
            `${vulnerability.packageName}|${vulnerability.range}|${vulnerability.advisory ?? ''}`,
        ),
      );
      return current
        .filter(
          (vulnerability) =>
            !previousKeys.has(
              `${vulnerability.packageName}|${vulnerability.range}|${vulnerability.advisory ?? ''}`,
            ),
        )
        .filter((vulnerability) =>
          ['moderate', 'high', 'critical'].includes(vulnerability.severity),
        )
        .map(
          (vulnerability) =>
            `${vulnerability.packageName}|${vulnerability.range}|${vulnerability.advisory ?? ''}`,
        );
    },

    async settings(ownerId) {
      const row = db.prepare('SELECT * FROM vigil_settings WHERE owner_id = ?').get(ownerId) as
        SettingsRow | undefined;
      return toSettings(row);
    },

    async updateSettings(ownerId, update, updatedAt) {
      const current = await this.settings(ownerId);
      const next = { ...current, ...update, updatedAt };
      db.prepare(
        `INSERT INTO vigil_settings (
           owner_id, event_retention_days, anomaly_retention_days, dependency_retention_days,
           monitoring_enabled, notification_dedupe_minutes, thresholds_json, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, '{}', ?)
         ON CONFLICT(owner_id) DO UPDATE SET
           event_retention_days = excluded.event_retention_days,
           anomaly_retention_days = excluded.anomaly_retention_days,
           dependency_retention_days = excluded.dependency_retention_days,
           monitoring_enabled = excluded.monitoring_enabled,
           notification_dedupe_minutes = excluded.notification_dedupe_minutes,
           updated_at = excluded.updated_at`,
      ).run(
        ownerId,
        next.eventRetentionDays,
        next.anomalyRetentionDays,
        next.dependencyRetentionDays,
        next.monitoringEnabled ? 1 : 0,
        next.notificationDedupeMinutes,
        updatedAt,
      );
      return this.settings(ownerId);
    },

    async latestPosture(ownerId) {
      const row = db
        .prepare(
          `SELECT * FROM vigil_posture_snapshots WHERE owner_id = ?
           ORDER BY generated_at DESC LIMIT 1`,
        )
        .get(ownerId) as PostureRow | undefined;
      return row
        ? {
            overallStatus: row.overall_status,
            fingerprint: row.fingerprint,
            controls: parseArray<unknown>(row.controls_json),
            generatedAt: row.generated_at,
          }
        : null;
    },

    async savePosture(input) {
      db.prepare(
        `INSERT INTO vigil_posture_snapshots
           (id, owner_id, overall_status, fingerprint, controls_json, generated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(
        generateId(),
        input.ownerId,
        input.overallStatus,
        input.fingerprint,
        JSON.stringify(input.controls),
        input.generatedAt,
      );
    },

    async retentionPreview(ownerId, cutoffs) {
      const protectedIds = await this.protectedIncidentEventIds(ownerId);
      const audit = db
        .prepare(
          `SELECT COUNT(*) AS count FROM account_events
           WHERE owner_id = ? AND event_type = 'vigil.security.event' AND created_at < ?
             AND id NOT IN (SELECT value FROM json_each(?))`,
        )
        .get(ownerId, cutoffs.event, JSON.stringify(protectedIds)) as { count: number };
      const anomalies = db
        .prepare(
          `SELECT COUNT(*) AS count FROM vigil_anomalies
           WHERE owner_id = ? AND incident_id IS NULL AND status <> 'open' AND detected_at < ?`,
        )
        .get(ownerId, cutoffs.anomaly) as { count: number };
      const dependencyScans = db
        .prepare(
          `SELECT COUNT(*) AS count FROM vigil_dependency_scans
           WHERE owner_id = ? AND scanned_at < ?
             AND id NOT IN (SELECT id FROM vigil_dependency_scans WHERE owner_id = ?
                            ORDER BY scanned_at DESC LIMIT 1)`,
        )
        .get(ownerId, cutoffs.dependency, ownerId) as { count: number };
      return {
        cutoff: cutoffs.event,
        auditEventsOwnedByVigil: Number(audit.count),
        protectedIncidentEventIds: protectedIds.length,
        anomaliesEligible: Number(anomalies.count),
        dependencyScansEligible: Number(dependencyScans.count),
      };
    },

    async pruneRetention(input) {
      const preview = await this.retentionPreview(input.ownerId, {
        event: input.cutoff,
        anomaly: input.anomalyCutoff,
        dependency: input.dependencyCutoff,
      });
      const protectedSet = new Set(input.protectedEventIds);
      const rows = db
        .prepare(
          `SELECT id FROM account_events
           WHERE owner_id = ? AND event_type = 'vigil.security.event' AND created_at < ?`,
        )
        .all(input.ownerId, input.cutoff) as unknown as Array<{ id: string }>;
      const deletable = rows.map((row) => row.id).filter((id) => !protectedSet.has(id));
      let deletedAuditEvents = 0;
      if (deletable.length > 0) {
        const placeholders = deletable.map(() => '?').join(', ');
        const result = db
          .prepare(`DELETE FROM account_events WHERE owner_id = ? AND id IN (${placeholders})`)
          .run(input.ownerId, ...deletable);
        deletedAuditEvents = Number(result.changes);
      }
      const anomalyResult = db
        .prepare(
          `DELETE FROM vigil_anomalies
           WHERE owner_id = ? AND incident_id IS NULL AND status <> 'open' AND detected_at < ?`,
        )
        .run(input.ownerId, input.anomalyCutoff);
      const dependencyResult = db
        .prepare(
          `DELETE FROM vigil_dependency_scans
           WHERE owner_id = ? AND scanned_at < ?
             AND id NOT IN (SELECT id FROM vigil_dependency_scans WHERE owner_id = ?
                            ORDER BY scanned_at DESC LIMIT 1)`,
        )
        .run(input.ownerId, input.dependencyCutoff, input.ownerId);
      return {
        ...preview,
        deletedAuditEvents,
        deletedAnomalies: Number(anomalyResult.changes),
        deletedDependencyScans: Number(dependencyResult.changes),
      };
    },

    async sourceCounts(ownerId, since) {
      const events = db
        .prepare(
          `SELECT COUNT(*) AS count, SUM(CASE WHEN metadata_json LIKE '%"severity":"high"%'
             OR metadata_json LIKE '%"severity":"critical"%' THEN 1 ELSE 0 END) AS high
           FROM account_events WHERE owner_id = ? AND created_at >= ?`,
        )
        .get(ownerId, since) as { count: number; high: number | null };
      return { events: Number(events.count), highSeverity: Number(events.high ?? 0) };
    },

    async saveScanSummary(_ownerId, _result) {
      // Scan summaries are derived from incidents and anomalies; no duplicate audit row is written.
    },
  };
}
