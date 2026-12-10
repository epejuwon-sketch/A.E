import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';
import { getServerEnv } from '@/lib/platform/env';
import { ConflictError, NotFoundError } from '@/lib/platform/errors';

import type {
  GameAssetRole,
  GameBuildRecord,
  GameBuildStatus,
  GameGenre,
  GameProjectAsset,
  GameProjectDetail,
  GameProjectDocument,
  GameProjectListOptions,
  GameProjectListResult,
  GameProjectMetrics,
  GameProjectStatus,
  GameProjectSummary,
  GameProjectVersion,
  GameDimension,
} from './types';

export interface StoredGameAsset {
  id: string;
  attachmentId: string;
  role: GameAssetRole;
  name: string;
  kind: GameProjectAsset['kind'];
  mimeType: string;
  sizeBytes: number;
  url: string;
  linked: boolean;
}

export type StoredGameProject = Omit<GameProjectDetail, 'assets'> & {
  assets: StoredGameAsset[];
};

interface ProjectRow {
  id: string;
  owner_id: string;
  conversation_id: string;
  name: string;
  description: string;
  brief: string;
  template_id: string;
  genre: GameGenre;
  dimension: GameDimension;
  status: GameProjectStatus;
  current_version: number;
  project_json: string;
  metrics_json: string;
  source_asset_ids_json: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  build_count: number;
  version_count: number;
  asset_count: number;
}

interface VersionRow {
  id: string;
  project_id: string;
  version: number;
  project_json: string;
  source_asset_ids_json: string;
  metrics_json: string;
  created_at: string;
}

interface BuildRow {
  id: string;
  project_id: string;
  project_version: number;
  job_id: string | null;
  status: GameBuildStatus;
  format: 'html';
  runtime_version: string;
  size_bytes: number;
  sha256: string | null;
  warnings_json: string;
  error_code: string | null;
  error_detail: string | null;
  metadata_json: string;
  output_html: string | null;
  created_at: string;
  completed_at: string | null;
}

interface AssetRow {
  id: string;
  attachment_id: string;
  role: GameAssetRole;
  original_name: string;
  kind: GameProjectAsset['kind'];
  mime_type: string;
  size_bytes: number;
  deleted_at: string | null;
}

export interface GameRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

function parseProject(value: string): GameProjectDocument {
  return JSON.parse(value) as GameProjectDocument;
}

function parseMetrics(value: string): GameProjectMetrics {
  try {
    return JSON.parse(value) as GameProjectMetrics;
  } catch {
    return {
      levelCount: 0,
      entityCount: 0,
      collectibleCount: 0,
      modelCount: 0,
      audioCount: 0,
      estimatedTriangles: 0,
      warnings: ['Stored game metrics could not be read.'],
    };
  }
}

function parseIds(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === 'string').slice(0, 500)
      : [];
  } catch {
    return [];
  }
}

function parseWarnings(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === 'string').slice(0, 50)
      : [];
  } catch {
    return [];
  }
}

function parseMetadata(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function escapeLike(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

function summary(row: ProjectRow): GameProjectSummary {
  const metrics = parseMetrics(row.metrics_json);
  return {
    id: row.id,
    conversationId: row.conversation_id,
    name: row.name,
    description: row.description,
    brief: row.brief,
    templateId: row.template_id,
    genre: row.genre,
    dimension: row.dimension,
    status: row.status,
    currentVersion: Number(row.current_version),
    levelCount: metrics.levelCount,
    entityCount: metrics.entityCount,
    buildCount: Number(row.build_count),
    versionCount: Number(row.version_count),
    assetCount: Number(row.asset_count),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
  };
}

function toVersion(row: VersionRow): GameProjectVersion {
  return {
    id: row.id,
    projectId: row.project_id,
    version: Number(row.version),
    project: parseProject(row.project_json),
    sourceAssetIds: parseIds(row.source_asset_ids_json),
    metrics: parseMetrics(row.metrics_json),
    createdAt: row.created_at,
  };
}

function toBuild(row: BuildRow): GameBuildRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    projectVersion: Number(row.project_version),
    jobId: row.job_id,
    status: row.status,
    format: row.format,
    runtimeVersion: row.runtime_version,
    sizeBytes: Number(row.size_bytes),
    sha256: row.sha256,
    warnings: parseWarnings(row.warnings_json),
    errorCode: row.error_code,
    errorDetail: row.error_detail,
    metadata: parseMetadata(row.metadata_json),
    downloadUrl:
      row.status === 'completed' && row.output_html
        ? `/api/game-studio/projects/${row.project_id}/builds/${row.id}/download`
        : null,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  };
}

