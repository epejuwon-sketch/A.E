import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';
import { getServerEnv } from '@/lib/platform/env';

import type {
  MediaAssetSummary,
  MediaListOptions,
  MediaListResult,
  MediaMetadata,
  MediaOrigin,
  MediaTechnicalMetadata,
} from './types';

interface AssetRow {
  id: string;
  conversation_id: string;
  conversation_title: string | null;
  kind: MediaAssetSummary['kind'];
  original_name: string;
  mime_type: string;
  size_bytes: number;
  metadata_json: string;
  origin: MediaOrigin;
  asset_status: MediaAssetSummary['status'];
  provider: string | null;
  model: string | null;
  prompt: string | null;
  aspect_ratio: string | null;
  parent_attachment_id: string | null;
  root_attachment_id: string;
  version: number;
  generation_job_id: string | null;
  created_at: string;
  updated_at: string;
}

interface MetadataRow {
  attachment_id: string;
  owner_id: string;
  origin: MediaOrigin;
  provider: string | null;
  model: string | null;
  prompt: string | null;
  aspect_ratio: string | null;
  parent_attachment_id: string | null;
  root_attachment_id: string;
  version: number;
  generation_job_id: string | null;
  generation_output_index: number;
  status: MediaMetadata['status'];
  metadata_json: string;
  created_at: string;
  updated_at: string;
}

export interface MultimodalRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function parseMetadata(value: string): Record<string, unknown> {
  try {
    return record(JSON.parse(value));
  } catch {
    return {};
  }
}

