import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';

import type { SkillCategory, SkillLifecycleStatus, SkillPermission } from './catalog';
import type {
  SkillEvent,
  SkillGapReport,
  SkillListFilters,
  SkillManifest,
  SkillRecord,
  SkillResearchRecord,
  SkillResearchSource,
  SkillRunRecord,
  SkillSource,
  SkillTestResult,
  SkillValidationResult,
  SkillVersionRecord,
} from './types';

interface SkillRow {
  id: string;
  owner_id: string;
  name: string;
  description: string;
  category: string;
  lifecycle_status: string;
  active_version_id: string | null;
  latest_version: number;
  created_at: string;
  updated_at: string;
}

interface VersionRow {
  id: string;
  skill_id: string;
  owner_id: string;
  version: number;
  status: string;
  manifest_json: string;
  content_hash: string;
  source_json: string;
  provenance_json: string;
  permissions_json: string;
  validation_json: string;
  test_results_json: string;
  validation_expires_at: string | null;
  approval_reference: string | null;
  created_at: string;
  updated_at: string;
  activated_at: string | null;
  suspended_at: string | null;
  deprecated_at: string | null;
}

interface RunRow {
  id: string;
  owner_id: string;
  skill_id: string;
  version_id: string;
  skill_version: number;
  job_id: string | null;
  plan_id: string | null;
  task_id: string | null;
  status: string;
  input_json: string;
  output_json: string | null;
  error_code: string | null;
  error_detail: string | null;
  evidence_json: string;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ResearchRow {
  id: string;
  owner_id: string;
  skill_id: string;
  version_id: string;
  research_id: string;
  objective: string;
  status: string;
  sources_json: string;
  specification_json: string;
  assumptions_json: string;
  created_at: string;
  updated_at: string;
}

interface EventRow {
  id: string;
  owner_id: string;
  skill_id: string;
  version: number | null;
  event_type: string;
  actor: string;
  detail_json: string;
  created_at: string;
}

interface GapRow {
  id: string;
  owner_id: string;
  request_text: string;
  result_json: string;
  created_at: string;
}

function parse<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function skillRecord(row: SkillRow): SkillRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    description: row.description,
    category: row.category as SkillCategory,
    lifecycleStatus: row.lifecycle_status as SkillLifecycleStatus,
    activeVersionId: row.active_version_id,
    latestVersion: row.latest_version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function versionRecord(row: VersionRow): SkillVersionRecord {
  const manifest = parse<SkillManifest | null>(row.manifest_json, null);
  if (!manifest) throw new Error(`Stored skill manifest ${row.id} is unreadable.`);
  return {
    id: row.id,
    skillId: row.skill_id,
    ownerId: row.owner_id,
    version: row.version,
    status: row.status as SkillLifecycleStatus,
    manifest,
    contentHash: row.content_hash,
    source: parse<SkillSource>(row.source_json, { kind: 'none', content: '' }),
    provenance: parse(row.provenance_json, manifest.provenance),
    permissions: parse<SkillPermission[]>(row.permissions_json, []),
    validation: parse<SkillValidationResult | null>(row.validation_json, null),
    testResults: parse<SkillTestResult[]>(row.test_results_json, []),
    validationExpiresAt: row.validation_expires_at,
    approvalReference: row.approval_reference,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    activatedAt: row.activated_at,
    suspendedAt: row.suspended_at,
    deprecatedAt: row.deprecated_at,
  };
}

function runRecord(row: RunRow): SkillRunRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    skillId: row.skill_id,
    versionId: row.version_id,
    skillVersion: row.skill_version,
    jobId: row.job_id,
    planId: row.plan_id,
    taskId: row.task_id,
    status: row.status as SkillRunRecord['status'],
    input: parse(row.input_json, {}),
    output: row.output_json ? parse(row.output_json, null) : null,
    errorCode: row.error_code,
    errorDetail: row.error_detail,
    evidence: parse(row.evidence_json, {}),
    startedAt: row.started_at,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function researchRecord(row: ResearchRow): SkillResearchRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    skillId: row.skill_id,
    versionId: row.version_id,
    researchId: row.research_id,
    objective: row.objective,
    status: row.status as SkillResearchRecord['status'],
    sources: parse<SkillResearchSource[]>(row.sources_json, []),
    specification: parse(row.specification_json, { markdown: '', limitations: [] }),
    assumptions: parse<string[]>(row.assumptions_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function eventRecord(row: EventRow): SkillEvent {
  return {
    id: row.id,
    ownerId: row.owner_id,
    skillId: row.skill_id,
    version: row.version,
    eventType: row.event_type,
    actor: row.actor,
    detail: parse(row.detail_json, {}),
    createdAt: row.created_at,
  };
}

function gapRecord(row: GapRow): SkillGapReport {
  return parse<SkillGapReport>(row.result_json, {
    id: row.id,
    ownerId: row.owner_id,
    request: row.request_text,
    requirements: [],
    canBridgeWithSkill: false,
    recommendedSkillTypes: [],
    blockingFactors: [],
    recommendations: [],
    developmentPlan: [],
    limitations: [],
    createdAt: row.created_at,
  });
}

export interface SkillforgeRepository {
  describe(ownerId: string): Promise<{
    state: 'ready' | 'error';
    detail: string;
    skills: number;
    versions: number;
    runs: number;
  }>;
  createSkill(record: SkillRecord): Promise<void>;
  updateSkill(record: SkillRecord): Promise<void>;
  getSkill(ownerId: string, skillId: string): Promise<SkillRecord | null>;
  findSkillByName(ownerId: string, name: string): Promise<SkillRecord | null>;
  listSkills(ownerId: string, filters?: SkillListFilters): Promise<SkillRecord[]>;
  listActiveSkillRecords(
    ownerId: string,
  ): Promise<Array<{ skill: SkillRecord; version: SkillVersionRecord }>>;
  createVersion(record: SkillVersionRecord): Promise<void>;
  updateVersion(record: SkillVersionRecord): Promise<void>;
  getVersion(ownerId: string, skillId: string, version: number): Promise<SkillVersionRecord | null>;
  getVersionById(ownerId: string, versionId: string): Promise<SkillVersionRecord | null>;
  listVersions(ownerId: string, skillId: string): Promise<SkillVersionRecord[]>;
  createRun(record: SkillRunRecord): Promise<void>;
  updateRun(record: SkillRunRecord): Promise<void>;
  getRun(ownerId: string, runId: string): Promise<SkillRunRecord | null>;
  listRuns(ownerId: string, skillId?: string | null, limit?: number): Promise<SkillRunRecord[]>;
  countRunsSince(ownerId: string, skillId: string, since: string): Promise<number>;
  createResearch(record: SkillResearchRecord): Promise<void>;
  updateResearch(record: SkillResearchRecord): Promise<void>;
  listResearch(ownerId: string, skillId: string): Promise<SkillResearchRecord[]>;
  recordEvent(event: SkillEvent): Promise<void>;
  listEvents(ownerId: string, skillId?: string | null, limit?: number): Promise<SkillEvent[]>;
  saveGap(report: SkillGapReport): Promise<void>;
  listGaps(ownerId: string, limit?: number): Promise<SkillGapReport[]>;
}

export function createSqliteSkillforgeRepository(
  options: { db?: DatabaseSync } = {},
): SkillforgeRepository {
  const db = options.db ?? getDatabase();

  return {
    describe(ownerId) {
      try {
        const skills = db
          .prepare(
            'SELECT COUNT(*) AS count FROM skillforge_skills WHERE owner_id = ? AND deleted_at IS NULL',
          )
          .get(ownerId) as { count: number };
        const versions = db
          .prepare('SELECT COUNT(*) AS count FROM skillforge_skill_versions WHERE owner_id = ?')
          .get(ownerId) as { count: number };
        const runs = db
          .prepare('SELECT COUNT(*) AS count FROM skillforge_skill_runs WHERE owner_id = ?')
          .get(ownerId) as { count: number };
        return Promise.resolve({
          state: 'ready' as const,
          detail: 'Skillforge storage is ready.',
          skills: skills.count,
          versions: versions.count,
          runs: runs.count,
        });
      } catch (error) {
        return Promise.resolve({
          state: 'error' as const,
          detail: error instanceof Error ? error.message : 'Skillforge storage is unavailable.',
          skills: 0,
          versions: 0,
          runs: 0,
        });
      }
    },

    createSkill(record) {
      db.prepare(
        `INSERT INTO skillforge_skills
           (id, owner_id, name, description, category, lifecycle_status, active_version_id, latest_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        record.ownerId,
        record.name,
        record.description,
        record.category,
        record.lifecycleStatus,
        record.activeVersionId,
        record.latestVersion,
        record.createdAt,
        record.updatedAt,
      );
      return Promise.resolve();
    },

    updateSkill(record) {
      db.prepare(
        `UPDATE skillforge_skills SET
           name = ?, description = ?, category = ?, lifecycle_status = ?, active_version_id = ?,
           latest_version = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`,
      ).run(
        record.name,
        record.description,
        record.category,
        record.lifecycleStatus,
        record.activeVersionId,
        record.latestVersion,
        record.updatedAt,
        record.id,
        record.ownerId,
      );
      return Promise.resolve();
    },

    getSkill(ownerId, skillId) {
      const row = db
        .prepare(
          'SELECT * FROM skillforge_skills WHERE owner_id = ? AND id = ? AND deleted_at IS NULL',
        )
        .get(ownerId, skillId) as SkillRow | undefined;
      return Promise.resolve(row ? skillRecord(row) : null);
    },

    findSkillByName(ownerId, name) {
      const row = db
        .prepare(
          'SELECT * FROM skillforge_skills WHERE owner_id = ? AND lower(name) = lower(?) AND deleted_at IS NULL',
        )
        .get(ownerId, name) as SkillRow | undefined;
      return Promise.resolve(row ? skillRecord(row) : null);
    },

    listSkills(ownerId, filters = {}) {
      const clauses = ['owner_id = ?', 'deleted_at IS NULL'];
      const values: Array<string | number | null> = [ownerId];
      if (filters.query?.trim()) {
        clauses.push('(lower(name) LIKE ? OR lower(description) LIKE ?)');
        const query = `%${filters.query.trim().toLowerCase()}%`;
        values.push(query, query);
      }
      if (filters.category) {
        clauses.push('category = ?');
        values.push(filters.category);
      }
      if (filters.status) {
        clauses.push('lifecycle_status = ?');
        values.push(filters.status);
      }
      values.push(Math.min(200, Math.max(1, filters.limit ?? 100)));
      const rows = db
        .prepare(
          `SELECT * FROM skillforge_skills WHERE ${clauses.join(' AND ')} ORDER BY updated_at DESC LIMIT ?`,
        )
        .all(...values) as unknown as SkillRow[];
      return Promise.resolve(rows.map(skillRecord));
    },

    listActiveSkillRecords(ownerId) {
      const rows = db
        .prepare(
          `SELECT s.* FROM skillforge_skills s
           WHERE s.owner_id = ? AND s.deleted_at IS NULL AND s.active_version_id IS NOT NULL
           ORDER BY s.updated_at DESC`,
        )
        .all(ownerId) as unknown as SkillRow[];
      const result: Array<{ skill: SkillRecord; version: SkillVersionRecord }> = [];
      for (const row of rows) {
        const version = db
          .prepare('SELECT * FROM skillforge_skill_versions WHERE id = ? AND owner_id = ?')
          .get(row.active_version_id, ownerId) as VersionRow | undefined;
        if (version) result.push({ skill: skillRecord(row), version: versionRecord(version) });
      }
      return Promise.resolve(result);
    },

    createVersion(record) {
      db.prepare(
        `INSERT INTO skillforge_skill_versions
           (id, skill_id, owner_id, version, status, manifest_json, content_hash, source_json,
            provenance_json, permissions_json, validation_json, test_results_json,
            validation_expires_at, approval_reference, created_at, updated_at, activated_at,
            suspended_at, deprecated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        record.skillId,
        record.ownerId,
        record.version,
        record.status,
        JSON.stringify(record.manifest),
        record.contentHash,
        JSON.stringify(record.source),
        JSON.stringify(record.provenance),
        JSON.stringify(record.permissions),
        JSON.stringify(record.validation),
        JSON.stringify(record.testResults),
        record.validationExpiresAt,
        record.approvalReference,
        record.createdAt,
        record.updatedAt,
        record.activatedAt,
        record.suspendedAt,
        record.deprecatedAt,
      );
      return Promise.resolve();
    },

    updateVersion(record) {
      db.prepare(
        `UPDATE skillforge_skill_versions SET
           status = ?, manifest_json = ?, content_hash = ?, source_json = ?, provenance_json = ?,
           permissions_json = ?, validation_json = ?, test_results_json = ?, validation_expires_at = ?,
           approval_reference = ?, updated_at = ?, activated_at = ?, suspended_at = ?, deprecated_at = ?
         WHERE id = ? AND owner_id = ?`,
      ).run(
        record.status,
        JSON.stringify(record.manifest),
        record.contentHash,
        JSON.stringify(record.source),
        JSON.stringify(record.provenance),
        JSON.stringify(record.permissions),
        JSON.stringify(record.validation),
        JSON.stringify(record.testResults),
        record.validationExpiresAt,
        record.approvalReference,
        record.updatedAt,
        record.activatedAt,
        record.suspendedAt,
        record.deprecatedAt,
        record.id,
        record.ownerId,
      );
      return Promise.resolve();
    },

    getVersion(ownerId, skillId, version) {
      const row = db
        .prepare(
          'SELECT * FROM skillforge_skill_versions WHERE owner_id = ? AND skill_id = ? AND version = ?',
        )
        .get(ownerId, skillId, version) as VersionRow | undefined;
      return Promise.resolve(row ? versionRecord(row) : null);
    },

    getVersionById(ownerId, versionId) {
      const row = db
        .prepare('SELECT * FROM skillforge_skill_versions WHERE owner_id = ? AND id = ?')
        .get(ownerId, versionId) as VersionRow | undefined;
      return Promise.resolve(row ? versionRecord(row) : null);
    },

    listVersions(ownerId, skillId) {
      const rows = db
        .prepare(
          'SELECT * FROM skillforge_skill_versions WHERE owner_id = ? AND skill_id = ? ORDER BY version DESC',
        )
        .all(ownerId, skillId) as unknown as VersionRow[];
      return Promise.resolve(rows.map(versionRecord));
    },

    createRun(record) {
      db.prepare(
        `INSERT INTO skillforge_skill_runs
           (id, owner_id, skill_id, version_id, skill_version, job_id, plan_id, task_id, status,
            input_json, output_json, error_code, error_detail, evidence_json, started_at,
            completed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        record.ownerId,
        record.skillId,
        record.versionId,
        record.skillVersion,
        record.jobId,
        record.planId,
        record.taskId,
        record.status,
        JSON.stringify(record.input),
        record.output === null || record.output === undefined
          ? null
          : JSON.stringify(record.output),
        record.errorCode,
        record.errorDetail,
        JSON.stringify(record.evidence),
        record.startedAt,
        record.completedAt,
        record.createdAt,
        record.updatedAt,
      );
      return Promise.resolve();
    },

    updateRun(record) {
      db.prepare(
        `UPDATE skillforge_skill_runs SET
           status = ?, output_json = ?, error_code = ?, error_detail = ?, evidence_json = ?,
           started_at = ?, completed_at = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`,
      ).run(
        record.status,
        record.output === null || record.output === undefined
          ? null
          : JSON.stringify(record.output),
        record.errorCode,
        record.errorDetail,
        JSON.stringify(record.evidence),
        record.startedAt,
        record.completedAt,
        record.updatedAt,
        record.id,
        record.ownerId,
      );
      return Promise.resolve();
    },

    getRun(ownerId, runId) {
      const row = db
        .prepare('SELECT * FROM skillforge_skill_runs WHERE owner_id = ? AND id = ?')
        .get(ownerId, runId) as RunRow | undefined;
      return Promise.resolve(row ? runRecord(row) : null);
    },

    listRuns(ownerId, skillId = null, limit = 50) {
      const rows = skillId
        ? (db
            .prepare(
              'SELECT * FROM skillforge_skill_runs WHERE owner_id = ? AND skill_id = ? ORDER BY created_at DESC LIMIT ?',
            )
            .all(ownerId, skillId, Math.min(200, Math.max(1, limit))) as unknown as RunRow[])
        : (db
            .prepare(
              'SELECT * FROM skillforge_skill_runs WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?',
            )
            .all(ownerId, Math.min(200, Math.max(1, limit))) as unknown as RunRow[]);
      return Promise.resolve(rows.map(runRecord));
    },

    countRunsSince(ownerId, skillId, since) {
      const row = db
        .prepare(
          'SELECT COUNT(*) AS count FROM skillforge_skill_runs WHERE owner_id = ? AND skill_id = ? AND created_at >= ?',
        )
        .get(ownerId, skillId, since) as { count: number };
      return Promise.resolve(row.count);
    },

    createResearch(record) {
      db.prepare(
        `INSERT INTO skillforge_research
           (id, owner_id, skill_id, version_id, research_id, objective, status, sources_json,
            specification_json, assumptions_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        record.ownerId,
        record.skillId,
        record.versionId,
        record.researchId,
        record.objective,
        record.status,
        JSON.stringify(record.sources),
        JSON.stringify(record.specification),
        JSON.stringify(record.assumptions),
        record.createdAt,
        record.updatedAt,
      );
      return Promise.resolve();
    },

    updateResearch(record) {
      db.prepare(
        `UPDATE skillforge_research SET status = ?, sources_json = ?, specification_json = ?,
           assumptions_json = ?, updated_at = ? WHERE id = ? AND owner_id = ?`,
      ).run(
        record.status,
        JSON.stringify(record.sources),
        JSON.stringify(record.specification),
        JSON.stringify(record.assumptions),
        record.updatedAt,
        record.id,
        record.ownerId,
      );
      return Promise.resolve();
    },

    listResearch(ownerId, skillId) {
      const rows = db
        .prepare(
          'SELECT * FROM skillforge_research WHERE owner_id = ? AND skill_id = ? ORDER BY created_at DESC',
        )
        .all(ownerId, skillId) as unknown as ResearchRow[];
      return Promise.resolve(rows.map(researchRecord));
    },

    recordEvent(event) {
      db.prepare(
        `INSERT INTO skillforge_events
           (id, owner_id, skill_id, version, event_type, actor, detail_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        event.id,
        event.ownerId,
        event.skillId,
        event.version,
        event.eventType,
        event.actor,
        JSON.stringify(event.detail),
        event.createdAt,
      );
      return Promise.resolve();
    },

    listEvents(ownerId, skillId = null, limit = 100) {
      const rows = skillId
        ? (db
            .prepare(
              'SELECT * FROM skillforge_events WHERE owner_id = ? AND skill_id = ? ORDER BY created_at DESC LIMIT ?',
            )
            .all(ownerId, skillId, Math.min(300, Math.max(1, limit))) as unknown as EventRow[])
        : (db
            .prepare(
              'SELECT * FROM skillforge_events WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?',
            )
            .all(ownerId, Math.min(300, Math.max(1, limit))) as unknown as EventRow[]);
      return Promise.resolve(rows.map(eventRecord));
    },

    saveGap(report) {
      db.prepare(
        `INSERT INTO skillforge_gap_reports (id, owner_id, request_text, result_json, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(
        report.id ?? crypto.randomUUID(),
        report.ownerId,
        report.request,
        JSON.stringify(report),
        report.createdAt,
      );
      return Promise.resolve();
    },

    listGaps(ownerId, limit = 20) {
      const rows = db
        .prepare(
          'SELECT * FROM skillforge_gap_reports WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?',
        )
        .all(ownerId, Math.min(100, Math.max(1, limit))) as unknown as GapRow[];
      return Promise.resolve(rows.map(gapRecord));
    },
  };
}

let defaultRepository: SkillforgeRepository | null = null;

export function getSkillforgeRepository(): SkillforgeRepository {
  defaultRepository ??= createSqliteSkillforgeRepository();
  return defaultRepository;
}

export function resetSkillforgeRepositoryForTests(): void {
  defaultRepository = null;
}
