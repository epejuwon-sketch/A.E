/* eslint-disable @typescript-eslint/require-await -- SQLite repository methods are synchronous but expose an async contract. */
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';

import type {
  KnowledgeAuditInput,
  KnowledgeConflictRecord,
  KnowledgeConflictType,
  KnowledgeEmbeddingRecord,
  KnowledgeEntityRecord,
  KnowledgeEntityType,
  KnowledgeRecordRef,
  KnowledgeRelationshipRecord,
  KnowledgeRelationshipType,
} from './types';

interface RelationshipRow {
  id: string;
  owner_id: string;
  source_kind: KnowledgeRecordRef['kind'];
  source_id: string;
  target_kind: KnowledgeRecordRef['kind'];
  target_id: string;
  relationship_type: KnowledgeRelationshipType;
  provenance: string;
  verification_state: KnowledgeRelationshipRecord['verificationState'];
  evidence_json: string;
  created_at: string;
  updated_at: string;
}
interface EntityRow {
  id: string;
  owner_id: string;
  entity_type: KnowledgeEntityType;
  canonical_name: string;
  normalized_name: string;
  status: KnowledgeEntityRecord['status'];
  attributes_json: string;
  provenance: string;
  created_at: string;
  updated_at: string;
}
interface ConflictRow {
  id: string;
  owner_id: string;
  left_kind: KnowledgeRecordRef['kind'];
  left_id: string;
  right_kind: KnowledgeRecordRef['kind'];
  right_id: string;
  conflict_type: KnowledgeConflictType;
  subject: string;
  reason: string;
  status: KnowledgeConflictRecord['status'];
  provenance: string;
  evidence_json: string;
  created_at: string;
  updated_at: string;
}
interface EmbeddingRow {
  id: string;
  owner_id: string;
  source_kind: KnowledgeRecordRef['kind'];
  source_id: string;
  chunk_id: string | null;
  model: string;
  model_version: string;
  dimensions: number;
  vector_json: string;
  content_hash: string;
  status: KnowledgeEmbeddingRecord['status'];
  error_code: string | null;
  created_at: string;
  updated_at: string;
}
function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}
function toRelationship(row: RelationshipRow): KnowledgeRelationshipRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    source: { kind: row.source_kind, id: row.source_id },
    target: { kind: row.target_kind, id: row.target_id },
    relationshipType: row.relationship_type,
    provenance: row.provenance,
    verificationState: row.verification_state,
    evidence: parseJson<string[]>(row.evidence_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
function toConflict(row: ConflictRow): KnowledgeConflictRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    left: { kind: row.left_kind, id: row.left_id },
    right: { kind: row.right_kind, id: row.right_id },
    conflictType: row.conflict_type,
    subject: row.subject,
    reason: row.reason,
    status: row.status,
    provenance: row.provenance,
    evidence: parseJson<string[]>(row.evidence_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
function toEmbedding(row: EmbeddingRow): KnowledgeEmbeddingRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    source: { kind: row.source_kind, id: row.source_id },
    chunkId: row.chunk_id,
    model: row.model,
    modelVersion: row.model_version,
    dimensions: row.dimensions,
    vector: parseJson<number[]>(row.vector_json, []),
    contentHash: row.content_hash,
    status: row.status,
    errorCode: row.error_code,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface KnowledgeIntelligenceRepository {
  createRelationship(
    ownerId: string,
    input: {
      source: KnowledgeRecordRef;
      target: KnowledgeRecordRef;
      relationshipType: KnowledgeRelationshipType;
      provenance: string;
      verificationState: 'inferred' | 'confirmed';
      evidence: string[];
    },
  ): Promise<KnowledgeRelationshipRecord>;
  listRelationships(
    ownerId: string,
    options?: {
      source?: KnowledgeRecordRef;
      target?: KnowledgeRecordRef;
      relationshipType?: KnowledgeRelationshipType;
      limit?: number;
    },
  ): Promise<KnowledgeRelationshipRecord[]>;
  upsertEntity(
    ownerId: string,
    input: {
      entityType: KnowledgeEntityType;
      canonicalName: string;
      normalizedName: string;
      status: KnowledgeEntityRecord['status'];
      attributes: Record<string, unknown>;
      provenance: string;
    },
  ): Promise<KnowledgeEntityRecord>;
  addAlias(ownerId: string, entityId: string, alias: string, provenance: string): Promise<boolean>;
  linkEntity(
    ownerId: string,
    entityId: string,
    source: KnowledgeRecordRef,
    relationship: 'mentions' | 'about' | 'belongs_to',
    provenance: string,
  ): Promise<void>;
  listEntities(ownerId: string, query?: string, limit?: number): Promise<KnowledgeEntityRecord[]>;
  getEntity(ownerId: string, entityId: string): Promise<KnowledgeEntityRecord | null>;
  recordExists(ownerId: string, ref: KnowledgeRecordRef): Promise<boolean>;
  upsertConflict(
    ownerId: string,
    input: Omit<
      KnowledgeConflictRecord,
      'id' | 'ownerId' | 'status' | 'createdAt' | 'updatedAt'
    > & { status?: KnowledgeConflictRecord['status'] },
  ): Promise<KnowledgeConflictRecord>;
  listConflicts(
    ownerId: string,
    options?: { status?: KnowledgeConflictRecord['status']; limit?: number },
  ): Promise<KnowledgeConflictRecord[]>;
  updateConflictStatus(
    ownerId: string,
    conflictId: string,
    status: KnowledgeConflictRecord['status'],
  ): Promise<KnowledgeConflictRecord | null>;
  upsertEmbedding(
    ownerId: string,
    input: {
      source: KnowledgeRecordRef;
      chunkId: string | null;
      model: string;
      modelVersion: string;
      dimensions: number;
      vector: number[];
      contentHash: string;
      status: KnowledgeEmbeddingRecord['status'];
      errorCode?: string | null;
    },
  ): Promise<KnowledgeEmbeddingRecord>;
  listEmbeddings(
    ownerId: string,
    options?: { model?: string; status?: KnowledgeEmbeddingRecord['status']; limit?: number },
  ): Promise<KnowledgeEmbeddingRecord[]>;
  embeddingStats(
    ownerId: string,
    model: string,
  ): Promise<{ ready: number; stale: number; failed: number }>;
  markEmbeddingStale(ownerId: string, source: KnowledgeRecordRef): Promise<void>;
  recordAudit(input: KnowledgeAuditInput): Promise<string>;
}

export function createSqliteKnowledgeIntelligenceRepository(
  options: { db?: DatabaseSync; now?: () => string; generateId?: () => string } = {},
): KnowledgeIntelligenceRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => crypto.randomUUID());

  function aliasesFor(ownerId: string, entityId: string): string[] {
    return (
      db
        .prepare(
          'SELECT alias FROM knowledge_entity_aliases WHERE owner_id = ? AND entity_id = ? ORDER BY alias ASC',
        )
        .all(ownerId, entityId) as Array<{ alias: string }>
    ).map((row) => row.alias);
  }
  function linksFor(ownerId: string, entityId: string): KnowledgeRecordRef[] {
    return (
      db
        .prepare(
          'SELECT source_kind, source_id FROM knowledge_entity_links WHERE owner_id = ? AND entity_id = ? ORDER BY created_at DESC LIMIT 100',
        )
        .all(ownerId, entityId) as Array<{
        source_kind: KnowledgeRecordRef['kind'];
        source_id: string;
      }>
    ).map((row) => ({ kind: row.source_kind, id: row.source_id }));
  }
  function entityFor(row: EntityRow): KnowledgeEntityRecord {
    return {
      id: row.id,
      ownerId: row.owner_id,
      entityType: row.entity_type,
      canonicalName: row.canonical_name,
      normalizedName: row.normalized_name,
      status: row.status,
      attributes: parseJson<Record<string, unknown>>(row.attributes_json, {}),
      provenance: row.provenance,
      aliases: aliasesFor(row.owner_id, row.id),
      linkedRecords: linksFor(row.owner_id, row.id),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  return {
    async createRelationship(ownerId, input) {
      const timestamp = now();
      const existing = db
        .prepare(
          'SELECT * FROM knowledge_relationships WHERE owner_id = ? AND source_kind = ? AND source_id = ? AND target_kind = ? AND target_id = ? AND relationship_type = ?',
        )
        .get(
          ownerId,
          input.source.kind,
          input.source.id,
          input.target.kind,
          input.target.id,
          input.relationshipType,
        ) as RelationshipRow | undefined;
      if (existing) {
        db.prepare(
          'UPDATE knowledge_relationships SET provenance = ?, verification_state = ?, evidence_json = ?, updated_at = ? WHERE id = ? AND owner_id = ?',
        ).run(
          input.provenance,
          input.verificationState,
          JSON.stringify(input.evidence),
          timestamp,
          existing.id,
          ownerId,
        );
        return toRelationship(
          db
            .prepare('SELECT * FROM knowledge_relationships WHERE id = ? AND owner_id = ?')
            .get(existing.id, ownerId) as unknown as RelationshipRow,
        );
      }
      db.prepare(
        'INSERT INTO knowledge_relationships (id, owner_id, source_kind, source_id, target_kind, target_id, relationship_type, provenance, verification_state, evidence_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        generateId(),
        ownerId,
        input.source.kind,
        input.source.id,
        input.target.kind,
        input.target.id,
        input.relationshipType,
        input.provenance,
        input.verificationState,
        JSON.stringify(input.evidence),
        timestamp,
        timestamp,
      );
      return toRelationship(
        db
          .prepare(
            'SELECT * FROM knowledge_relationships WHERE owner_id = ? AND source_kind = ? AND source_id = ? AND target_kind = ? AND target_id = ? AND relationship_type = ?',
          )
          .get(
            ownerId,
            input.source.kind,
            input.source.id,
            input.target.kind,
            input.target.id,
            input.relationshipType,
          ) as unknown as RelationshipRow,
      );
    },

    async listRelationships(ownerId, options = {}) {
      const conditions = ['owner_id = ?'];
      const values: Array<string | number> = [ownerId];
      if (options.source) {
        conditions.push('source_kind = ?', 'source_id = ?');
        values.push(options.source.kind, options.source.id);
      }
      if (options.target) {
        conditions.push('target_kind = ?', 'target_id = ?');
        values.push(options.target.kind, options.target.id);
      }
      if (options.relationshipType) {
        conditions.push('relationship_type = ?');
        values.push(options.relationshipType);
      }
      values.push(Math.min(200, Math.max(1, options.limit ?? 100)));
      return (
        db
          .prepare(
            `SELECT * FROM knowledge_relationships WHERE ${conditions.join(' AND ')} ORDER BY updated_at DESC LIMIT ?`,
          )
          .all(...values) as unknown as RelationshipRow[]
      ).map(toRelationship);
    },

    async upsertEntity(ownerId, input) {
      const timestamp = now();
      const existing = db
        .prepare(
          'SELECT * FROM knowledge_entities WHERE owner_id = ? AND entity_type = ? AND normalized_name = ?',
        )
        .get(ownerId, input.entityType, input.normalizedName) as unknown as EntityRow | undefined;
      if (existing) {
        db.prepare(
          'UPDATE knowledge_entities SET canonical_name = ?, status = ?, attributes_json = ?, provenance = ?, updated_at = ? WHERE id = ? AND owner_id = ?',
        ).run(
          input.canonicalName,
          input.status,
          JSON.stringify(input.attributes),
          input.provenance,
          timestamp,
          existing.id,
          ownerId,
        );
        return entityFor(
          db
            .prepare('SELECT * FROM knowledge_entities WHERE id = ? AND owner_id = ?')
            .get(existing.id, ownerId) as unknown as EntityRow,
        );
      }
      db.prepare(
        'INSERT INTO knowledge_entities (id, owner_id, entity_type, canonical_name, normalized_name, status, attributes_json, provenance, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        generateId(),
        ownerId,
        input.entityType,
        input.canonicalName,
        input.normalizedName,
        input.status,
        JSON.stringify(input.attributes),
        input.provenance,
        timestamp,
        timestamp,
      );
      return entityFor(
        db
          .prepare(
            'SELECT * FROM knowledge_entities WHERE owner_id = ? AND entity_type = ? AND normalized_name = ?',
          )
          .get(ownerId, input.entityType, input.normalizedName) as unknown as EntityRow,
      );
    },

    async addAlias(ownerId, entityId, alias, provenance) {
      const normalized = alias.trim().toLowerCase().replace(/\s+/g, ' ').trim();
      if (!normalized) return false;
      const entity = db
        .prepare('SELECT id FROM knowledge_entities WHERE id = ? AND owner_id = ?')
        .get(entityId, ownerId) as { id: string } | undefined;
      if (!entity) return false;
      db.prepare(
        'INSERT OR IGNORE INTO knowledge_entity_aliases (id, owner_id, entity_id, alias, normalized_alias, provenance, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run(generateId(), ownerId, entityId, alias.trim(), normalized, provenance, now());
      return true;
    },

    async linkEntity(ownerId, entityId, source, relationship, provenance) {
      db.prepare(
        'INSERT OR IGNORE INTO knowledge_entity_links (id, owner_id, entity_id, source_kind, source_id, relationship, provenance, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        generateId(),
        ownerId,
        entityId,
        source.kind,
        source.id,
        relationship,
        provenance,
        now(),
      );
    },

    async listEntities(ownerId, query, limit = 50) {
      const rows = db
        .prepare('SELECT * FROM knowledge_entities WHERE owner_id = ? ORDER BY canonical_name ASC')
        .all(ownerId) as unknown as EntityRow[];
      const normalized = query?.trim().toLowerCase().replace(/\s+/g, ' ').trim() ?? '';
      const matched = normalized
        ? rows.filter(
            (row) =>
              row.normalized_name.includes(normalized) ||
              aliasesFor(ownerId, row.id).some((alias) => alias.toLowerCase().includes(normalized)),
          )
        : rows;
      return matched.slice(0, Math.min(100, Math.max(1, limit))).map(entityFor);
    },

    async getEntity(ownerId, entityId) {
      const row = db
        .prepare('SELECT * FROM knowledge_entities WHERE owner_id = ? AND id = ?')
        .get(ownerId, entityId) as unknown as EntityRow | undefined;
      return row ? entityFor(row) : null;
    },

    async recordExists(ownerId, ref) {
      if (ref.kind === 'memory' || ref.kind === 'project')
        return Boolean(
          db
            .prepare('SELECT id FROM memories WHERE id = ? AND owner_id = ? AND deleted_at IS NULL')
            .get(ref.id, ownerId),
        );
      if (ref.kind === 'document' || ref.kind === 'drive')
        return Boolean(
          db
            .prepare(
              'SELECT id FROM documents WHERE id = ? AND owner_id = ? AND deleted_at IS NULL',
            )
            .get(ref.id, ownerId),
        );
      if (ref.kind === 'conversation')
        return Boolean(
          db
            .prepare(
              'SELECT id FROM conversations WHERE id = ? AND owner_id = ? AND deleted_at IS NULL',
            )
            .get(ref.id, ownerId),
        );
      if (ref.kind === 'research')
        return Boolean(
          db
            .prepare('SELECT id FROM research_reports WHERE id = ? AND owner_id = ?')
            .get(ref.id, ownerId),
        );
      if (ref.kind === 'research_evidence')
        return Boolean(
          db
            .prepare('SELECT id FROM research_evidence WHERE id = ? AND owner_id = ?')
            .get(ref.id, ownerId),
        );
      return false;
    },

    async upsertConflict(ownerId, input) {
      const timestamp = now();
      const existing = db
        .prepare(
          'SELECT * FROM knowledge_conflicts WHERE owner_id = ? AND left_kind = ? AND left_id = ? AND right_kind = ? AND right_id = ? AND conflict_type = ?',
        )
        .get(
          ownerId,
          input.left.kind,
          input.left.id,
          input.right.kind,
          input.right.id,
          input.conflictType,
        ) as ConflictRow | undefined;
      if (existing) {
        db.prepare(
          'UPDATE knowledge_conflicts SET subject = ?, reason = ?, status = ?, provenance = ?, evidence_json = ?, updated_at = ? WHERE id = ? AND owner_id = ?',
        ).run(
          input.subject,
          input.reason,
          input.status ?? existing.status,
          input.provenance,
          JSON.stringify(input.evidence),
          timestamp,
          existing.id,
          ownerId,
        );
        return toConflict(
          db
            .prepare('SELECT * FROM knowledge_conflicts WHERE id = ? AND owner_id = ?')
            .get(existing.id, ownerId) as unknown as ConflictRow,
        );
      }
      const id = generateId();
      db.prepare(
        'INSERT INTO knowledge_conflicts (id, owner_id, left_kind, left_id, right_kind, right_id, conflict_type, subject, reason, status, provenance, evidence_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        id,
        ownerId,
        input.left.kind,
        input.left.id,
        input.right.kind,
        input.right.id,
        input.conflictType,
        input.subject,
        input.reason,
        input.status ?? 'open',
        input.provenance,
        JSON.stringify(input.evidence),
        timestamp,
        timestamp,
      );
      return toConflict(
        db
          .prepare('SELECT * FROM knowledge_conflicts WHERE id = ? AND owner_id = ?')
          .get(id, ownerId) as unknown as ConflictRow,
      );
    },

    async listConflicts(ownerId, options = {}) {
      const conditions = ['owner_id = ?'];
      const values: Array<string | number> = [ownerId];
      if (options.status) {
        conditions.push('status = ?');
        values.push(options.status);
      }
      values.push(Math.min(200, Math.max(1, options.limit ?? 100)));
      return (
        db
          .prepare(
            `SELECT * FROM knowledge_conflicts WHERE ${conditions.join(' AND ')} ORDER BY updated_at DESC LIMIT ?`,
          )
          .all(...values) as unknown as ConflictRow[]
      ).map(toConflict);
    },

    async updateConflictStatus(ownerId, conflictId, status) {
      db.prepare(
        'UPDATE knowledge_conflicts SET status = ?, updated_at = ? WHERE id = ? AND owner_id = ?',
      ).run(status, now(), conflictId, ownerId);
      const row = db
        .prepare('SELECT * FROM knowledge_conflicts WHERE id = ? AND owner_id = ?')
        .get(conflictId, ownerId) as unknown as ConflictRow | undefined;
      return row ? toConflict(row) : null;
    },

    async upsertEmbedding(ownerId, input) {
      const timestamp = now();
      const existing = db
        .prepare(
          "SELECT * FROM knowledge_embeddings WHERE owner_id = ? AND source_kind = ? AND source_id = ? AND COALESCE(chunk_id, '') = COALESCE(?, '') AND model = ?",
        )
        .get(ownerId, input.source.kind, input.source.id, input.chunkId, input.model) as
        EmbeddingRow | undefined;
      if (existing) {
        db.prepare(
          'UPDATE knowledge_embeddings SET model_version = ?, dimensions = ?, vector_json = ?, content_hash = ?, status = ?, error_code = ?, updated_at = ? WHERE id = ? AND owner_id = ?',
        ).run(
          input.modelVersion,
          input.dimensions,
          JSON.stringify(input.vector),
          input.contentHash,
          input.status,
          input.errorCode ?? null,
          timestamp,
          existing.id,
          ownerId,
        );
        return toEmbedding(
          db
            .prepare('SELECT * FROM knowledge_embeddings WHERE id = ? AND owner_id = ?')
            .get(existing.id, ownerId) as unknown as EmbeddingRow,
        );
      }
      const id = generateId();
      db.prepare(
        'INSERT INTO knowledge_embeddings (id, owner_id, source_kind, source_id, chunk_id, model, model_version, dimensions, vector_json, content_hash, status, error_code, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        id,
        ownerId,
        input.source.kind,
        input.source.id,
        input.chunkId,
        input.model,
        input.modelVersion,
        input.dimensions,
        JSON.stringify(input.vector),
        input.contentHash,
        input.status,
        input.errorCode ?? null,
        timestamp,
        timestamp,
      );
      return toEmbedding(
        db
          .prepare('SELECT * FROM knowledge_embeddings WHERE id = ? AND owner_id = ?')
          .get(id, ownerId) as unknown as EmbeddingRow,
      );
    },

    async listEmbeddings(ownerId, options = {}) {
      const conditions = ['owner_id = ?'];
      const values: Array<string | number> = [ownerId];
      if (options.model) {
        conditions.push('model = ?');
        values.push(options.model);
      }
      if (options.status) {
        conditions.push('status = ?');
        values.push(options.status);
      }
      values.push(Math.min(5_000, Math.max(1, options.limit ?? 2_000)));
      return (
        db
          .prepare(
            `SELECT * FROM knowledge_embeddings WHERE ${conditions.join(' AND ')} ORDER BY updated_at DESC LIMIT ?`,
          )
          .all(...values) as unknown as EmbeddingRow[]
      ).map(toEmbedding);
    },

    async embeddingStats(ownerId, model) {
      const rows = db
        .prepare(
          'SELECT status, COUNT(*) AS count FROM knowledge_embeddings WHERE owner_id = ? AND model = ? GROUP BY status',
        )
        .all(ownerId, model) as Array<{ status: string; count: number }>;
      const stats = { ready: 0, stale: 0, failed: 0 };
      for (const row of rows) {
        if (row.status === 'ready') stats.ready = row.count;
        if (row.status === 'stale') stats.stale = row.count;
        if (row.status === 'failed') stats.failed = row.count;
      }
      return stats;
    },

    async markEmbeddingStale(ownerId, source) {
      db.prepare(
        "UPDATE knowledge_embeddings SET status = 'stale', updated_at = ? WHERE owner_id = ? AND source_kind = ? AND source_id = ?",
      ).run(now(), ownerId, source.kind, source.id);
    },

    async recordAudit(input) {
      const id = generateId();
      const hash = createHash('sha256').update(input.query).digest('hex');
      db.prepare(
        'INSERT INTO knowledge_retrieval_audit (id, owner_id, conversation_id, request_id, query_hash, query_length, strategy, source_counts_json, result_count, context_chars, conflict_count, missing_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        id,
        input.ownerId,
        input.conversationId ?? null,
        input.requestId ?? null,
        hash,
        input.query.length,
        input.strategy,
        JSON.stringify(input.sourceCounts),
        input.resultCount,
        input.contextChars,
        input.conflictCount,
        JSON.stringify(input.missing),
        now(),
      );
      return id;
    },
  };
}

let repository: KnowledgeIntelligenceRepository | null = null;
export function getKnowledgeIntelligenceRepository(): KnowledgeIntelligenceRepository {
  repository ??= createSqliteKnowledgeIntelligenceRepository();
  return repository;
}
export function resetKnowledgeIntelligenceRepositoryForTests(): void {
  repository = null;
}
