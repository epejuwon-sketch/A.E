import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';
import { getServerEnv } from '@/lib/platform/env';
import { ConflictError } from '@/lib/platform/errors';

import type {
  VideoExportFormat,
  VideoExportSettings,
  VideoExportVerification,
  VideoProjectDetail,
  VideoProjectExport,
  VideoProjectListOptions,
  VideoProjectListResult,
  VideoProjectStatus,
  VideoProjectSummary,
  VideoProjectVersion,
  VideoTimelineDocument,
} from './types';

interface ProjectRow {
  id: string;
  owner_id: string;
  studio_project_id: string | null;
  studio_project_name: string | null;
  conversation_id: string;
  name: string;
  description: string;
  brief: string;
  template_id: string;
  width: number;
  height: number;
  fps: number;
  status: VideoProjectStatus;
  current_version: number;
  timeline_json: string;
  duration_seconds: number;
  scene_count: number;
  clip_count: number;
  export_count: number;
  version_count: number;
  narration_required: number;
  narration_count: number;
  derived_count: number;
  thumbnail_attachment_id: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

interface VersionRow {
  id: string;
  owner_id: string;
  project_id: string;
  version: number;
  timeline_json: string;
  source_asset_ids_json: string;
  duration_seconds: number;
  scene_count: number;
  clip_count: number;
  created_at: string;
}

interface ExportRow {
  id: string;
  owner_id: string;
  project_id: string;
  project_version: number;
  attachment_id: string;
  format: VideoExportFormat;
  mime_type: string;
  width: number;
  height: number;
  fps: number;
  duration_seconds: number;
  verification_json: string;
  size_bytes: number;
  preset_id: string | null;
  video_bits_per_second: number | null;
  audio_bits_per_second: number | null;
  created_at: string;
}

export interface VideoRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

const PROJECT_SELECT = `SELECT p.id, p.owner_id, p.studio_project_id,
  CASE WHEN s.deleted_at IS NULL THEN s.name ELSE NULL END AS studio_project_name,
  p.conversation_id, p.name, p.description, p.brief, p.template_id,
  p.width, p.height, p.fps, p.status, p.current_version, p.timeline_json,
  p.duration_seconds, p.scene_count, p.clip_count,
  (SELECT COUNT(*) FROM video_exports e
     WHERE e.owner_id = p.owner_id AND e.project_id = p.id) AS export_count,
  (SELECT COUNT(*) FROM video_project_versions v
     WHERE v.owner_id = p.owner_id AND v.project_id = p.id) AS version_count,
  COALESCE(ps.narration_required, 0) AS narration_required,
  (SELECT COUNT(*) FROM video_narration_scripts ns
     WHERE ns.owner_id = p.owner_id AND ns.project_id = p.id AND ns.deleted_at IS NULL)
    AS narration_count,
  (SELECT COUNT(*) FROM video_derived_assets da
     WHERE da.owner_id = p.owner_id AND da.project_id = p.id) AS derived_count,
  (SELECT da.attachment_id FROM video_derived_assets da
     WHERE da.owner_id = p.owner_id AND da.project_id = p.id AND da.kind = 'thumbnail'
     ORDER BY da.selected DESC, da.created_at DESC, da.id DESC LIMIT 1)
    AS thumbnail_attachment_id,
  p.created_at, p.updated_at, p.archived_at
  FROM video_projects p
  LEFT JOIN studio_projects s ON s.id = p.studio_project_id AND s.owner_id = p.owner_id
  LEFT JOIN video_project_settings ps ON ps.project_id = p.id AND ps.owner_id = p.owner_id
  WHERE p.owner_id = ? AND p.deleted_at IS NULL`;

const VERSION_SELECT = `SELECT v.id, v.owner_id, v.project_id, v.version, v.timeline_json,
  v.source_asset_ids_json, v.duration_seconds, v.scene_count, v.clip_count, v.created_at
  FROM video_project_versions v
  JOIN video_projects p ON p.id = v.project_id AND p.owner_id = v.owner_id
  WHERE v.owner_id = ? AND p.deleted_at IS NULL`;

const EXPORT_SELECT = `SELECT e.id, e.owner_id, e.project_id, e.project_version, e.attachment_id,
  e.format, e.mime_type, e.width, e.height, e.fps, e.duration_seconds, e.verification_json,
  a.size_bytes, ep.preset_id, ep.video_bits_per_second, ep.audio_bits_per_second, e.created_at
  FROM video_exports e
  JOIN attachments a ON a.id = e.attachment_id AND a.owner_id = e.owner_id
  JOIN video_projects p ON p.id = e.project_id AND p.owner_id = e.owner_id
  LEFT JOIN video_export_profiles ep ON ep.export_id = e.id AND ep.owner_id = e.owner_id
  WHERE e.owner_id = ? AND p.deleted_at IS NULL`;

function parseTimeline(value: string): VideoTimelineDocument {
  return JSON.parse(value) as VideoTimelineDocument;
}

function parseIds(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === 'string').slice(0, 200)
      : [];
  } catch {
    return [];
  }
}

