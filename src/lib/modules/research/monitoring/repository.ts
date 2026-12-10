/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the contract stays Promise-based. */
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';
import { NotFoundError } from '@/lib/platform/errors';

import type {
  ResearchDiscovery,
  ResearchDiscoveryChangeKind,
  ResearchMonitor,
  ResearchMonitorCadence,
  ResearchMonitorRun,
  ResearchMonitorRunStatus,
  ResearchMonitorStatus,
  ResearchScope,
} from '../types';

interface MonitorRow {
  id: string;
  owner_id: string;
  title: string;
  objective: string;
  research_type: ResearchMonitor['researchType'];
  discovery_kind: ResearchMonitor['discoveryKind'];
  mode: ResearchMonitor['mode'];
  scope_json: string;
  cadence: ResearchMonitorCadence;
  schedule_id: string | null;
  status: ResearchMonitorStatus;
  last_run_at: string | null;
  next_run_at: string | null;
  last_research_id: string | null;
  last_change_summary: string | null;
  consecutive_failures: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

interface RunRow {
  id: string;
  monitor_id: string;
  owner_id: string;
  research_id: string | null;
  status: ResearchMonitorRunStatus;
  trigger: ResearchMonitorRun['trigger'];
  job_id: string | null;
  known_source_count: number;
  new_source_count: number;
  updated_source_count: number;
  new_evidence_count: number;
  new_finding_count: number;
  change_summary: string;
  error_code: string | null;
  started_at: string;
  completed_at: string | null;
}

interface DiscoveryRow {
  id: string;
  monitor_id: string;
  owner_id: string;
  run_id: string;
  research_id: string;
  source_id: string | null;
  source_key: string;
  canonical_url: string | null;
  title: string;
  publisher: string | null;
  published_at: string | null;
  first_seen_at: string;
  content_hash: string | null;
  change_kind: ResearchDiscoveryChangeKind;
  is_new: number;
  summary: string;
  created_at: string;
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function toMonitor(row: MonitorRow): ResearchMonitor {
  return {
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    objective: row.objective,
    researchType: row.research_type,
    discoveryKind: row.discovery_kind,
    mode: row.mode,
    scope: parseJson<ResearchScope>(row.scope_json, {
      geographic: null,
      timeRange: null,
      freshness: 'unspecified',
      sourceCategories: [],
      notes: [],
    }),
    cadence: row.cadence,
    scheduleId: row.schedule_id,
    status: row.status,
    lastRunAt: row.last_run_at,
    nextRunAt: row.next_run_at,
    lastResearchId: row.last_research_id,
    lastChangeSummary: row.last_change_summary,
    consecutiveFailures: Number(row.consecutive_failures),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
  };
}

function toRun(row: RunRow): ResearchMonitorRun {
  return {
    id: row.id,
    monitorId: row.monitor_id,
    ownerId: row.owner_id,
    researchId: row.research_id,
    status: row.status,
    trigger: row.trigger,
    jobId: row.job_id,
    knownSourceCount: Number(row.known_source_count),
    newSourceCount: Number(row.new_source_count),
    updatedSourceCount: Number(row.updated_source_count),
    newEvidenceCount: Number(row.new_evidence_count),
    newFindingCount: Number(row.new_finding_count),
    changeSummary: row.change_summary,
    errorCode: row.error_code,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  };
}

function toDiscovery(row: DiscoveryRow): ResearchDiscovery {
  return {
    id: row.id,
    monitorId: row.monitor_id,
    ownerId: row.owner_id,
    runId: row.run_id,
    researchId: row.research_id,
    sourceId: row.source_id ?? '',
    sourceKey: row.source_key,
    canonicalUrl: row.canonical_url,
    title: row.title,
    publisher: row.publisher,
    publishedAt: row.published_at,
    firstSeenAt: row.first_seen_at,
    contentHash: row.content_hash,
    changeKind: row.change_kind,
    isNew: row.is_new === 1,
    summary: row.summary,
    createdAt: row.created_at,
  };
}

export interface CreateMonitorRecordInput {
  id: string;
  ownerId: string;
  title: string;
  objective: string;
  researchType: ResearchMonitor['researchType'];
  discoveryKind: ResearchMonitor['discoveryKind'];
  mode: ResearchMonitor['mode'];
  scope: ResearchScope;
  cadence: ResearchMonitorCadence;
  scheduleId: string | null;
  status: ResearchMonitorStatus;
  nextRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateMonitorRecordInput {
  title?: string;
  objective?: string;
  mode?: ResearchMonitor['mode'];
  scope?: ResearchScope;
  cadence?: ResearchMonitorCadence;
  scheduleId?: string | null;
  status?: ResearchMonitorStatus;
  lastRunAt?: string | null;
  nextRunAt?: string | null;
  lastResearchId?: string | null;
  lastChangeSummary?: string | null;
  consecutiveFailures?: number;
  archivedAt?: string | null;
  updatedAt?: string;
}

export interface CreateMonitorRunInput {
  id: string;
  monitorId: string;
  ownerId: string;
  researchId: string | null;
  status: ResearchMonitorRunStatus;
  trigger: ResearchMonitorRun['trigger'];
  jobId: string | null;
  knownSourceCount: number;
  newSourceCount: number;
  updatedSourceCount: number;
  newEvidenceCount: number;
  newFindingCount: number;
  changeSummary: string;
  errorCode: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface CreateDiscoveryInput {
  id: string;
  monitorId: string;
  ownerId: string;
  runId: string;
  researchId: string;
  sourceId: string;
  sourceKey: string;
  canonicalUrl: string | null;
  title: string;
  publisher: string | null;
  publishedAt: string | null;
  firstSeenAt: string;
  contentHash: string | null;
  changeKind: ResearchDiscoveryChangeKind;
  isNew: boolean;
  summary: string;
  createdAt: string;
}

export interface MonitoringRepository {
  createMonitor(input: CreateMonitorRecordInput): Promise<ResearchMonitor>;
  getMonitor(ownerId: string, monitorId: string): Promise<ResearchMonitor | null>;
  listMonitors(
    ownerId: string,
    options?: { includeArchived?: boolean },
  ): Promise<ResearchMonitor[]>;
  updateMonitor(
    ownerId: string,
    monitorId: string,
    patch: UpdateMonitorRecordInput,
  ): Promise<ResearchMonitor>;
  createRun(input: CreateMonitorRunInput): Promise<ResearchMonitorRun>;
  updateRun(
    ownerId: string,
    runId: string,
    patch: Partial<Omit<CreateMonitorRunInput, 'id' | 'monitorId' | 'ownerId'>>,
  ): Promise<ResearchMonitorRun | null>;
  getRun(ownerId: string, runId: string): Promise<ResearchMonitorRun | null>;
  listRuns(ownerId: string, monitorId: string, limit?: number): Promise<ResearchMonitorRun[]>;
  activeRun(ownerId: string, monitorId: string): Promise<ResearchMonitorRun | null>;
  createDiscovery(input: CreateDiscoveryInput): Promise<ResearchDiscovery>;
  listDiscoveries(ownerId: string, monitorId: string, limit?: number): Promise<ResearchDiscovery[]>;
  knownSources(
    ownerId: string,
    monitorId: string,
  ): Promise<Map<string, { contentHash: string | null; firstSeenAt: string; title: string }>>;
}

export function createMonitoringRepository(
  options: { db?: DatabaseSync } = {},
): MonitoringRepository {
  const db = () => options.db ?? getDatabase();

  return {
    async createMonitor(input) {
      db()
        .prepare(
          `INSERT INTO research_monitors (
            id, owner_id, title, objective, research_type, discovery_kind, mode, scope_json,
            cadence, schedule_id, status, next_run_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.ownerId,
          input.title,
          input.objective,
          input.researchType,
          input.discoveryKind,
          input.mode,
          JSON.stringify(input.scope),
          input.cadence,
          input.scheduleId,
          input.status,
          input.nextRunAt,
          input.createdAt,
          input.updatedAt,
        );
      const row = db()
        .prepare('SELECT * FROM research_monitors WHERE owner_id = ? AND id = ?')
        .get(input.ownerId, input.id) as MonitorRow | undefined;
      if (!row) throw new NotFoundError('Research monitor not found after creation.');
      return toMonitor(row);
    },

    async getMonitor(ownerId, monitorId) {
      const row = db()
        .prepare(
          'SELECT * FROM research_monitors WHERE owner_id = ? AND id = ? AND archived_at IS NULL',
        )
        .get(ownerId, monitorId) as MonitorRow | undefined;
      return row ? toMonitor(row) : null;
    },

    async listMonitors(ownerId, listOptions = {}) {
      const conditions = ['owner_id = ?'];
      if (!listOptions.includeArchived) conditions.push('archived_at IS NULL');
      const rows = db()
        .prepare(
          `SELECT * FROM research_monitors WHERE ${conditions.join(' AND ')}
           ORDER BY updated_at DESC LIMIT 100`,
        )
        .all(ownerId) as unknown as MonitorRow[];
      return rows.map(toMonitor);
    },

    async updateMonitor(ownerId, monitorId, patch) {
      const fields: string[] = [];
      const params: Array<string | number | null> = [];
      const set = (column: string, value: string | number | null) => {
        fields.push(`${column} = ?`);
        params.push(value);
      };
      if (patch.title !== undefined) set('title', patch.title);
      if (patch.objective !== undefined) set('objective', patch.objective);
      if (patch.mode !== undefined) set('mode', patch.mode);
      if (patch.scope !== undefined) set('scope_json', JSON.stringify(patch.scope));
      if (patch.cadence !== undefined) set('cadence', patch.cadence);
      if (patch.scheduleId !== undefined) set('schedule_id', patch.scheduleId);
      if (patch.status !== undefined) set('status', patch.status);
      if (patch.lastRunAt !== undefined) set('last_run_at', patch.lastRunAt);
      if (patch.nextRunAt !== undefined) set('next_run_at', patch.nextRunAt);
      if (patch.lastResearchId !== undefined) set('last_research_id', patch.lastResearchId);
      if (patch.lastChangeSummary !== undefined)
        set('last_change_summary', patch.lastChangeSummary);
      if (patch.consecutiveFailures !== undefined)
        set('consecutive_failures', patch.consecutiveFailures);
      if (patch.archivedAt !== undefined) set('archived_at', patch.archivedAt);
      set('updated_at', patch.updatedAt ?? new Date().toISOString());
      params.push(ownerId, monitorId);
      db()
        .prepare(
          `UPDATE research_monitors SET ${fields.join(', ')}
           WHERE owner_id = ? AND id = ? AND archived_at IS NULL`,
        )
        .run(...params);
      const updated = db()
        .prepare('SELECT * FROM research_monitors WHERE owner_id = ? AND id = ?')
        .get(ownerId, monitorId) as MonitorRow | undefined;
      if (!updated) throw new NotFoundError('Research monitor not found.');
      return toMonitor(updated);
    },

    async createRun(input) {
      db()
        .prepare(
          `INSERT INTO research_monitor_runs (
            id, monitor_id, owner_id, research_id, status, trigger, job_id,
            known_source_count, new_source_count, updated_source_count, new_evidence_count,
            new_finding_count, change_summary, error_code, started_at, completed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.monitorId,
          input.ownerId,
          input.researchId,
          input.status,
          input.trigger,
          input.jobId,
          input.knownSourceCount,
          input.newSourceCount,
          input.updatedSourceCount,
          input.newEvidenceCount,
          input.newFindingCount,
          input.changeSummary,
          input.errorCode,
          input.startedAt,
          input.completedAt,
        );
      const row = db()
        .prepare('SELECT * FROM research_monitor_runs WHERE owner_id = ? AND id = ?')
        .get(input.ownerId, input.id) as RunRow | undefined;
      if (!row) throw new NotFoundError('Research monitor run not found after creation.');
      return toRun(row);
    },

    async updateRun(ownerId, runId, patch) {
      const fields: string[] = [];
      const params: Array<string | number | null> = [];
      const set = (column: string, value: string | number | null) => {
        fields.push(`${column} = ?`);
        params.push(value);
      };
      if (patch.researchId !== undefined) set('research_id', patch.researchId);
      if (patch.status !== undefined) set('status', patch.status);
      if (patch.trigger !== undefined) set('trigger', patch.trigger);
      if (patch.jobId !== undefined) set('job_id', patch.jobId);
      if (patch.knownSourceCount !== undefined) set('known_source_count', patch.knownSourceCount);
      if (patch.newSourceCount !== undefined) set('new_source_count', patch.newSourceCount);
      if (patch.updatedSourceCount !== undefined)
        set('updated_source_count', patch.updatedSourceCount);
      if (patch.newEvidenceCount !== undefined) set('new_evidence_count', patch.newEvidenceCount);
      if (patch.newFindingCount !== undefined) set('new_finding_count', patch.newFindingCount);
      if (patch.changeSummary !== undefined) set('change_summary', patch.changeSummary);
      if (patch.errorCode !== undefined) set('error_code', patch.errorCode);
      if (patch.startedAt !== undefined) set('started_at', patch.startedAt);
      if (patch.completedAt !== undefined) set('completed_at', patch.completedAt);
      if (fields.length === 0) return this.getRun(ownerId, runId);
      params.push(ownerId, runId);
      db()
        .prepare(
          `UPDATE research_monitor_runs SET ${fields.join(', ')}
           WHERE owner_id = ? AND id = ?`,
        )
        .run(...params);
      return this.getRun(ownerId, runId);
    },

    async getRun(ownerId, runId) {
      const row = db()
        .prepare('SELECT * FROM research_monitor_runs WHERE owner_id = ? AND id = ?')
        .get(ownerId, runId) as RunRow | undefined;
      return row ? toRun(row) : null;
    },

    async listRuns(ownerId, monitorId, limit = 20) {
      const rows = db()
        .prepare(
          `SELECT * FROM research_monitor_runs WHERE owner_id = ? AND monitor_id = ?
           ORDER BY started_at DESC LIMIT ?`,
        )
        .all(ownerId, monitorId, Math.min(100, Math.max(1, limit))) as unknown as RunRow[];
      return rows.map(toRun);
    },

    async activeRun(ownerId, monitorId) {
      const row = db()
        .prepare(
          `SELECT * FROM research_monitor_runs WHERE owner_id = ? AND monitor_id = ?
           AND status = 'running' ORDER BY started_at DESC LIMIT 1`,
        )
        .get(ownerId, monitorId) as RunRow | undefined;
      return row ? toRun(row) : null;
    },

    async createDiscovery(input) {
      db()
        .prepare(
          `INSERT INTO research_discoveries (
            id, monitor_id, owner_id, run_id, research_id, source_id, source_key, canonical_url,
            title, publisher, published_at, first_seen_at, content_hash, change_kind, is_new,
            summary, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.monitorId,
          input.ownerId,
          input.runId,
          input.researchId,
          input.sourceId,
          input.sourceKey,
          input.canonicalUrl,
          input.title,
          input.publisher,
          input.publishedAt,
          input.firstSeenAt,
          input.contentHash,
          input.changeKind,
          input.isNew ? 1 : 0,
          input.summary,
          input.createdAt,
        );
      const row = db()
        .prepare('SELECT * FROM research_discoveries WHERE owner_id = ? AND id = ?')
        .get(input.ownerId, input.id) as DiscoveryRow | undefined;
      if (!row) throw new NotFoundError('Research discovery not found after creation.');
      return toDiscovery(row);
    },

    async listDiscoveries(ownerId, monitorId, limit = 50) {
      const rows = db()
        .prepare(
          `SELECT * FROM research_discoveries WHERE owner_id = ? AND monitor_id = ?
           ORDER BY created_at DESC LIMIT ?`,
        )
        .all(ownerId, monitorId, Math.min(200, Math.max(1, limit))) as unknown as DiscoveryRow[];
      return rows.map(toDiscovery);
    },

    async knownSources(ownerId, monitorId) {
      const rows = db()
        .prepare(
          `SELECT source_key, content_hash, first_seen_at, title
           FROM research_discoveries WHERE owner_id = ? AND monitor_id = ?
           ORDER BY created_at ASC`,
        )
        .all(ownerId, monitorId) as unknown as Array<{
        source_key: string;
        content_hash: string | null;
        first_seen_at: string;
        title: string;
      }>;
      const known = new Map<
        string,
        { contentHash: string | null; firstSeenAt: string; title: string }
      >();
      for (const row of rows) {
        known.set(row.source_key, {
          contentHash: row.content_hash,
          firstSeenAt: row.first_seen_at,
          title: row.title,
        });
      }
      return known;
    },
  };
}

let repository: MonitoringRepository | null = null;

export function getMonitoringRepository(): MonitoringRepository {
  repository ??= createMonitoringRepository();
  return repository;
}

export function resetMonitoringRepositoryForTests(): void {
  repository = null;
}
