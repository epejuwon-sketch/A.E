/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the repository contract stays Promise-based for future stores. */
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';
import { getServerEnv } from '@/lib/platform/env';
import { ValidationError } from '@/lib/platform/errors';

import { chunkDocumentSections, extractDocumentText } from './extractor';
import type {
  DocumentChunk,
  DocumentChunkIndexEntry,
  DocumentIndexingStatus,
  DocumentListResult,
  DocumentRecord,
  DocumentRepository,
  DocumentSearchResult,
  DocumentSourceType,
  IngestDocumentInput,
  IngestDocumentResult,
} from './types';

interface DocumentRow {
  id: string;
  owner_id: string;
  source_type: DocumentSourceType;
  source_id: string;
  name: string;
  mime_type: string;
  size_bytes: number | null;
  modified_at: string | null;
  content_hash: string | null;
  content_version: string | null;
  indexing_status: DocumentIndexingStatus;
  error_code: string | null;
  provenance: string;
  metadata_json: string;
  indexed_at: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

function parseJson(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function toDocument(row: DocumentRow): DocumentRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    sourceType: row.source_type,
    sourceId: row.source_id,
    name: row.name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    modifiedAt: row.modified_at,
    contentHash: row.content_hash,
    contentVersion: row.content_version,
    indexingStatus: row.indexing_status,
    errorCode: row.error_code,
    provenance: row.provenance,
    metadata: parseJson(row.metadata_json),
    indexedAt: row.indexed_at,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

interface ChunkRow {
  id: string;
  owner_id: string;
  document_id: string;
  sequence: number;
  content: string;
  content_hash: string;
  heading: string | null;
  section_path: string | null;
  char_start: number | null;
  char_end: number | null;
  metadata_json: string;
  created_at: string;
}

function toChunk(row: ChunkRow): DocumentChunk {
  return {
    id: row.id,
    ownerId: row.owner_id,
    documentId: row.document_id,
    sequence: row.sequence,
    content: row.content,
    contentHash: row.content_hash,
    heading: row.heading,
    sectionPath: row.section_path,
    charStart: row.char_start,
    charEnd: row.char_end,
    metadata: parseJson(row.metadata_json),
    createdAt: row.created_at,
  };
}

function hash(value: Uint8Array | string): string {
  return createHash('sha256').update(value).digest('hex');
}

function terms(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .split(/\s+/)
    .filter((term) => term.length >= 2)
    .slice(0, 12);
}

export interface DocumentRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

export function createSqliteDocumentRepository(
  options: DocumentRepositoryOptions = {},
): DocumentRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => crypto.randomUUID());

  function selectById(ownerId: string, id: string): DocumentRow | undefined {
    return db.prepare('SELECT * FROM documents WHERE id = ? AND owner_id = ?').get(id, ownerId) as
      DocumentRow | undefined;
  }

  function audit(
    ownerId: string,
    action: string,
    metadata: Record<string, unknown>,
    timestamp: string,
  ): void {
    db.prepare(
      `INSERT INTO memory_audit (id, owner_id, action, memory_id, metadata_json, created_at)
       VALUES (?, ?, ?, NULL, ?, ?)`,
    ).run(generateId(), ownerId, action, JSON.stringify(metadata), timestamp);
  }