function parseVerification(value: string): VideoExportVerification {
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== 'object' || parsed === null) throw new Error('invalid');
    return parsed as VideoExportVerification;
  } catch {
    return {
      container: 'webm',
      mimeType: 'verified',
      dimensions: 'unavailable',
      duration: 'reported',
    };
  }
}

function escapeLike(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

function summary(row: ProjectRow): VideoProjectSummary {
  const timeline = parseTimeline(row.timeline_json);
  return {
    id: row.id,
    studioProjectId: row.studio_project_id,
    studioProjectName: row.studio_project_name,
    conversationId: row.conversation_id,
    name: row.name,
    description: row.description,
    brief: row.brief,
    templateId: row.template_id,
    width: row.width,
    height: row.height,
    fps: row.fps,
    status: row.status,
    currentVersion: Number(row.current_version),
    durationSeconds: Number(row.duration_seconds),
    sceneCount: Number(row.scene_count),
    clipCount: Number(row.clip_count),
    trackCount: timeline.tracks.length,
    exportCount: Number(row.export_count),
    versionCount: Number(row.version_count),
    narrationRequired: Number(row.narration_required) === 1,
    narrationCount: Number(row.narration_count),
    derivedCount: Number(row.derived_count),
    thumbnailUrl: row.thumbnail_attachment_id
      ? `/api/attachments/${row.thumbnail_attachment_id}`
      : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
  };
}

function toVersion(row: VersionRow): VideoProjectVersion {
  return {
    id: row.id,
    projectId: row.project_id,
    version: Number(row.version),
    timeline: parseTimeline(row.timeline_json),
    sourceAssetIds: parseIds(row.source_asset_ids_json),
    durationSeconds: Number(row.duration_seconds),
    sceneCount: Number(row.scene_count),
    clipCount: Number(row.clip_count),
    createdAt: row.created_at,
  };
}

function toExport(row: ExportRow): VideoProjectExport {
  const settings: VideoExportSettings | null =
    row.preset_id !== null ||
    row.video_bits_per_second !== null ||
    row.audio_bits_per_second !== null
      ? {
          presetId: row.preset_id,
          videoBitsPerSecond: Number(row.video_bits_per_second ?? 0),
          audioBitsPerSecond: Number(row.audio_bits_per_second ?? 0),
        }
      : null;
  return {
    id: row.id,
    projectId: row.project_id,
    projectVersion: Number(row.project_version),
    attachmentId: row.attachment_id,
    format: row.format,
    mimeType: row.mime_type,
    width: Number(row.width),
    height: Number(row.height),
    fps: Number(row.fps),
    durationSeconds: Number(row.duration_seconds),
    fileSizeBytes: Number(row.size_bytes),
    url: `/api/attachments/${row.attachment_id}`,
    verification: parseVerification(row.verification_json),
    settings,
    createdAt: row.created_at,
  };
}

export function createVideoRepository(options: VideoRepositoryOptions = {}) {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => randomUUID());

  function listProjects(
    ownerId: string,
    input: VideoProjectListOptions = {},
  ): VideoProjectListResult {
    const env = getServerEnv();
    const limit = Math.max(1, Math.min(100, input.limit ?? env.A_E_VIDEO_PAGE_SIZE));
    const offset = Math.max(0, input.offset ?? 0);
    const filters: string[] = [];
    const params: Array<string | number> = [ownerId];
    if (input.status && input.status !== 'all') {
      filters.push('p.status = ?');
      params.push(input.status);
    }
    const query = input.query?.trim().slice(0, 120);
    if (query) {
      filters.push(
        "(p.name LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\' OR p.brief LIKE ? ESCAPE '\\')",
      );
      const pattern = `%${escapeLike(query)}%`;
      params.push(pattern, pattern, pattern);
    }
    const where = filters.length > 0 ? ` AND ${filters.join(' AND ')}` : '';
    const sort =
      input.sort === 'created'
        ? 'p.created_at DESC, p.id DESC'
        : input.sort === 'name'
          ? 'p.name COLLATE NOCASE ASC, p.id ASC'
          : 'p.updated_at DESC, p.id DESC';
    const rows = db
      .prepare(`${PROJECT_SELECT}${where} ORDER BY ${sort} LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as unknown as ProjectRow[];
    const count = db
      .prepare(
        `SELECT COUNT(*) AS count FROM video_projects p
         WHERE p.owner_id = ? AND p.deleted_at IS NULL${where}`,
      )
      .get(...params) as { count: number };
    const counts = db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0) AS active,
           COALESCE(SUM(CASE WHEN status = 'archived' THEN 1 ELSE 0 END), 0) AS archived
         FROM video_projects WHERE owner_id = ? AND deleted_at IS NULL`,
      )
      .get(ownerId) as { active: number; archived: number };
    return {
      items: rows.map(summary),
      total: Number(count.count),
      limit,
      offset,
      counts: { active: Number(counts.active), archived: Number(counts.archived) },
    };
  }

  function getProject(ownerId: string, id: string): VideoProjectDetail | null {
    const row = db.prepare(`${PROJECT_SELECT} AND p.id = ?`).get(ownerId, id) as
      ProjectRow | undefined;
    if (!row) return null;
    const project = summary(row);
    const versions = listVersions(ownerId, id);
    return {
      ...project,
      timeline: parseTimeline(row.timeline_json),
      assets: [],
      versions,
      exports: listExports(ownerId, id),
      narration: [],
      narrationAudio: [],
      derivedAssets: [],
      sourceAssetIds:
        versions.find((version) => version.version === project.currentVersion)?.sourceAssetIds ??
        [],
    };
  }

  function getProjectRow(ownerId: string, id: string): ProjectRow | null {
    const row = db.prepare(`${PROJECT_SELECT} AND p.id = ?`).get(ownerId, id) as
      ProjectRow | undefined;
    return row ?? null;
  }

  function insertVersion(input: {
    ownerId: string;
    projectId: string;
    version: number;
    timeline: VideoTimelineDocument;
    sourceAssetIds: string[];
    durationSeconds: number;
    sceneCount: number;
    clipCount: number;
    timestamp: string;
  }): void {
    db.prepare(
      `INSERT INTO video_project_versions (
         id, owner_id, project_id, version, timeline_json, source_asset_ids_json,
         duration_seconds, scene_count, clip_count, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      generateId(),
      input.ownerId,
      input.projectId,
      input.version,
      JSON.stringify(input.timeline),
      JSON.stringify(input.sourceAssetIds),
      input.durationSeconds,
      input.sceneCount,
      input.clipCount,
      input.timestamp,
    );
  }

  function createProject(input: {
    ownerId: string;
    conversationId: string;
    studioProjectId: string | null;
    name: string;
    description: string;
    brief: string;
    templateId: string;
    timeline: VideoTimelineDocument;
    sourceAssetIds: string[];
    durationSeconds: number;
    sceneCount: number;
    clipCount: number;
  }): VideoProjectDetail {
    const id = generateId();
    const timestamp = now();
    db.exec('BEGIN IMMEDIATE');
    let transactionOpen = true;
    try {
      db.prepare(
        `INSERT INTO video_projects (
           id, owner_id, studio_project_id, conversation_id, name, description, brief,
           template_id, width, height, fps, status, current_version, timeline_json,
           duration_seconds, scene_count, clip_count, created_at, updated_at, archived_at,
           deleted_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
      ).run(
        id,
        input.ownerId,
        input.studioProjectId,
        input.conversationId,
        input.name,
        input.description,
        input.brief,
        input.templateId,
        input.timeline.canvas.width,
        input.timeline.canvas.height,
        input.timeline.canvas.fps,
        JSON.stringify(input.timeline),
        input.durationSeconds,
        input.sceneCount,
        input.clipCount,
        timestamp,
        timestamp,
      );
      insertVersion({
        ownerId: input.ownerId,
        projectId: id,
        version: 1,
        timeline: input.timeline,
        sourceAssetIds: input.sourceAssetIds,
        durationSeconds: input.durationSeconds,
        sceneCount: input.sceneCount,
        clipCount: input.clipCount,
        timestamp,
      });
      db.exec('COMMIT');
      transactionOpen = false;
    } finally {
      if (transactionOpen) db.exec('ROLLBACK');
    }
    const created = getProject(input.ownerId, id);
    if (!created) throw new Error('The video project was not persisted.');
    return created;
  }

  function updateProjectMeta(
    ownerId: string,
    id: string,
    input: {
      name?: string;
      description?: string;
      brief?: string;
      studioProjectId?: string | null;
      status?: VideoProjectStatus;
    },
  ): boolean {
    const current = getProjectRow(ownerId, id);
    if (!current) return false;
    const timestamp = now();
    db.prepare(
      `UPDATE video_projects SET
         name = ?, description = ?, brief = ?, studio_project_id = ?, status = ?,
         archived_at = ?, updated_at = ?
       WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
    ).run(
      input.name ?? current.name,
      input.description ?? current.description,
      input.brief ?? current.brief,
      input.studioProjectId === undefined ? current.studio_project_id : input.studioProjectId,
      input.status ?? current.status,
      input.status === 'archived'
        ? timestamp
        : input.status === 'active'
          ? null
          : current.archived_at,
      timestamp,
      id,
      ownerId,
    );
    return true;
  }

  function saveTimelineVersion(input: {
    ownerId: string;
    id: string;
    expectedVersion: number;
    timeline: VideoTimelineDocument;
    sourceAssetIds: string[];
    durationSeconds: number;
    sceneCount: number;
    clipCount: number;
  }): VideoProjectDetail | null {
    const current = getProjectRow(input.ownerId, input.id);
    if (!current) return null;
    if (Number(current.current_version) !== input.expectedVersion) {
      throw new ConflictError('The video timeline changed in another session. Reload it first.');
    }
    const nextVersion = input.expectedVersion + 1;
    const timestamp = now();
    db.exec('BEGIN IMMEDIATE');
    let transactionOpen = true;
    try {
      const updated = db
        .prepare(
          `UPDATE video_projects SET
             current_version = ?, width = ?, height = ?, fps = ?, timeline_json = ?,
             duration_seconds = ?, scene_count = ?, clip_count = ?, updated_at = ?
           WHERE id = ? AND owner_id = ? AND current_version = ? AND deleted_at IS NULL`,
        )
        .run(
          nextVersion,
          input.timeline.canvas.width,
          input.timeline.canvas.height,
          input.timeline.canvas.fps,
          JSON.stringify(input.timeline),
          input.durationSeconds,
          input.sceneCount,
          input.clipCount,
          timestamp,
          input.id,
          input.ownerId,
          input.expectedVersion,
        );
      if (Number(updated.changes) === 0) {
        throw new ConflictError('The video timeline changed in another session. Reload it first.');
      }
      insertVersion({
        ownerId: input.ownerId,
        projectId: input.id,
        version: nextVersion,
        timeline: input.timeline,
        sourceAssetIds: input.sourceAssetIds,
        durationSeconds: input.durationSeconds,
        sceneCount: input.sceneCount,
        clipCount: input.clipCount,
        timestamp,
      });
      db.exec('COMMIT');
      transactionOpen = false;
    } finally {
      if (transactionOpen) db.exec('ROLLBACK');
    }
    return getProject(input.ownerId, input.id);
  }

  function deleteProject(ownerId: string, id: string): boolean {
    const timestamp = now();
    const result = db
      .prepare(
        `UPDATE video_projects SET deleted_at = ?, updated_at = ?
         WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
      )
      .run(timestamp, timestamp, id, ownerId);
    return Number(result.changes) > 0;
  }

  function listVersions(ownerId: string, projectId: string): VideoProjectVersion[] {
    const rows = db
      .prepare(`${VERSION_SELECT} AND v.project_id = ? ORDER BY v.version DESC LIMIT 100`)
      .all(ownerId, projectId) as unknown as VersionRow[];
    return rows.map(toVersion);
  }

  function getVersion(
    ownerId: string,
    projectId: string,
    version: number,
  ): VideoProjectVersion | null {
    const row = db
      .prepare(`${VERSION_SELECT} AND v.project_id = ? AND v.version = ?`)
      .get(ownerId, projectId, version) as VersionRow | undefined;
    return row ? toVersion(row) : null;
  }

  function listLinkedAttachmentIds(ownerId: string, projectId: string): string[] {
    const rows = db
      .prepare(
        `SELECT attachment_id FROM video_project_assets
         WHERE owner_id = ? AND project_id = ? ORDER BY created_at ASC`,
      )
      .all(ownerId, projectId) as Array<{ attachment_id: string }>;
    return rows.map((row) => row.attachment_id);
  }

  function linkAsset(ownerId: string, projectId: string, attachmentId: string): boolean {
    if (!getProjectRow(ownerId, projectId)) return false;
    db.prepare(
      `INSERT OR IGNORE INTO video_project_assets (
         id, owner_id, project_id, attachment_id, created_at
       ) VALUES (?, ?, ?, ?, ?)`,
    ).run(generateId(), ownerId, projectId, attachmentId, now());
    return true;
  }

  function unlinkAsset(ownerId: string, projectId: string, attachmentId: string): boolean {
    const result = db
      .prepare(
        `DELETE FROM video_project_assets
         WHERE owner_id = ? AND project_id = ? AND attachment_id = ?`,
      )
      .run(ownerId, projectId, attachmentId);
    return Number(result.changes) > 0;
  }

  function createExport(input: {
    ownerId: string;
    projectId: string;
    projectVersion: number;
    attachmentId: string;
    format: VideoExportFormat;
    mimeType: string;
    width: number;
    height: number;
    fps: number;
    durationSeconds: number;
    verification: VideoExportVerification;
    presetId?: string | null;
    videoBitsPerSecond?: number;
    audioBitsPerSecond?: number;
  }): VideoProjectExport {
    const id = generateId();
    const timestamp = now();
    db.prepare(
      `INSERT INTO video_exports (
         id, owner_id, project_id, project_version, attachment_id, format, mime_type,
         width, height, fps, duration_seconds, verification_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.ownerId,
      input.projectId,
      input.projectVersion,
      input.attachmentId,
      input.format,
      input.mimeType,
      input.width,
      input.height,
      input.fps,
      input.durationSeconds,
      JSON.stringify(input.verification),
      timestamp,
    );
    if (
      input.presetId !== undefined ||
      input.videoBitsPerSecond !== undefined ||
      input.audioBitsPerSecond !== undefined
    ) {
      db.prepare(
        `INSERT INTO video_export_profiles (
           export_id, owner_id, preset_id, video_bits_per_second, audio_bits_per_second, created_at
         ) VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.ownerId,
        input.presetId ?? null,
        input.videoBitsPerSecond ?? null,
        input.audioBitsPerSecond ?? null,
        timestamp,
      );
    }
    db.prepare('UPDATE video_projects SET updated_at = ? WHERE id = ? AND owner_id = ?').run(
      timestamp,
      input.projectId,
      input.ownerId,
    );
    const row = db.prepare(`${EXPORT_SELECT} AND e.id = ?`).get(input.ownerId, id) as
      ExportRow | undefined;
    if (!row) throw new Error('The video export was not persisted.');
    return toExport(row);
  }

  function listExports(ownerId: string, projectId: string): VideoProjectExport[] {
    const rows = db
      .prepare(`${EXPORT_SELECT} AND e.project_id = ? ORDER BY e.created_at DESC, e.id DESC`)
      .all(ownerId, projectId) as unknown as ExportRow[];
    return rows.map(toExport);
  }

  function statusCounts(ownerId: string): {
    projects: number;
    archivedProjects: number;
    versions: number;
    exports: number;
    timelineSeconds: number;
  } {
    const projects = db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN status = 'archived' THEN 1 ELSE 0 END), 0) AS archived,
                COALESCE(SUM(duration_seconds), 0) AS seconds
         FROM video_projects WHERE owner_id = ? AND deleted_at IS NULL`,
      )
      .get(ownerId) as { total: number; archived: number; seconds: number };
    const versions = db
      .prepare(
        `SELECT COUNT(*) AS count FROM video_project_versions v
         JOIN video_projects p ON p.id = v.project_id AND p.owner_id = v.owner_id
         WHERE v.owner_id = ? AND p.deleted_at IS NULL`,
      )
      .get(ownerId) as { count: number };
    const exports = db
      .prepare(
        `SELECT COUNT(*) AS count FROM video_exports e
         JOIN video_projects p ON p.id = e.project_id AND p.owner_id = e.owner_id
         WHERE e.owner_id = ? AND p.deleted_at IS NULL`,
      )
      .get(ownerId) as { count: number };
    return {
      projects: Number(projects.total),
      archivedProjects: Number(projects.archived),
      versions: Number(versions.count),
      exports: Number(exports.count),
      timelineSeconds: Number(projects.seconds),
    };
  }

  return {
    listProjects,
    getProject,
    createProject,
    updateProjectMeta,
    saveTimelineVersion,
    deleteProject,
    listVersions,
    getVersion,
    listLinkedAttachmentIds,
    linkAsset,
    unlinkAsset,
    createExport,
    listExports,
    statusCounts,
  };
}

export type VideoRepository = ReturnType<typeof createVideoRepository>;

let singleton: VideoRepository | null = null;

export function getVideoRepository(): VideoRepository {
  singleton ??= createVideoRepository();
  return singleton;
}

export function resetVideoRepositoryForTests(): void {
  singleton = null;
}