export function createGameRepository(options: GameRepositoryOptions = {}) {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? randomUUID;

  const projectSelect = `
    SELECT p.*,
      (SELECT COUNT(*) FROM game_builds b WHERE b.project_id = p.id) AS build_count,
      (SELECT COUNT(*) FROM game_project_versions v WHERE v.project_id = p.id) AS version_count,
      (SELECT COUNT(*) FROM game_project_assets a WHERE a.project_id = p.id) AS asset_count
    FROM game_projects p
  `;

  function getProjectRow(ownerId: string, id: string): ProjectRow | null {
    const row = db
      .prepare(`${projectSelect} WHERE p.owner_id = ? AND p.id = ? AND p.deleted_at IS NULL`)
      .get(ownerId, id) as ProjectRow | undefined;
    return row ?? null;
  }

  function getVersionRow(ownerId: string, projectId: string, version: number): VersionRow | null {
    const row = db
      .prepare(
        `SELECT id, project_id, version, project_json, source_asset_ids_json, metrics_json, created_at
         FROM game_project_versions
         WHERE owner_id = ? AND project_id = ? AND version = ?`,
      )
      .get(ownerId, projectId, version) as VersionRow | undefined;
    return row ?? null;
  }

  function getBuildRow(ownerId: string, projectId: string, buildId: string): BuildRow | null {
    const row = db
      .prepare(
        `SELECT id, project_id, project_version, job_id, status, format, runtime_version,
                size_bytes, sha256, warnings_json, error_code, error_detail, metadata_json,
                output_html, created_at, completed_at
         FROM game_builds
         WHERE owner_id = ? AND project_id = ? AND id = ?`,
      )
      .get(ownerId, projectId, buildId) as BuildRow | undefined;
    return row ?? null;
  }

  function listVersions(ownerId: string, projectId: string): GameProjectVersion[] {
    const rows = db
      .prepare(
        `SELECT id, project_id, version, project_json, source_asset_ids_json, metrics_json, created_at
         FROM game_project_versions
         WHERE owner_id = ? AND project_id = ?
         ORDER BY version DESC
         LIMIT 50`,
      )
      .all(ownerId, projectId) as unknown as VersionRow[];
    return rows.map(toVersion);
  }

  function listAssets(ownerId: string, projectId: string): StoredGameAsset[] {
    const rows = db
      .prepare(
        `SELECT a.id, a.attachment_id, a.role, att.original_name, att.kind, att.mime_type,
                att.size_bytes, att.deleted_at
         FROM game_project_assets a
         JOIN attachments att ON att.id = a.attachment_id AND att.owner_id = a.owner_id
         WHERE a.owner_id = ? AND a.project_id = ?
         ORDER BY a.created_at ASC`,
      )
      .all(ownerId, projectId) as unknown as AssetRow[];
    return rows.map((row) => ({
      id: row.id,
      attachmentId: row.attachment_id,
      role: row.role,
      name: row.original_name,
      kind: row.kind,
      mimeType: row.mime_type,
      sizeBytes: Number(row.size_bytes),
      url: `/api/attachments/${row.attachment_id}`,
      linked: row.deleted_at === null,
    }));
  }

  function listBuilds(ownerId: string, projectId: string): GameBuildRecord[] {
    const rows = db
      .prepare(
        `SELECT id, project_id, project_version, job_id, status, format, runtime_version,
                size_bytes, sha256, warnings_json, error_code, error_detail, metadata_json,
                output_html, created_at, completed_at
         FROM game_builds
         WHERE owner_id = ? AND project_id = ?
         ORDER BY created_at DESC
         LIMIT 30`,
      )
      .all(ownerId, projectId) as unknown as BuildRow[];
    return rows.map(toBuild);
  }

  function getProject(ownerId: string, id: string): StoredGameProject | null {
    const row = getProjectRow(ownerId, id);
    if (!row) return null;
    return {
      ...summary(row),
      project: parseProject(row.project_json),
      metrics: parseMetrics(row.metrics_json),
      assets: listAssets(ownerId, id),
      versions: listVersions(ownerId, id),
      builds: listBuilds(ownerId, id),
    };
  }

  function listProjects(
    ownerId: string,
    input: GameProjectListOptions = {},
  ): GameProjectListResult {
    const clauses = ['p.owner_id = ?', 'p.deleted_at IS NULL'];
    const params: Array<string | number> = [ownerId];
    if (input.status && input.status !== 'all') {
      clauses.push('p.status = ?');
      params.push(input.status);
    }
    if (input.genre) {
      clauses.push('p.genre = ?');
      params.push(input.genre);
    }
    if (input.query?.trim()) {
      const query = `%${escapeLike(input.query.trim().slice(0, 100))}%`;
      clauses.push("(p.name LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\')");
      params.push(query, query);
    }
    const where = clauses.join(' AND ');
    const sort =
      input.sort === 'created'
        ? 'p.created_at DESC'
        : input.sort === 'name'
          ? 'p.name COLLATE NOCASE ASC'
          : 'p.updated_at DESC';
    const limit = Math.min(100, Math.max(1, input.limit ?? 50));
    const offset = Math.max(0, input.offset ?? 0);
    const rows = db
      .prepare(`${projectSelect} WHERE ${where} ORDER BY ${sort} LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as unknown as ProjectRow[];
    const total = db
      .prepare(`SELECT COUNT(*) AS count FROM game_projects p WHERE ${where}`)
      .get(...params) as { count: number };
    return {
      items: rows.map(summary),
      total: Number(total.count),
      limit,
      offset,
    };
  }

  function createProject(input: {
    ownerId: string;
    conversationId: string;
    name: string;
    description: string;
    brief: string;
    templateId: string;
    project: GameProjectDocument;
    metrics: GameProjectMetrics;
    sourceAssetIds: string[];
  }): StoredGameProject {
    const id = generateId();
    const timestamp = now();
    const sourceAssetIds = [...new Set(input.sourceAssetIds)].slice(0, 500);
    db.exec('BEGIN IMMEDIATE');
    let open = true;
    try {
      db.prepare(
        `INSERT INTO game_projects (
           id, owner_id, conversation_id, name, description, brief, template_id, genre,
           dimension, status, current_version, project_json, metrics_json,
           source_asset_ids_json, created_at, updated_at, archived_at, deleted_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?, ?, ?, ?, NULL, NULL)`,
      ).run(
        id,
        input.ownerId,
        input.conversationId,
        input.name,
        input.description,
        input.brief,
        input.templateId,
        input.project.genre,
        input.project.dimension,
        JSON.stringify(input.project),
        JSON.stringify(input.metrics),
        JSON.stringify(sourceAssetIds),
        timestamp,
        timestamp,
      );
      db.prepare(
        `INSERT INTO game_project_versions (
           id, owner_id, project_id, version, project_json, source_asset_ids_json,
           metrics_json, created_at
         ) VALUES (?, ?, ?, 1, ?, ?, ?, ?)`,
      ).run(
        generateId(),
        input.ownerId,
        id,
        JSON.stringify(input.project),
        JSON.stringify(sourceAssetIds),
        JSON.stringify(input.metrics),
        timestamp,
      );
      db.exec('COMMIT');
      open = false;
    } finally {
      if (open) db.exec('ROLLBACK');
    }
    const created = getProject(input.ownerId, id);
    if (!created) throw new Error('The game project was not persisted.');
    return created;
  }

  function updateProjectMeta(
    ownerId: string,
    id: string,
    input: {
      name?: string;
      description?: string;
      brief?: string;
      status?: GameProjectStatus;
    },
  ): boolean {
    const current = getProjectRow(ownerId, id);
    if (!current) return false;
    const timestamp = now();
    db.prepare(
      `UPDATE game_projects SET name = ?, description = ?, brief = ?, status = ?,
         archived_at = ?, updated_at = ?
       WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
    ).run(
      input.name ?? current.name,
      input.description ?? current.description,
      input.brief ?? current.brief,
      input.status ?? current.status,
      (input.status ?? current.status) === 'archived' ? (current.archived_at ?? timestamp) : null,
      timestamp,
      id,
      ownerId,
    );
    return true;
  }

  function archiveProject(ownerId: string, id: string): boolean {
    return updateProjectMeta(ownerId, id, { status: 'archived' });
  }

  function saveVersion(
    ownerId: string,
    id: string,
    input: {
      project: GameProjectDocument;
      metrics: GameProjectMetrics;
      sourceAssetIds: string[];
      expectedVersion: number;
    },
  ): StoredGameProject {
    const current = getProjectRow(ownerId, id);
    if (!current) throw new NotFoundError('Game project not found.');
    if (Number(current.current_version) !== input.expectedVersion) {
      throw new ConflictError(
        `The game changed since version ${input.expectedVersion}. Reload before saving.`,
      );
    }
    const next = Number(current.current_version) + 1;
    const timestamp = now();
    const sourceAssetIds = [...new Set(input.sourceAssetIds)].slice(0, 500);
    db.exec('BEGIN IMMEDIATE');
    let open = true;
    try {
      db.prepare(
        `INSERT INTO game_project_versions (
           id, owner_id, project_id, version, project_json, source_asset_ids_json,
           metrics_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        generateId(),
        ownerId,
        id,
        next,
        JSON.stringify(input.project),
        JSON.stringify(sourceAssetIds),
        JSON.stringify(input.metrics),
        timestamp,
      );
      db.prepare(
        `UPDATE game_projects SET current_version = ?, name = ?, description = ?,
           project_json = ?, metrics_json = ?, source_asset_ids_json = ?, updated_at = ?
         WHERE id = ? AND owner_id = ? AND current_version = ? AND deleted_at IS NULL`,
      ).run(
        next,
        input.project.title,
        input.project.description,
        JSON.stringify(input.project),
        JSON.stringify(input.metrics),
        JSON.stringify(sourceAssetIds),
        timestamp,
        id,
        ownerId,
        input.expectedVersion,
      );
      db.exec('COMMIT');
      open = false;
    } finally {
      if (open) db.exec('ROLLBACK');
    }
    const updated = getProject(ownerId, id);
    if (!updated) throw new Error('The game version was not persisted.');
    return updated;
  }

  function restoreVersion(ownerId: string, id: string, version: number): StoredGameProject {
    const current = getProjectRow(ownerId, id);
    if (!current) throw new NotFoundError('Game project not found.');
    const stored = getVersionRow(ownerId, id, version);
    if (!stored) throw new NotFoundError('The requested game version was not found.');
    return saveVersion(ownerId, id, {
      project: parseProject(stored.project_json),
      metrics: parseMetrics(stored.metrics_json),
      sourceAssetIds: parseIds(stored.source_asset_ids_json),
      expectedVersion: Number(current.current_version),
    });
  }

  function addAsset(
    ownerId: string,
    projectId: string,
    input: { attachmentId: string; role: GameAssetRole },
  ): StoredGameAsset {
    if (!getProjectRow(ownerId, projectId)) throw new NotFoundError('Game project not found.');
    const attachment = db
      .prepare(
        'SELECT 1 AS ok FROM attachments WHERE id = ? AND owner_id = ? AND deleted_at IS NULL',
      )
      .get(input.attachmentId, ownerId) as { ok?: number } | undefined;
    if (!attachment) throw new NotFoundError('Attachment not found.');
    const timestamp = now();
    db.prepare(
      `INSERT INTO game_project_assets (id, owner_id, project_id, attachment_id, role, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (project_id, attachment_id) DO UPDATE SET role = excluded.role`,
    ).run(generateId(), ownerId, projectId, input.attachmentId, input.role, timestamp);
    db.prepare('UPDATE game_projects SET updated_at = ? WHERE id = ? AND owner_id = ?').run(
      timestamp,
      projectId,
      ownerId,
    );
    const asset = listAssets(ownerId, projectId).find(
      (entry) => entry.attachmentId === input.attachmentId,
    );
    if (!asset) throw new Error('The game asset was not persisted.');
    return asset;
  }

  function removeAsset(ownerId: string, projectId: string, attachmentId: string): boolean {
    const result = db
      .prepare(
        `DELETE FROM game_project_assets
         WHERE owner_id = ? AND project_id = ? AND attachment_id = ?`,
      )
      .run(ownerId, projectId, attachmentId);
    return Number(result.changes) > 0;
  }

  function createBuild(input: {
    ownerId: string;
    projectId: string;
    projectVersion: number;
    runtimeVersion: string;
    jobId: string | null;
    warnings: string[];
    metadata: Record<string, unknown>;
  }): GameBuildRecord {
    if (!getProjectRow(input.ownerId, input.projectId)) {
      throw new NotFoundError('Game project not found.');
    }
    const id = generateId();
    const timestamp = now();
    db.prepare(
      `INSERT INTO game_builds (
         id, owner_id, project_id, project_version, job_id, status, format, runtime_version,
         size_bytes, sha256, warnings_json, error_code, error_detail, metadata_json,
         output_html, created_at, completed_at
       ) VALUES (?, ?, ?, ?, ?, 'queued', 'html', ?, 0, NULL, ?, NULL, NULL, ?, NULL, ?, NULL)`,
    ).run(
      id,
      input.ownerId,
      input.projectId,
      input.projectVersion,
      input.jobId,
      input.runtimeVersion,
      JSON.stringify(input.warnings.slice(0, 50)),
      JSON.stringify(input.metadata),
      timestamp,
    );
    const build = getBuildRow(input.ownerId, input.projectId, id);
    if (!build) throw new Error('The game build was not persisted.');
    return toBuild(build);
  }

  function updateBuild(
    ownerId: string,
    projectId: string,
    buildId: string,
    input: {
      status?: GameBuildStatus;
      jobId?: string | null;
      sizeBytes?: number;
      sha256?: string | null;
      warnings?: string[];
      errorCode?: string | null;
      errorDetail?: string | null;
      metadata?: Record<string, unknown>;
      outputHtml?: string | null;
      completedAt?: string | null;
    },
  ): GameBuildRecord {
    const current = getBuildRow(ownerId, projectId, buildId);
    if (!current) throw new NotFoundError('Game build not found.');
    db.prepare(
      `UPDATE game_builds SET status = ?, job_id = ?, size_bytes = ?, sha256 = ?, warnings_json = ?,
         error_code = ?, error_detail = ?, metadata_json = ?, output_html = ?, completed_at = ?
       WHERE owner_id = ? AND project_id = ? AND id = ?`,
    ).run(
      input.status ?? current.status,
      input.jobId === undefined ? current.job_id : input.jobId,
      input.sizeBytes ?? current.size_bytes,
      input.sha256 === undefined ? current.sha256 : input.sha256,
      JSON.stringify(input.warnings ?? parseWarnings(current.warnings_json)),
      input.errorCode === undefined ? current.error_code : input.errorCode,
      input.errorDetail === undefined ? current.error_detail : input.errorDetail,
      JSON.stringify(input.metadata ?? parseMetadata(current.metadata_json)),
      input.outputHtml === undefined ? current.output_html : input.outputHtml,
      input.completedAt === undefined ? current.completed_at : input.completedAt,
      ownerId,
      projectId,
      buildId,
    );
    const updated = getBuildRow(ownerId, projectId, buildId);
    if (!updated) throw new Error('The game build update was not persisted.');
    return toBuild(updated);
  }

  function getBuild(ownerId: string, projectId: string, buildId: string): GameBuildRecord | null {
    const row = getBuildRow(ownerId, projectId, buildId);
    return row ? toBuild(row) : null;
  }

  function getBuildOutput(
    ownerId: string,
    projectId: string,
    buildId: string,
  ): { build: GameBuildRecord; html: string } | null {
    const row = getBuildRow(ownerId, projectId, buildId);
    if (!row || row.status !== 'completed' || !row.output_html) return null;
    return { build: toBuild(row), html: row.output_html };
  }

  function getVersion(
    ownerId: string,
    projectId: string,
    version: number,
  ): GameProjectVersion | null {
    const row = getVersionRow(ownerId, projectId, version);
    return row ? toVersion(row) : null;
  }

  function counts(ownerId: string): { projects: number; builds: number } {
    const projects = db
      .prepare(
        'SELECT COUNT(*) AS count FROM game_projects WHERE owner_id = ? AND deleted_at IS NULL',
      )
      .get(ownerId) as { count: number };
    const builds = db
      .prepare('SELECT COUNT(*) AS count FROM game_builds WHERE owner_id = ?')
      .get(ownerId) as { count: number };
    return { projects: Number(projects.count), builds: Number(builds.count) };
  }

  function storageReady(): boolean {
    try {
      db.prepare('SELECT 1 AS ok FROM game_projects LIMIT 1').get();
      return true;
    } catch {
      return false;
    }
  }

  return {
    getProject,
    listProjects,
    createProject,
    updateProjectMeta,
    archiveProject,
    saveVersion,
    restoreVersion,
    getVersion,
    listAssets,
    listBuilds,
    addAsset,
    removeAsset,
    createBuild,
    updateBuild,
    getBuild,
    getBuildOutput,
    counts,
    storageReady,
    describe: () => ({ ready: storageReady(), detail: getServerEnv().A_E_DATABASE_PATH }),
  };
}

export type GameRepository = ReturnType<typeof createGameRepository>;

let singleton: GameRepository | null = null;

export function getGameRepository(): GameRepository {
  singleton ??= createGameRepository();
  return singleton;
}