  function upsert(
    input: IngestDocumentInput,
    values: {
      contentHash: string;
      indexingStatus: DocumentIndexingStatus;
      errorCode: string | null;
      indexedAt: string | null;
      timestamp: string;
    },
  ): DocumentRecord {
    const existing = db
      .prepare('SELECT * FROM documents WHERE owner_id = ? AND source_type = ? AND source_id = ?')
      .get(input.ownerId, input.sourceType, input.sourceId) as DocumentRow | undefined;
    const id = existing?.id ?? generateId();
    const provenance =
      input.provenance?.trim() ||
      `Owner-authorised ${input.sourceType} document${input.sourceId ? ` ${input.sourceId}` : ''}`;
    if (existing) {
      db.prepare(
        `UPDATE documents SET
           name = ?, mime_type = ?, size_bytes = ?, modified_at = ?, content_hash = ?,
           content_version = ?, indexing_status = ?, error_code = ?, provenance = ?,
           metadata_json = ?, indexed_at = ?, deleted_at = NULL, updated_at = ?
         WHERE id = ? AND owner_id = ?`,
      ).run(
        input.name,
        input.mimeType,
        input.bytes.length,
        input.modifiedAt ?? existing.modified_at,
        values.contentHash,
        values.contentHash,
        values.indexingStatus,
        values.errorCode,
        provenance,
        JSON.stringify(input.metadata ?? {}),
        values.indexedAt,
        values.timestamp,
        id,
        input.ownerId,
      );
    } else {
      db.prepare(
        `INSERT INTO documents (
           id, owner_id, source_type, source_id, name, mime_type, size_bytes, modified_at,
           content_hash, content_version, indexing_status, error_code, provenance,
           metadata_json, indexed_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.ownerId,
        input.sourceType,
        input.sourceId,
        input.name,
        input.mimeType,
        input.bytes.length,
        input.modifiedAt ?? null,
        values.contentHash,
        values.contentHash,
        values.indexingStatus,
        values.errorCode,
        provenance,
        JSON.stringify(input.metadata ?? {}),
        values.indexedAt,
        values.timestamp,
        values.timestamp,
      );
    }
    const row = selectById(input.ownerId, id);
    if (!row) throw new Error('Document could not be read back.');
    return toDocument(row);
  }

  return {
    async ingest(input: IngestDocumentInput): Promise<IngestDocumentResult> {
      if (!input.ownerId.trim()) throw new ValidationError('An owner is required.');
      if (!input.sourceId.trim()) throw new ValidationError('A source identifier is required.');
      if (!input.name.trim()) throw new ValidationError('A document name is required.');
      const contentHash = hash(input.bytes);
      const existing = db
        .prepare(
          `SELECT * FROM documents
           WHERE owner_id = ? AND source_type = ? AND source_id = ? AND deleted_at IS NULL`,
        )
        .get(input.ownerId, input.sourceType, input.sourceId) as DocumentRow | undefined;
      if (existing?.indexing_status === 'indexed' && existing.content_hash === contentHash) {
        return {
          document: toDocument(existing),
          status: 'duplicate',
          chunks: 0,
          detail: 'The document content has not changed; the existing index was kept.',
        };
      }

      const extracted = extractDocumentText(
        {
          name: input.name,
          mimeType: input.mimeType,
          bytes: input.bytes,
        },
        getServerEnv().DOCUMENT_MAX_BYTES,
      );
      const timestamp = now();
      const sections = extracted.ok ? chunkDocumentSections(extracted.text) : [];
      const status: DocumentIndexingStatus = extracted.ok
        ? 'indexed'
        : extracted.code === 'unsupported_format'
          ? 'unsupported'
          : 'failed';
      const errorCode = extracted.ok ? null : extracted.code;

      db.exec('BEGIN IMMEDIATE');
      try {
        const document = upsert(input, {
          contentHash,
          indexingStatus: status,
          errorCode,
          indexedAt: extracted.ok ? timestamp : null,
          timestamp,
        });
        db.prepare('DELETE FROM document_chunks WHERE owner_id = ? AND document_id = ?').run(
          input.ownerId,
          document.id,
        );
        for (const [index, section] of sections.entries()) {
          db.prepare(
            `INSERT INTO document_chunks
               (id, owner_id, document_id, sequence, content, content_hash, heading,
                section_path, char_start, char_end, metadata_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            generateId(),
            input.ownerId,
            document.id,
            index,
            section.content,
            hash(section.content),
            section.heading,
            section.sectionPath,
            section.charStart,
            section.charEnd,
            JSON.stringify(section.metadata),
            timestamp,
          );
        }
        audit(
          input.ownerId,
          extracted.ok ? 'document.indexed' : 'document.indexing_failed',
          { documentId: document.id, code: errorCode, chunks: sections.length },
          timestamp,
        );
        db.exec('COMMIT');
        return {
          document,
          status: extracted.ok ? 'indexed' : status === 'unsupported' ? 'unsupported' : 'failed',
          chunks: sections.length,
          detail: extracted.detail,
        };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    async get(ownerId, documentId) {
      const row = selectById(ownerId, documentId);
      return row ? toDocument(row) : null;
    },

    async list(ownerId, limit = 50): Promise<DocumentListResult> {
      const rows = db
        .prepare(
          `SELECT * FROM documents WHERE owner_id = ? AND deleted_at IS NULL
           ORDER BY updated_at DESC LIMIT ?`,
        )
        .all(ownerId, Math.min(200, Math.max(1, limit))) as unknown as DocumentRow[];
      return { items: rows.map(toDocument), total: rows.length };
    },

    async registerMetadata(input) {
      if (!input.ownerId.trim()) throw new ValidationError('An owner is required.');
      if (!input.sourceId.trim()) throw new ValidationError('A source identifier is required.');
      const timestamp = now();
      const existing = db
        .prepare('SELECT * FROM documents WHERE owner_id = ? AND source_type = ? AND source_id = ?')
        .get(input.ownerId, input.sourceType, input.sourceId) as DocumentRow | undefined;
      if (existing) {
        db.prepare(
          `UPDATE documents SET name = ?, mime_type = ?, size_bytes = ?, modified_at = ?,
             metadata_json = ?, provenance = ?, updated_at = ?, deleted_at = NULL
           WHERE id = ? AND owner_id = ?`,
        ).run(
          input.name,
          input.mimeType,
          input.sizeBytes ?? existing.size_bytes,
          input.modifiedAt ?? existing.modified_at,
          JSON.stringify(input.metadata ?? {}),
          input.provenance?.trim() || existing.provenance,
          timestamp,
          existing.id,
          input.ownerId,
        );
        audit(
          input.ownerId,
          'document.metadata_registered',
          { documentId: existing.id, sourceType: input.sourceType, sourceId: input.sourceId },
          timestamp,
        );
        const row = selectById(input.ownerId, existing.id);
        if (!row) throw new Error('Document metadata could not be read back.');
        return toDocument(row);
      }

      const id = generateId();
      db.prepare(
        `INSERT INTO documents (
           id, owner_id, source_type, source_id, name, mime_type, size_bytes, modified_at,
           content_hash, content_version, indexing_status, error_code, provenance,
           metadata_json, indexed_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'pending', NULL, ?, ?, NULL, ?, ?)`,
      ).run(
        id,
        input.ownerId,
        input.sourceType,
        input.sourceId,
        input.name,
        input.mimeType,
        input.sizeBytes ?? null,
        input.modifiedAt ?? null,
        input.provenance?.trim() ||
          `Owner-authorised ${input.sourceType} metadata for ${input.sourceId}`,
        JSON.stringify(input.metadata ?? {}),
        timestamp,
        timestamp,
      );
      audit(
        input.ownerId,
        'document.metadata_registered',
        { documentId: id, sourceType: input.sourceType, sourceId: input.sourceId },
        timestamp,
      );
      const row = selectById(input.ownerId, id);
      if (!row) throw new Error('Document metadata could not be read back.');
      return toDocument(row);
    },

    async search(ownerId, query, limit = 5): Promise<DocumentSearchResult[]> {
      const queryTerms = terms(query);
      if (queryTerms.length === 0) return [];
      const rows = db
        .prepare(
          `SELECT
             c.*, d.*
           FROM document_chunks c
           JOIN documents d ON d.id = c.document_id
           WHERE c.owner_id = ? AND d.owner_id = ? AND d.deleted_at IS NULL
             AND d.indexing_status = 'indexed'
           ORDER BY c.created_at DESC LIMIT 300`,
        )
        .all(ownerId, ownerId) as unknown as Array<DocumentRow & ChunkRow>;
      return rows
        .map((row) => {
          const content = row.content.toLowerCase();
          let score = 0;
          for (const term of queryTerms) if (content.includes(term)) score += 1;
          return { row, score };
        })
        .filter((entry) => entry.score > 0)
        .sort((left, right) => right.score - left.score)
        .slice(0, Math.min(20, Math.max(1, limit)))
        .map((entry) => ({
          document: toDocument(entry.row),
          chunk: toChunk(entry.row),
          score: entry.score,
        }));
    },

    async listChunks(ownerId, options = {}): Promise<DocumentChunkIndexEntry[]> {
      const limit = Math.min(1_000, Math.max(1, options.limit ?? 500));
      const rows = options.documentId
        ? (db
            .prepare(
              `SELECT c.*, d.* FROM document_chunks c
               JOIN documents d ON d.id = c.document_id
               WHERE c.owner_id = ? AND d.owner_id = ? AND c.document_id = ?
                 AND d.deleted_at IS NULL AND d.indexing_status = 'indexed'
               ORDER BY c.sequence ASC LIMIT ?`,
            )
            .all(ownerId, ownerId, options.documentId, limit) as unknown as Array<
            DocumentRow & ChunkRow
          >)
        : (db
            .prepare(
              `SELECT c.*, d.* FROM document_chunks c
               JOIN documents d ON d.id = c.document_id
               WHERE c.owner_id = ? AND d.owner_id = ?
                 AND d.deleted_at IS NULL AND d.indexing_status = 'indexed'
               ORDER BY d.updated_at DESC, c.sequence ASC LIMIT ?`,
            )
            .all(ownerId, ownerId, limit) as unknown as Array<DocumentRow & ChunkRow>);
      return rows.map((row) => ({ document: toDocument(row), chunk: toChunk(row) }));
    },

    async removeLocalIndex(ownerId, documentId) {
      const current = selectById(ownerId, documentId);
      if (!current || current.deleted_at) return false;
      const timestamp = now();
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(
          'UPDATE documents SET indexing_status = ?, deleted_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?',
        ).run('deleted', timestamp, timestamp, documentId, ownerId);
        db.prepare('DELETE FROM document_chunks WHERE owner_id = ? AND document_id = ?').run(
          ownerId,
          documentId,
        );
        audit(
          ownerId,
          'document.local_index_deleted',
          { documentId, sourceType: current.source_type, sourceId: current.source_id },
          timestamp,
        );
        db.exec('COMMIT');
        return true;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    async removeBySourceType(ownerId, sourceType) {
      const rows = db
        .prepare(
          `SELECT id, source_id FROM documents
           WHERE owner_id = ? AND source_type = ? AND deleted_at IS NULL`,
        )
        .all(ownerId, sourceType) as Array<{ id: string; source_id: string }>;
      if (rows.length === 0) return 0;
      const timestamp = now();
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const row of rows) {
          db.prepare(
            `UPDATE documents SET indexing_status = 'deleted', deleted_at = ?, updated_at = ?
             WHERE id = ? AND owner_id = ?`,
          ).run(timestamp, timestamp, row.id, ownerId);
          db.prepare('DELETE FROM document_chunks WHERE owner_id = ? AND document_id = ?').run(
            ownerId,
            row.id,
          );
          audit(
            ownerId,
            'document.local_index_deleted',
            { documentId: row.id, sourceType, sourceId: row.source_id, reason: 'source_revoked' },
            timestamp,
          );
        }
        db.exec('COMMIT');
        return rows.length;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    async describe() {
      try {
        const row = db
          .prepare('SELECT COUNT(*) AS count FROM documents WHERE deleted_at IS NULL')
          .get() as { count: number };
        return {
          state: 'ready',
          detail: `${row.count} indexed document${row.count === 1 ? '' : 's'}.`,
          documents: row.count,
        };
      } catch {
        return { state: 'error', detail: 'Document storage could not be read.', documents: 0 };
      }
    },
  };
}

let repository: DocumentRepository | null = null;

export function getDocumentRepository(): DocumentRepository {
  repository ??= createSqliteDocumentRepository();
  return repository;
}

export function resetDocumentRepositoryForTests(): void {
  repository = null;
}
