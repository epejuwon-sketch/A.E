import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';
import { getServerEnv } from '@/lib/platform/env';
import { ConflictError } from '@/lib/platform/errors';

import type {
  ThreeAssetRole,
  ThreeExportFormat,
  ThreeExportRecord,
  ThreeProjectDetail,
  ThreeProjectListOptions,
  ThreeProjectListResult,
  ThreeProjectStatus,
  ThreeProjectSummary,
  ThreeProjectVersion,
  ThreeSceneDocument,
  ThreeSceneMetrics,
} from './types';

export type StoredThreeProject = Omit<ThreeProjectDetail, 'assets'> & {
  assets: Array<{ attachmentId: string; role: ThreeAssetRole; linked: boolean }>;
};

interface ProjectRow {
  id: string;
  owner_id: string;
  conversation_id: string;
  name: string;
  description: string;
  brief: string;
  template_id: string;
  status: ThreeProjectStatus;
  current_version: number;
  scene_json: string;
  script_source: string;
  object_count: number;
  material_count: number;
  animation_count: number;
  interaction_count: number;
  export_count: number;
  version_count: number;
  asset_count: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

interface VersionRow {
  id: string;
  owner_id: string;
  project_id: string;
  version: number;
  scene_json: string;
  script_source: string;
  source_asset_ids_json: string;
  metrics_json: string;
  created_at: string;
}

interface AssetRow {
  attachment_id: string;
  role: ThreeAssetRole;
  linked: number;
}

interface ExportRow {
  id: string;
  owner_id: string;
  project_id: string;
  project_version: number;
  attachment_id: string;
  format: ThreeExportFormat;
  mime_type: string;
  size_bytes: number;
  metadata_json: string;
  created_at: string;
}

export interface ThreeRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

const PROJECT_SELECT = `SELECT p.id, p.owner_id, p.conversation_id, p.name, p.description, p.brief,
  p.template_id, p.status, p.current_version, p.scene_json, p.script_source,
  p.object_count, p.material_count, p.animation_count, p.interaction_count,
  (SELECT COUNT(*) FROM three_exports e
     WHERE e.owner_id = p.owner_id AND e.project_id = p.id) AS export_count,
  (SELECT COUNT(*) FROM three_project_versions v
     WHERE v.owner_id = p.owner_id AND v.project_id = p.id) AS version_count,
  (SELECT COUNT(*) FROM three_project_assets a
     WHERE a.owner_id = p.owner_id AND a.project_id = p.id) AS asset_count,
  p.created_at, p.updated_at, p.archived_at
  FROM three_projects p
  WHERE p.owner_id = ? AND p.deleted_at IS NULL`;

function parseScene(value: string): ThreeSceneDocument {
  return JSON.parse(value) as ThreeSceneDocument;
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

function parseMetrics(value: string): ThreeSceneMetrics {
  try {
    return JSON.parse(value) as ThreeSceneMetrics;
  } catch {
    return {
      objectCount: 0,
      meshCount: 0,
      materialCount: 0,
      lightCount: 0,
      animationCount: 0,
      interactionCount: 0,
      triangleCount: 0,
      vertexCount: 0,
      instanceCount: 0,
      textureCount: 0,
      estimatedTextureBytes: 0,
      warnings: ['Stored scene metrics could not be read.'],
    };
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

function summary(row: ProjectRow): ThreeProjectSummary {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    name: row.name,
    description: row.description,
    brief: row.brief,
    templateId: row.template_id,
    status: row.status,
    currentVersion: Number(row.current_version),
    objectCount: Number(row.object_count),
    materialCount: Number(row.material_count),
    animationCount: Number(row.animation_count),
    interactionCount: Number(row.interaction_count),
    exportCount: Number(row.export_count),
    versionCount: Number(row.version_count),
    assetCount: Number(row.asset_count),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
  };
}

function toVersion(row: VersionRow): ThreeProjectVersion {
  return {
    id: row.id,
    projectId: row.project_id,
    version: Number(row.version),
    scene: parseScene(row.scene_json),
    scriptSource: row.script_source,
    sourceAssetIds: parseIds(row.source_asset_ids_json),
    metrics: parseMetrics(row.metrics_json),
    createdAt: row.created_at,
  };
}

function toExport(row: ExportRow): ThreeExportRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    projectVersion: Number(row.project_version),
    attachmentId: row.attachment_id,
    format: row.format,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    metadata: parseMetadata(row.metadata_json),
    url: `/api/attachments/${row.attachment_id}`,
    createdAt: row.created_at,
  };
}

export function createThreeRepository(options: ThreeRepositoryOptions = {}) {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? randomUUID;

  function getProjectRow(ownerId: string, id: string): ProjectRow | null {
    return (
      (db.prepare(`${PROJECT_SELECT} AND p.id = ?`).get(ownerId, id) as ProjectRow | undefined) ??
      null
    );
  }

  function listProjects(
    ownerId: string,
    input: ThreeProjectListOptions = {},
  ): ThreeProjectListResult {
    const env = getServerEnv();
    const limit = Math.max(1, Math.min(100, input.limit ?? env.A_E_THREE_PAGE_SIZE));
    const offset = Math.max(0, input.offset ?? 0);
    const status = input.status ?? 'all';
    const where = ['p.owner_id = ?', 'p.deleted_at IS NULL'];
    const params: Array<string | number> = [ownerId];
    if (status !== 'all') {
      where.push('p.status = ?');
      params.push(status);
    }
    if (input.query?.trim()) {
      where.push("(p.name LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\')");
      const pattern = `%${escapeLike(input.query.trim())}%`;
      params.push(pattern, pattern);
    }
    const sort =
      input.sort === 'created'
        ? 'p.created_at DESC'
        : input.sort === 'name'
          ? 'p.name COLLATE NOCASE ASC'
          : 'p.updated_at DESC';
    const clause = where.join(' AND ');
    const total = Number(
      (
        db
          .prepare(`SELECT COUNT(*) AS count FROM three_projects p WHERE ${clause}`)
          .get(...params) as { count: number }
      ).count,
    );
    const rows = db
      .prepare(`${PROJECT_SELECT} AND ${clause} ORDER BY ${sort} LIMIT ? OFFSET ?`)
      .all(ownerId, ownerId, ...params.slice(1), limit, offset) as unknown as ProjectRow[];
    return { items: rows.map(summary), total, limit, offset };
  }

  function getProject(ownerId: string, id: string): StoredThreeProject | null {
    const row = getProjectRow(ownerId, id);
    if (!row) return null;
    const scene = parseScene(row.scene_json);
    const versions = listVersions(ownerId, id);
    const current = versions.find((entry) => entry.version === Number(row.current_version));
    return {
      ...summary(row),
      scene,
      scriptSource: row.script_source,
      metrics:
        current?.metrics ??
        ({
          objectCount: Number(row.object_count),
          meshCount: 0,
          materialCount: Number(row.material_count),
          lightCount: scene.lights.length,
          animationCount: Number(row.animation_count),
          interactionCount: Number(row.interaction_count),
          triangleCount: 0,
          vertexCount: 0,
          instanceCount: 0,
          textureCount: 0,
          estimatedTextureBytes: 0,
          warnings: [],
        } satisfies ThreeSceneMetrics),
      assets: listAssets(ownerId, id),
      versions,
      exports: listExports(ownerId, id),
    };
  }

  function createProject(input: {
    ownerId: string;
    conversationId: string;
    name: string;
    description: string;
    brief: string;
    templateId: string;
    scene: ThreeSceneDocument;
    scriptSource: string;
    metrics: ThreeSceneMetrics;
    sourceAssetIds: string[];
  }): StoredThreeProject {
    const id = generateId();
    const timestamp = now();
    db.exec('BEGIN IMMEDIATE');
    let open = true;
    try {
      db.prepare(
        `INSERT INTO three_projects (
           id, owner_id, conversation_id, name, description, brief, template_id, status,
           current_version, scene_json, script_source, object_count, material_count,
           animation_count, interaction_count, created_at, updated_at, archived_at, deleted_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
      ).run(
        id,
        input.ownerId,
        input.conversationId,
        input.name,
        input.description,
        input.brief,
        input.templateId,
        JSON.stringify(input.scene),
        input.scriptSource,
        input.metrics.objectCount,
        input.metrics.materialCount,
        input.metrics.animationCount,
        input.metrics.interactionCount,
        timestamp,
        timestamp,
      );
      insertVersion({
        ownerId: input.ownerId,
        projectId: id,
        version: 1,
        scene: input.scene,
        scriptSource: input.scriptSource,
        sourceAssetIds: input.sourceAssetIds,
        metrics: input.metrics,
        timestamp,
      });
      db.exec('COMMIT');
      open = false;
    } finally {
      if (open) db.exec('ROLLBACK');
    }
    const created = getProject(input.ownerId, id);
    if (!created) throw new Error('The 3D project was not persisted.');
    return created;
  }

  function updateProjectMeta(
    ownerId: string,
    id: string,
    input: {
      name?: string;
      description?: string;
      brief?: string;
      status?: ThreeProjectStatus;
    },
  ): boolean {
    const current = getProjectRow(ownerId, id);
    if (!current) return false;
    const timestamp = now();
    db.prepare(
      `UPDATE three_projects SET name = ?, description = ?, brief = ?, status = ?,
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

  function insertVersion(input: {
    ownerId: string;
    projectId: string;
    version: number;
    scene: ThreeSceneDocument;
    scriptSource: string;
    sourceAssetIds: string[];
    metrics: ThreeSceneMetrics;
    timestamp: string;
  }) {
    db.prepare(
      `INSERT INTO three_project_versions (
         id, owner_id, project_id, version, scene_json, script_source,
         source_asset_ids_json, metrics_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      generateId(),
      input.ownerId,
      input.projectId,
      input.version,
      JSON.stringify(input.scene),
      input.scriptSource,
      JSON.stringify([...new Set(input.sourceAssetIds)].slice(0, 500)),
      JSON.stringify(input.metrics),
      input.timestamp,
    );
  }

  function saveVersion(input: {
    ownerId: string;
    id: string;
    expectedVersion: number;
    scene: ThreeSceneDocument;
    scriptSource: string;
    metrics: ThreeSceneMetrics;
    sourceAssetIds: string[];
  }): ThreeProjectSummary | null {
    const current = getProjectRow(input.ownerId, input.id);
    if (!current) return null;
    if (Number(current.current_version) !== input.expectedVersion) {
      throw new ConflictError(
        `The project changed since version ${input.expectedVersion}. Reload before saving.`,
      );
    }
    const next = Number(current.current_version) + 1;
    const timestamp = now();
    db.exec('BEGIN IMMEDIATE');
    let open = true;
    try {
      insertVersion({
        ownerId: input.ownerId,
        projectId: input.id,
        version: next,
        scene: input.scene,
        scriptSource: input.scriptSource,
        sourceAssetIds: input.sourceAssetIds,
        metrics: input.metrics,
        timestamp,
      });
      db.prepare(
        `UPDATE three_projects SET current_version = ?, scene_json = ?, script_source = ?,
           object_count = ?, material_count = ?, animation_count = ?, interaction_count = ?,
           updated_at = ?
         WHERE id = ? AND owner_id = ? AND current_version = ? AND deleted_at IS NULL`,
      ).run(
        next,
        JSON.stringify(input.scene),
        input.scriptSource,
        input.metrics.objectCount,
        input.metrics.materialCount,
        input.metrics.animationCount,
        input.metrics.interactionCount,
        timestamp,
        input.id,
        input.ownerId,
        input.expectedVersion,
      );
      db.exec('COMMIT');
      open = false;
    } finally {
      if (open) db.exec('ROLLBACK');
    }
    return summary(getProjectRow(input.ownerId, input.id) ?? current);
  }

  function listVersions(ownerId: string, projectId: string): ThreeProjectVersion[] {
    const rows = db
      .prepare(
        `SELECT id, owner_id, project_id, version, scene_json, script_source,
                source_asset_ids_json, metrics_json, created_at
         FROM three_project_versions
         WHERE owner_id = ? AND project_id = ?
         ORDER BY version DESC`,
      )
      .all(ownerId, projectId) as unknown as VersionRow[];
    return rows.map(toVersion);
  }

  function getVersion(
    ownerId: string,
    projectId: string,
    version: number,
  ): ThreeProjectVersion | null {
    const row = db
      .prepare(
        `SELECT id, owner_id, project_id, version, scene_json, script_source,
                source_asset_ids_json, metrics_json, created_at
         FROM three_project_versions
         WHERE owner_id = ? AND project_id = ? AND version = ?`,
      )
      .get(ownerId, projectId, version) as VersionRow | undefined;
    return row ? toVersion(row) : null;
  }

  function deleteProject(ownerId: string, id: string): boolean {
    const timestamp = now();
    const result = db
      .prepare(
        `UPDATE three_projects SET deleted_at = ?, updated_at = ?, status = 'archived'
         WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
      )
      .run(timestamp, timestamp, id, ownerId);
    return Number(result.changes) > 0;
  }

  function linkAsset(
    ownerId: string,
    projectId: string,
    attachmentId: string,
    role: ThreeAssetRole,
  ): boolean {
    const exists = db
      .prepare(
        'SELECT 1 AS ok FROM three_projects WHERE id = ? AND owner_id = ? AND deleted_at IS NULL',
      )
      .get(projectId, ownerId);
    if (!exists) return false;
    const timestamp = now();
    db.prepare(
      `INSERT INTO three_project_assets (
         id, owner_id, project_id, attachment_id, role, linked, created_at
       ) VALUES (?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT (project_id, attachment_id) DO UPDATE SET role = excluded.role, linked = 1`,
    ).run(generateId(), ownerId, projectId, attachmentId, role, timestamp);
    return true;
  }

  function listAssets(
    ownerId: string,
    projectId: string,
  ): Array<{
    attachmentId: string;
    role: ThreeAssetRole;
    linked: boolean;
  }> {
    const rows = db
      .prepare(
        `SELECT attachment_id, role, linked FROM three_project_assets
         WHERE owner_id = ? AND project_id = ? ORDER BY created_at DESC`,
      )
      .all(ownerId, projectId) as unknown as AssetRow[];
    return rows.map((row) => ({
      attachmentId: row.attachment_id,
      role: row.role,
      linked: Number(row.linked) === 1,
    }));
  }

  function removeAsset(ownerId: string, projectId: string, attachmentId: string): boolean {
    const result = db
      .prepare(
        `DELETE FROM three_project_assets
         WHERE owner_id = ? AND project_id = ? AND attachment_id = ?`,
      )
      .run(ownerId, projectId, attachmentId);
    return Number(result.changes) > 0;
  }

  function recordExport(input: {
    ownerId: string;
    projectId: string;
    projectVersion: number;
    attachmentId: string;
    format: ThreeExportFormat;
    mimeType: string;
    sizeBytes: number;
    metadata: Record<string, unknown>;
  }): ThreeExportRecord {
    const id = generateId();
    const timestamp = now();
    db.prepare(
      `INSERT INTO three_exports (
         id, owner_id, project_id, project_version, attachment_id, format, mime_type,
         size_bytes, metadata_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.ownerId,
      input.projectId,
      input.projectVersion,
      input.attachmentId,
      input.format,
      input.mimeType,
      input.sizeBytes,
      JSON.stringify(input.metadata).slice(0, 20_000),
      timestamp,
    );
    const row = db
      .prepare(
        `SELECT id, owner_id, project_id, project_version, attachment_id, format, mime_type,
                size_bytes, metadata_json, created_at
         FROM three_exports WHERE id = ? AND owner_id = ?`,
      )
      .get(id, input.ownerId) as unknown as ExportRow;
    return toExport(row);
  }

  function listExports(ownerId: string, projectId: string): ThreeExportRecord[] {
    const rows = db
      .prepare(
        `SELECT id, owner_id, project_id, project_version, attachment_id, format, mime_type,
                size_bytes, metadata_json, created_at
         FROM three_exports
         WHERE owner_id = ? AND project_id = ?
         ORDER BY created_at DESC`,
      )
      .all(ownerId, projectId) as unknown as ExportRow[];
    return rows.map(toExport);
  }

  function counts(ownerId: string): { projects: number; archived: number; exports: number } {
    const project = db
      .prepare(
        `SELECT COUNT(*) AS count FROM three_projects
         WHERE owner_id = ? AND deleted_at IS NULL AND status = 'active'`,
      )
      .get(ownerId) as { count: number };
    const archived = db
      .prepare(
        `SELECT COUNT(*) AS count FROM three_projects
         WHERE owner_id = ? AND deleted_at IS NULL AND status = 'archived'`,
      )
      .get(ownerId) as { count: number };
    const exports = db
      .prepare(
        `SELECT COUNT(*) AS count FROM three_exports e
         JOIN three_projects p ON p.id = e.project_id AND p.owner_id = e.owner_id
         WHERE e.owner_id = ? AND p.deleted_at IS NULL`,
      )
      .get(ownerId) as { count: number };
    return {
      projects: Number(project.count),
      archived: Number(archived.count),
      exports: Number(exports.count),
    };
  }

  return {
    listProjects,
    getProject,
    createProject,
    updateProjectMeta,
    saveVersion,
    listVersions,
    getVersion,
    deleteProject,
    linkAsset,
    listAssets,
    removeAsset,
    recordExport,
    listExports,
    counts,
  };
}

export type ThreeRepository = ReturnType<typeof createThreeRepository>;

let defaultRepository: ThreeRepository | null = null;
export function getThreeRepository(): ThreeRepository {
  if (!defaultRepository) defaultRepository = createThreeRepository();
  return defaultRepository;
}
export function resetThreeRepositoryForTests(): void {
  defaultRepository = null;
}
