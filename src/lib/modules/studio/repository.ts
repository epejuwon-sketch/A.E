import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';
import { ConflictError } from '@/lib/platform/errors';

import type { StudioFont } from './fonts';
import type {
  StudioBrandKit,
  StudioCanvasDocument,
  StudioComposition,
  StudioCompositionSummary,
  StudioCompositionVersion,
  StudioExport,
  StudioExportFormat,
  StudioProjectListOptions,
  StudioProjectListResult,
  StudioProjectStatus,
  StudioProjectSummary,
} from './types';

interface ProjectRow {
  id: string;
  owner_id: string;
  name: string;
  description: string;
  brief: string;
  conversation_id: string;
  brand_kit_id: string | null;
  status: StudioProjectStatus;
  composition_count: number;
  asset_count: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

interface BrandKitRow {
  id: string;
  owner_id: string;
  name: string;
  logo_attachment_id: string | null;
  primary_color: string;
  secondary_color: string;
  heading_font: StudioFont;
  body_font: StudioFont;
  guidance: string;
  layout_preferences_json: string;
  created_at: string;
  updated_at: string;
}

interface CompositionRow {
  id: string;
  owner_id: string;
  project_id: string;
  name: string;
  current_version: number;
  width: number;
  height: number;
  background_color: string;
  document_json: string;
  source_asset_ids_json: string;
  export_count: number;
  created_at: string;
  updated_at: string;
}

interface VersionRow {
  id: string;
  owner_id: string;
  composition_id: string;
  version: number;
  width: number;
  height: number;
  background_color: string;
  document_json: string;
  source_asset_ids_json: string;
  created_at: string;
}

interface ExportRow {
  id: string;
  owner_id: string;
  project_id: string;
  composition_id: string;
  composition_version: number;
  attachment_id: string;
  format: StudioExportFormat;
  width: number;
  height: number;
  quality: number | null;
  size_bytes: number;
  created_at: string;
}

interface ProjectAssetRow {
  attachment_id: string;
  conversation_id: string;
  export_id: string | null;
}

const PROJECT_SELECT = `SELECT p.id, p.owner_id, p.name, p.description, p.brief, p.conversation_id,
  p.brand_kit_id, p.status,
  (SELECT COUNT(*) FROM studio_compositions s
     WHERE s.owner_id = p.owner_id AND s.project_id = p.id AND s.deleted_at IS NULL) AS composition_count,
  ((SELECT COUNT(*) FROM attachments a
      WHERE a.owner_id = p.owner_id AND a.conversation_id = p.conversation_id
        AND a.kind = 'image' AND a.deleted_at IS NULL)
   + (SELECT COUNT(*) FROM studio_project_assets pa
      JOIN attachments la ON la.id = pa.attachment_id AND la.deleted_at IS NULL
      WHERE pa.owner_id = p.owner_id AND pa.project_id = p.id
        AND la.conversation_id <> p.conversation_id)) AS asset_count,
  p.created_at, p.updated_at, p.archived_at
  FROM studio_projects p
  WHERE p.owner_id = ? AND p.deleted_at IS NULL`;

const COMPOSITION_SELECT = `SELECT c.id, c.owner_id, c.project_id, c.name, c.current_version,
  c.width, c.height, c.background_color, c.document_json, c.source_asset_ids_json,
  (SELECT COUNT(*) FROM studio_exports e
     WHERE e.owner_id = c.owner_id AND e.composition_id = c.id) AS export_count,
  c.created_at, c.updated_at
  FROM studio_compositions c
  JOIN studio_projects p ON p.id = c.project_id AND p.owner_id = c.owner_id
  WHERE c.owner_id = ? AND c.deleted_at IS NULL AND p.deleted_at IS NULL`;

const EXPORT_SELECT = `SELECT e.id, e.owner_id, e.project_id, e.composition_id, e.composition_version,
  e.attachment_id, e.format, e.width, e.height, e.quality, a.size_bytes, e.created_at
  FROM studio_exports e
  JOIN attachments a ON a.id = e.attachment_id AND a.owner_id = e.owner_id
  WHERE e.owner_id = ?`;

function parseJsonObject(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function parseDocument(value: string): StudioCanvasDocument {
  const parsed: unknown = JSON.parse(value);
  return parsed as StudioCanvasDocument;
}

function parseIds(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === 'string').slice(0, 100)
      : [];
  } catch {
    return [];
  }
}