function toMetadata(row: MetadataRow): MediaMetadata {
  return {
    attachmentId: row.attachment_id,
    ownerId: row.owner_id,
    origin: row.origin,
    provider: row.provider,
    model: row.model,
    prompt: row.prompt,
    aspectRatio: row.aspect_ratio,
    parentAttachmentId: row.parent_attachment_id,
    rootAttachmentId: row.root_attachment_id,
    version: Number(row.version),
    generationJobId: row.generation_job_id,
    generationOutputIndex: Number(row.generation_output_index),
    status: row.status,
    metadata: parseMetadata(row.metadata_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function optionalNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 80) : null;
}

function technicalMetadata(value: string): MediaTechnicalMetadata | null {
  let metadata: Record<string, unknown>;
  try {
    metadata = parseMetadata(value);
  } catch {
    return null;
  }
  const audio = record(metadata.audio);
  const video = record(metadata.video);
  const source = Object.keys(audio).length > 0 ? audio : video;
  if (Object.keys(source).length === 0) return null;
  const duration = optionalNumber(source.durationSeconds);
  const accuracy = optionalString(source.durationAccuracy);
  return {
    format: optionalString(source.container),
    durationSeconds: duration,
    durationAccuracy:
      accuracy === 'container' ||
      accuracy === 'estimated' ||
      accuracy === 'reported' ||
      accuracy === 'unavailable'
        ? accuracy
        : duration !== null
          ? 'reported'
          : null,
    width: optionalNumber(source.width),
    height: optionalNumber(source.height),
    sampleRate: optionalNumber(source.sampleRate),
    channels: optionalNumber(source.channels),
    bitrateKbps: optionalNumber(source.bitrateKbps),
    codec: optionalString(source.codec),
  };
}

function toAsset(row: AssetRow): MediaAssetSummary {
  return {
    id: row.id,
    attachmentId: row.id,
    conversationId: row.conversation_id,
    conversationTitle: row.conversation_title,
    kind: row.kind,
    name: row.original_name,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    url: `/api/attachments/${row.id}`,
    origin: row.origin,
    status: row.asset_status,
    provider: row.provider,
    model: row.model,
    prompt: row.prompt,
    aspectRatio: row.aspect_ratio,
    parentId: row.parent_attachment_id,
    rootId: row.root_attachment_id,
    version: Number(row.version),
    generationJobId: row.generation_job_id,
    media: technicalMetadata(row.metadata_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const ASSET_SELECT = `SELECT a.id, a.conversation_id, c.title AS conversation_title, a.kind,
  a.original_name, a.mime_type, a.size_bytes, a.metadata_json,
  COALESCE(m.origin, 'upload') AS origin,
  COALESCE(m.status, 'ready') AS asset_status,
  m.provider, m.model, m.prompt, m.aspect_ratio, m.parent_attachment_id,
  COALESCE(m.root_attachment_id, a.id) AS root_attachment_id,
  COALESCE(m.version, 1) AS version, m.generation_job_id,
  a.created_at, a.updated_at
  FROM attachments a
  JOIN conversations c ON c.id = a.conversation_id AND c.deleted_at IS NULL
  LEFT JOIN multimodal_asset_metadata m
    ON m.attachment_id = a.id AND m.owner_id = a.owner_id
  WHERE a.owner_id = ? AND a.deleted_at IS NULL`;

function escapeLike(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

export function createMultimodalRepository(options: MultimodalRepositoryOptions = {}) {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());

  function list(ownerId: string, optionsValue: MediaListOptions = {}): MediaListResult {
    const limit = Math.max(
      1,
      Math.min(100, optionsValue.limit ?? getServerEnv().A_E_MEDIA_PAGE_SIZE),
    );
    const offset = Math.max(0, optionsValue.offset ?? 0);
    const filters: string[] = [];
    const params: Array<string | number> = [ownerId];
    if (optionsValue.kind) {
      filters.push('a.kind = ?');
      params.push(optionsValue.kind);
    }
    if (optionsValue.origin) {
      filters.push("COALESCE(m.origin, 'upload') = ?");
      params.push(optionsValue.origin);
    }
    const query = optionsValue.query?.trim().slice(0, 120);
    if (query) {
      filters.push("a.original_name LIKE ? ESCAPE '\\'");
      params.push(`%${escapeLike(query)}%`);
    }
    const where = filters.length > 0 ? ` AND ${filters.join(' AND ')}` : '';
    const rows = db
      .prepare(`${ASSET_SELECT}${where} ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as unknown as AssetRow[];
    const count = db
      .prepare(
        `SELECT COUNT(*) AS count FROM attachments a
         JOIN conversations c ON c.id = a.conversation_id AND c.deleted_at IS NULL
         LEFT JOIN multimodal_asset_metadata m
           ON m.attachment_id = a.id AND m.owner_id = a.owner_id
         WHERE a.owner_id = ? AND a.deleted_at IS NULL${where}`,
      )
      .get(...params) as { count: number };
    return { items: rows.map(toAsset), total: Number(count.count), limit, offset };
  }

  function getAsset(ownerId: string, attachmentId: string): MediaAssetSummary | null {
    const row = db.prepare(`${ASSET_SELECT} AND a.id = ?`).get(ownerId, attachmentId) as
      AssetRow | undefined;
    return row ? toAsset(row) : null;
  }

  function getMetadata(ownerId: string, attachmentId: string): MediaMetadata | null {
    const row = db
      .prepare(
        `SELECT attachment_id, owner_id, origin, provider, model, prompt, aspect_ratio,
                parent_attachment_id, root_attachment_id, version, generation_job_id,
                generation_output_index, status, metadata_json, created_at, updated_at
         FROM multimodal_asset_metadata WHERE owner_id = ? AND attachment_id = ?`,
      )
      .get(ownerId, attachmentId) as MetadataRow | undefined;
    return row ? toMetadata(row) : null;
  }

  function createMetadata(input: {
    attachmentId: string;
    ownerId: string;
    origin: MediaOrigin;
    provider: string | null;
    model: string | null;
    prompt: string | null;
    aspectRatio: string | null;
    parentAttachmentId: string | null;
    rootAttachmentId: string;
    version: number;
    generationJobId: string | null;
    generationOutputIndex: number;
    metadata: Record<string, unknown>;
  }): MediaMetadata {
    const timestamp = now();
    db.prepare(
      `INSERT INTO multimodal_asset_metadata (
         attachment_id, owner_id, origin, provider, model, prompt, aspect_ratio,
         parent_attachment_id, root_attachment_id, version, generation_job_id,
         generation_output_index, status, metadata_json, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?, ?)`,
    ).run(
      input.attachmentId,
      input.ownerId,
      input.origin,
      input.provider,
      input.model,
      input.prompt,
      input.aspectRatio,
      input.parentAttachmentId,
      input.rootAttachmentId,
      input.version,
      input.generationJobId,
      input.generationOutputIndex,
      JSON.stringify(input.metadata),
      timestamp,
      timestamp,
    );
    const created = getMetadata(input.ownerId, input.attachmentId);
    if (!created) throw new Error('The multimodal asset metadata was not persisted.');
    return created;
  }

  function findByGenerationJob(ownerId: string, generationJobId: string): MediaAssetSummary[] {
    const rows = db
      .prepare(
        `${ASSET_SELECT} AND m.generation_job_id = ?
         ORDER BY m.generation_output_index ASC`,
      )
      .all(ownerId, generationJobId) as unknown as AssetRow[];
    return rows.map(toAsset);
  }

  function counts(ownerId: string): {
    total: number;
    images: number;
    audio: number;
    videos: number;
    documents: number;
    models: number;
  } {
    const rows = db
      .prepare(
        `SELECT a.kind, COUNT(*) AS count FROM attachments a
         JOIN conversations c ON c.id = a.conversation_id AND c.deleted_at IS NULL
         WHERE a.owner_id = ? AND a.deleted_at IS NULL GROUP BY a.kind`,
      )
      .all(ownerId) as Array<{ kind: string; count: number }>;
    const result = { total: 0, images: 0, audio: 0, videos: 0, documents: 0, models: 0 };
    for (const row of rows) {
      const count = Number(row.count);
      result.total += count;
      if (row.kind === 'image') result.images = count;
      else if (row.kind === 'audio') result.audio = count;
      else if (row.kind === 'video') result.videos = count;
      else if (row.kind === 'document') result.documents = count;
      else if (row.kind === 'model') result.models = count;
    }
    return result;
  }

  return { list, getAsset, getMetadata, createMetadata, findByGenerationJob, counts };
}

export type MultimodalRepository = ReturnType<typeof createMultimodalRepository>;

let singleton: MultimodalRepository | null = null;

export function getMultimodalRepository(): MultimodalRepository {
  singleton ??= createMultimodalRepository();
  return singleton;
}

export function resetMultimodalRepositoryForTests(): void {
  singleton = null;
}