function toProject(row: ProjectRow): StudioProjectSummary {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    brief: row.brief,
    conversationId: row.conversation_id,
    brandKitId: row.brand_kit_id,
    status: row.status,
    compositionCount: Number(row.composition_count),
    assetCount: Number(row.asset_count),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
  };
}

function toBrandKit(row: BrandKitRow): StudioBrandKit {
  const layout = parseJsonObject(row.layout_preferences_json);
  return {
    id: row.id,
    name: row.name,
    logoAttachmentId: row.logo_attachment_id,
    logo: null,
    primaryColor: row.primary_color,
    secondaryColor: row.secondary_color,
    headingFont: row.heading_font,
    bodyFont: row.body_font,
    guidance: row.guidance,
    layoutPreferences: {
      padding: typeof layout.padding === 'number' ? layout.padding : 64,
      align:
        layout.align === 'center' || layout.align === 'right' || layout.align === 'left'
          ? layout.align
          : 'left',
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toComposition(row: CompositionRow): StudioComposition {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    currentVersion: Number(row.current_version),
    width: Number(row.width),
    height: Number(row.height),
    background: row.background_color,
    elementCount: parseDocument(row.document_json).elements.length,
    sourceAssetIds: parseIds(row.source_asset_ids_json),
    exportCount: Number(row.export_count),
    document: parseDocument(row.document_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toCompositionSummary(row: CompositionRow): StudioCompositionSummary {
  const { document: _document, ...summary } = toComposition(row);
  return summary;
}

function toVersion(row: VersionRow): StudioCompositionVersion {
  return {
    id: row.id,
    compositionId: row.composition_id,
    version: Number(row.version),
    width: Number(row.width),
    height: Number(row.height),
    background: row.background_color,
    document: parseDocument(row.document_json),
    sourceAssetIds: parseIds(row.source_asset_ids_json),
    createdAt: row.created_at,
  };
}

function toExport(row: ExportRow): StudioExport {
  return {
    id: row.id,
    projectId: row.project_id,
    compositionId: row.composition_id,
    compositionVersion: Number(row.composition_version),
    attachmentId: row.attachment_id,
    format: row.format,
    width: Number(row.width),
    height: Number(row.height),
    quality: row.quality === null ? null : Number(row.quality),
    fileSizeBytes: Number(row.size_bytes),
    url: `/api/attachments/${row.attachment_id}`,
    createdAt: row.created_at,
  };
}

export interface StudioRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

export function createStudioRepository(options: StudioRepositoryOptions = {}) {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => randomUUID());

  function listProjects(
    ownerId: string,
    input: StudioProjectListOptions = {},
  ): StudioProjectListResult {
    const limit = Math.max(1, Math.min(100, input.limit ?? 24));
    const offset = Math.max(0, input.offset ?? 0);
    const filters: string[] = [];
    const params: Array<string | number> = [ownerId];
    if (input.status && input.status !== 'all') {
      filters.push('p.status = ?');
      params.push(input.status);
    }
    const query = input.query?.trim().slice(0, 120);
    if (query) {
      filters.push("(p.name LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\')");
      const escaped = query.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
      params.push(`%${escaped}%`, `%${escaped}%`);
    }
    const where = filters.length > 0 ? ` AND ${filters.join(' AND ')}` : '';
    const order =
      input.sort === 'created'
        ? 'p.created_at DESC, p.id DESC'
        : input.sort === 'name'
          ? 'p.name COLLATE NOCASE ASC, p.id ASC'
          : 'p.updated_at DESC, p.id DESC';
    const rows = db
      .prepare(`${PROJECT_SELECT}${where} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as unknown as ProjectRow[];
    const count = db
      .prepare(
        `SELECT COUNT(*) AS count FROM studio_projects p
         WHERE p.owner_id = ? AND p.deleted_at IS NULL${where}`,
      )
      .get(...params) as { count: number };
    return { items: rows.map(toProject), total: Number(count.count), limit, offset };
  }

  function getProject(ownerId: string, id: string): StudioProjectSummary | null {
    const row = db.prepare(`${PROJECT_SELECT} AND p.id = ?`).get(ownerId, id) as
      ProjectRow | undefined;
    return row ? toProject(row) : null;
  }

  function createProject(input: {
    ownerId: string;
    name: string;
    description: string;
    brief: string;
    conversationId: string;
    brandKitId: string | null;
  }): StudioProjectSummary {
    const id = generateId();
    const timestamp = now();
    db.prepare(
      `INSERT INTO studio_projects (
         id, owner_id, name, description, brief, conversation_id, brand_kit_id,
         status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    ).run(
      id,
      input.ownerId,
      input.name,
      input.description,
      input.brief,
      input.conversationId,
      input.brandKitId,
      timestamp,
      timestamp,
    );
    const created = getProject(input.ownerId, id);
    if (!created) throw new Error('The Studio project was not persisted.');
    return created;
  }

  function updateProject(
    ownerId: string,
    id: string,
    input: {
      name: string;
      description: string;
      brief: string;
      brandKitId: string | null;
      status: StudioProjectStatus;
    },
  ): StudioProjectSummary | null {
    const timestamp = now();
    const result = db
      .prepare(
        `UPDATE studio_projects
         SET name = ?, description = ?, brief = ?, brand_kit_id = ?, status = ?,
             archived_at = ?, updated_at = ?
         WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
      )
      .run(
        input.name,
        input.description,
        input.brief,
        input.brandKitId,
        input.status,
        input.status === 'archived' ? timestamp : null,
        timestamp,
        id,
        ownerId,
      );
    if (Number(result.changes) === 0) return null;
    return getProject(ownerId, id);
  }

  function deleteProject(ownerId: string, id: string): boolean {
    const timestamp = now();
    const result = db
      .prepare(
        `UPDATE studio_projects SET deleted_at = ?, updated_at = ?
         WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
      )
      .run(timestamp, timestamp, id, ownerId);
    return Number(result.changes) > 0;
  }

  function touchProject(ownerId: string, id: string): void {
    db.prepare('UPDATE studio_projects SET updated_at = ? WHERE id = ? AND owner_id = ?').run(
      now(),
      id,
      ownerId,
    );
  }

  function listBrandKits(ownerId: string): StudioBrandKit[] {
    const rows = db
      .prepare(
        `SELECT id, owner_id, name, logo_attachment_id, primary_color, secondary_color,
                heading_font, body_font, guidance, layout_preferences_json, created_at, updated_at
         FROM studio_brand_kits
         WHERE owner_id = ? AND deleted_at IS NULL
         ORDER BY updated_at DESC, id DESC`,
      )
      .all(ownerId) as unknown as BrandKitRow[];
    return rows.map(toBrandKit);
  }

  function getBrandKit(ownerId: string, id: string): StudioBrandKit | null {
    const row = db
      .prepare(
        `SELECT id, owner_id, name, logo_attachment_id, primary_color, secondary_color,
                heading_font, body_font, guidance, layout_preferences_json, created_at, updated_at
         FROM studio_brand_kits
         WHERE owner_id = ? AND id = ? AND deleted_at IS NULL`,
      )
      .get(ownerId, id) as BrandKitRow | undefined;
    return row ? toBrandKit(row) : null;
  }

  function createBrandKit(input: {
    ownerId: string;
    name: string;
    logoAttachmentId: string | null;
    primaryColor: string;
    secondaryColor: string;
    headingFont: StudioFont;
    bodyFont: StudioFont;
    guidance: string;
    layoutPreferences: { padding: number; align: 'left' | 'center' | 'right' };
  }): StudioBrandKit {
    const id = generateId();
    const timestamp = now();
    db.prepare(
      `INSERT INTO studio_brand_kits (
         id, owner_id, name, logo_attachment_id, primary_color, secondary_color,
         heading_font, body_font, guidance, layout_preferences_json, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.ownerId,
      input.name,
      input.logoAttachmentId,
      input.primaryColor,
      input.secondaryColor,
      input.headingFont,
      input.bodyFont,
      input.guidance,
      JSON.stringify(input.layoutPreferences),
      timestamp,
      timestamp,
    );
    const created = getBrandKit(input.ownerId, id);
    if (!created) throw new Error('The brand kit was not persisted.');
    return created;
  }

  function updateBrandKit(
    ownerId: string,
    id: string,
    input: {
      name: string;
      logoAttachmentId: string | null;
      primaryColor: string;
      secondaryColor: string;
      headingFont: StudioFont;
      bodyFont: StudioFont;
      guidance: string;
      layoutPreferences: { padding: number; align: 'left' | 'center' | 'right' };
    },
  ): StudioBrandKit | null {
    const result = db
      .prepare(
        `UPDATE studio_brand_kits
         SET name = ?, logo_attachment_id = ?, primary_color = ?, secondary_color = ?,
             heading_font = ?, body_font = ?, guidance = ?, layout_preferences_json = ?, updated_at = ?
         WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
      )
      .run(
        input.name,
        input.logoAttachmentId,
        input.primaryColor,
        input.secondaryColor,
        input.headingFont,
        input.bodyFont,
        input.guidance,
        JSON.stringify(input.layoutPreferences),
        now(),
        id,
        ownerId,
      );
    if (Number(result.changes) === 0) return null;
    return getBrandKit(ownerId, id);
  }

  function deleteBrandKit(ownerId: string, id: string): boolean {
    const timestamp = now();
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = db
        .prepare(
          `UPDATE studio_brand_kits SET deleted_at = ?, updated_at = ?
           WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
        )
        .run(timestamp, timestamp, id, ownerId);
      if (Number(result.changes) === 0) {
        db.exec('ROLLBACK');
        return false;
      }
      db.prepare(
        `UPDATE studio_projects SET brand_kit_id = NULL, updated_at = ?
         WHERE owner_id = ? AND brand_kit_id = ? AND deleted_at IS NULL`,
      ).run(timestamp, ownerId, id);
      db.exec('COMMIT');
      return true;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function listProjectAttachmentLinks(ownerId: string, projectId: string): ProjectAssetRow[] {
    const project = getProject(ownerId, projectId);
    if (!project) return [];
    const rows = db
      .prepare(
        `SELECT a.id AS attachment_id, a.conversation_id,
                (SELECT e.id FROM studio_exports e
                   WHERE e.owner_id = a.owner_id AND e.attachment_id = a.id
                   ORDER BY e.created_at DESC LIMIT 1) AS export_id
         FROM attachments a
         JOIN conversations c ON c.id = a.conversation_id AND c.deleted_at IS NULL
         WHERE a.owner_id = ? AND a.kind = 'image' AND a.deleted_at IS NULL
           AND (
             a.conversation_id = ?
             OR EXISTS (
               SELECT 1 FROM studio_project_assets pa
               WHERE pa.owner_id = a.owner_id AND pa.project_id = ?
                 AND pa.attachment_id = a.id
             )
           )
         ORDER BY a.created_at DESC, a.id DESC
         LIMIT 250`,
      )
      .all(ownerId, project.conversationId, projectId) as unknown as ProjectAssetRow[];
    return rows;
  }

  function linkProjectAsset(ownerId: string, projectId: string, attachmentId: string): boolean {
    const result = db
      .prepare(
        `INSERT INTO studio_project_assets (id, owner_id, project_id, attachment_id, role, created_at)
         VALUES (?, ?, ?, ?, 'source', ?)
         ON CONFLICT (project_id, attachment_id) DO NOTHING`,
      )
      .run(generateId(), ownerId, projectId, attachmentId, now());
    if (Number(result.changes) > 0) touchProject(ownerId, projectId);
    return Number(result.changes) > 0;
  }

  function unlinkProjectAsset(ownerId: string, projectId: string, attachmentId: string): boolean {
    const result = db
      .prepare(
        `DELETE FROM studio_project_assets
         WHERE owner_id = ? AND project_id = ? AND attachment_id = ?`,
      )
      .run(ownerId, projectId, attachmentId);
    if (Number(result.changes) > 0) touchProject(ownerId, projectId);
    return Number(result.changes) > 0;
  }

  function createComposition(input: {
    ownerId: string;
    projectId: string;
    name: string;
    document: StudioCanvasDocument;
    sourceAssetIds: string[];
  }): StudioComposition {
    const id = generateId();
    const timestamp = now();
    const documentJson = JSON.stringify(input.document);
    const sourceJson = JSON.stringify(input.sourceAssetIds);
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `INSERT INTO studio_compositions (
           id, owner_id, project_id, name, current_version, width, height, background_color,
           document_json, source_asset_ids_json, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.ownerId,
        input.projectId,
        input.name,
        input.document.canvas.width,
        input.document.canvas.height,
        input.document.canvas.background,
        documentJson,
        sourceJson,
        timestamp,
        timestamp,
      );
      insertVersion({
        ownerId: input.ownerId,
        compositionId: id,
        version: 1,
        document: input.document,
        sourceAssetIds: input.sourceAssetIds,
        timestamp,
      });
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    touchProject(input.ownerId, input.projectId);
    const created = getComposition(input.ownerId, id);
    if (!created) throw new Error('The composition was not persisted.');
    return created;
  }

  function insertVersion(input: {
    ownerId: string;
    compositionId: string;
    version: number;
    document: StudioCanvasDocument;
    sourceAssetIds: string[];
    timestamp: string;
  }): void {
    db.prepare(
      `INSERT INTO studio_composition_versions (
         id, owner_id, composition_id, version, width, height, background_color,
         document_json, source_asset_ids_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      generateId(),
      input.ownerId,
      input.compositionId,
      input.version,
      input.document.canvas.width,
      input.document.canvas.height,
      input.document.canvas.background,
      JSON.stringify(input.document),
      JSON.stringify(input.sourceAssetIds),
      input.timestamp,
    );
  }

  function getComposition(ownerId: string, id: string): StudioComposition | null {
    const row = db.prepare(`${COMPOSITION_SELECT} AND c.id = ?`).get(ownerId, id) as
      CompositionRow | undefined;
    return row ? toComposition(row) : null;
  }

  function listCompositions(ownerId: string, projectId: string): StudioComposition[] {
    const rows = db
      .prepare(`${COMPOSITION_SELECT} AND c.project_id = ? ORDER BY c.updated_at DESC, c.id DESC`)
      .all(ownerId, projectId) as unknown as CompositionRow[];
    return rows.map(toComposition);
  }

  function listCompositionSummaries(
    ownerId: string,
    projectId: string,
  ): StudioCompositionSummary[] {
    const rows = db
      .prepare(`${COMPOSITION_SELECT} AND c.project_id = ? ORDER BY c.updated_at DESC, c.id DESC`)
      .all(ownerId, projectId) as unknown as CompositionRow[];
    return rows.map(toCompositionSummary);
  }

  function saveCompositionVersion(input: {
    ownerId: string;
    id: string;
    name?: string;
    document: StudioCanvasDocument;
    sourceAssetIds: string[];
  }): StudioComposition | null {
    const current = getComposition(input.ownerId, input.id);
    if (!current) return null;
    const nextVersion = current.currentVersion + 1;
    const timestamp = now();
    db.exec('BEGIN IMMEDIATE');
    let transactionOpen = true;
    try {
      const result = db
        .prepare(
          `UPDATE studio_compositions
           SET name = ?, current_version = ?, width = ?, height = ?, background_color = ?,
               document_json = ?, source_asset_ids_json = ?, updated_at = ?
           WHERE id = ? AND owner_id = ? AND current_version = ? AND deleted_at IS NULL`,
        )
        .run(
          input.name ?? current.name,
          nextVersion,
          input.document.canvas.width,
          input.document.canvas.height,
          input.document.canvas.background,
          JSON.stringify(input.document),
          JSON.stringify(input.sourceAssetIds),
          timestamp,
          input.id,
          input.ownerId,
          current.currentVersion,
        );
      if (Number(result.changes) === 0) {
        throw new ConflictError('The composition changed in another session. Reload it first.');
      }
      insertVersion({
        ownerId: input.ownerId,
        compositionId: input.id,
        version: nextVersion,
        document: input.document,
        sourceAssetIds: input.sourceAssetIds,
        timestamp,
      });
      db.exec('COMMIT');
      transactionOpen = false;
    } catch (error) {
      if (transactionOpen) db.exec('ROLLBACK');
      throw error;
    }
    touchProject(input.ownerId, current.projectId);
    return getComposition(input.ownerId, input.id);
  }

  function getVersion(
    ownerId: string,
    compositionId: string,
    version: number,
  ): StudioCompositionVersion | null {
    const row = db
      .prepare(
        `SELECT id, owner_id, composition_id, version, width, height, background_color,
                document_json, source_asset_ids_json, created_at
         FROM studio_composition_versions
         WHERE owner_id = ? AND composition_id = ? AND version = ?`,
      )
      .get(ownerId, compositionId, version) as VersionRow | undefined;
    return row ? toVersion(row) : null;
  }

  function listVersions(ownerId: string, compositionId: string): StudioCompositionVersion[] {
    const rows = db
      .prepare(
        `SELECT id, owner_id, composition_id, version, width, height, background_color,
                document_json, source_asset_ids_json, created_at
         FROM studio_composition_versions
         WHERE owner_id = ? AND composition_id = ?
         ORDER BY version DESC LIMIT 100`,
      )
      .all(ownerId, compositionId) as unknown as VersionRow[];
    return rows.map(toVersion);
  }

  function restoreVersion(
    ownerId: string,
    compositionId: string,
    version: number,
  ): StudioComposition | null {
    const target = getVersion(ownerId, compositionId, version);
    if (!target) return null;
    return saveCompositionVersion({
      ownerId,
      id: compositionId,
      document: target.document,
      sourceAssetIds: target.sourceAssetIds,
    });
  }

  function deleteComposition(ownerId: string, id: string): boolean {
    const current = getComposition(ownerId, id);
    if (!current) return false;
    const result = db
      .prepare(
        `UPDATE studio_compositions SET deleted_at = ?, updated_at = ?
         WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
      )
      .run(now(), now(), id, ownerId);
    if (Number(result.changes) > 0) touchProject(ownerId, current.projectId);
    return Number(result.changes) > 0;
  }

  function createExport(input: {
    ownerId: string;
    projectId: string;
    compositionId: string;
    compositionVersion: number;
    attachmentId: string;
    format: StudioExportFormat;
    width: number;
    height: number;
    quality: number | null;
  }): StudioExport {
    const id = generateId();
    db.prepare(
      `INSERT INTO studio_exports (
         id, owner_id, project_id, composition_id, composition_version, attachment_id,
         format, width, height, quality, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.ownerId,
      input.projectId,
      input.compositionId,
      input.compositionVersion,
      input.attachmentId,
      input.format,
      input.width,
      input.height,
      input.quality,
      now(),
    );
    touchProject(input.ownerId, input.projectId);
    const row = db.prepare(`${EXPORT_SELECT} AND e.id = ?`).get(input.ownerId, id) as
      ExportRow | undefined;
    if (!row) throw new Error('The export record was not persisted.');
    return toExport(row);
  }

  function listExports(ownerId: string, compositionId: string): StudioExport[] {
    const rows = db
      .prepare(`${EXPORT_SELECT} AND e.composition_id = ? ORDER BY e.created_at DESC, e.id DESC`)
      .all(ownerId, compositionId) as unknown as ExportRow[];
    return rows.map(toExport);
  }

  function listProjectExports(ownerId: string, projectId: string): StudioExport[] {
    const rows = db
      .prepare(`${EXPORT_SELECT} AND e.project_id = ? ORDER BY e.created_at DESC, e.id DESC`)
      .all(ownerId, projectId) as unknown as ExportRow[];
    return rows.map(toExport);
  }

  function statusCounts(ownerId: string): {
    projects: number;
    archivedProjects: number;
    compositions: number;
    exports: number;
  } {
    const projects = db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN status = 'archived' THEN 1 ELSE 0 END), 0) AS archived
         FROM studio_projects WHERE owner_id = ? AND deleted_at IS NULL`,
      )
      .get(ownerId) as { total: number; archived: number };
    const compositions = db
      .prepare(
        `SELECT COUNT(*) AS count FROM studio_compositions c
         JOIN studio_projects p ON p.id = c.project_id AND p.owner_id = c.owner_id
         WHERE c.owner_id = ? AND c.deleted_at IS NULL AND p.deleted_at IS NULL`,
      )
      .get(ownerId) as { count: number };
    const exports = db
      .prepare(
        `SELECT COUNT(*) AS count FROM studio_exports e
         JOIN studio_projects p ON p.id = e.project_id AND p.owner_id = e.owner_id
         WHERE e.owner_id = ? AND p.deleted_at IS NULL`,
      )
      .get(ownerId) as { count: number };
    return {
      projects: Number(projects.total),
      archivedProjects: Number(projects.archived),
      compositions: Number(compositions.count),
      exports: Number(exports.count),
    };
  }

  return {
    listProjects,
    getProject,
    createProject,
    updateProject,
    deleteProject,
    touchProject,
    listBrandKits,
    getBrandKit,
    createBrandKit,
    updateBrandKit,
    deleteBrandKit,
    listProjectAttachmentLinks,
    linkProjectAsset,
    unlinkProjectAsset,
    createComposition,
    getComposition,
    listCompositions,
    listCompositionSummaries,
    saveCompositionVersion,
    getVersion,
    listVersions,
    restoreVersion,
    deleteComposition,
    createExport,
    listExports,
    listProjectExports,
    statusCounts,
  };
}

export type StudioRepository = ReturnType<typeof createStudioRepository>;

let singleton: StudioRepository | null = null;

export function getStudioRepository(): StudioRepository {
  singleton ??= createStudioRepository();
  return singleton;
}

export function resetStudioRepositoryForTests(): void {
  singleton = null;
}
