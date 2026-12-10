/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the repository contract stays Promise-based for future stores. */
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';
import { ValidationError } from '@/lib/platform/errors';

import type {
  MemoryAuditRecord,
  MemoryCategory,
  MemoryConflict,
  MemoryDetailCategory,
  MemoryListResult,
  MemoryQuery,
  MemoryRecord,
  MemoryRepository,
  MemoryRevision,
  MemoryStorageStatus,
  MemoryRetrievalOptions,
  MemoryRetrievalResult,
  SupersedeMemoryInput,
  UpdateMemoryInput,
} from './types';
import { MEMORY_CATEGORIES, MEMORY_DETAIL_CATEGORIES } from './types';

const MAX_CONTENT = 4_000;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const DEFAULT_RETRIEVAL_LIMIT = 8;
const DEFAULT_RETRIEVAL_CHARS = 6_000;

interface MemoryRow {
  id: string;
  owner_id: string;
  category: MemoryCategory;
  category_detail: MemoryDetailCategory | null;
  title: string | null;
  content: string;
  attributes_json: string;
  source_type: MemoryRecord['sourceType'];
  source_id: string | null;
  source_conversation_id: string | null;
  source_message_id: string | null;
  provenance: string;
  confidence: number;
  importance: number;
  source_reliability: number;
  revision_number: number;
  verification_state: MemoryRecord['verificationState'];
  approval_state: MemoryRecord['approvalState'];
  retention: MemoryRecord['retention'];
  expires_at: string | null;
  last_retrieved_at: string | null;
  archived_at: string | null;
  superseded_by: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

function parseAttributes(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function toRecord(row: MemoryRow): MemoryRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    category: row.category,
    categoryDetail: row.category_detail,
    title: row.title ?? row.content.slice(0, 80),
    content: row.content,
    attributes: parseAttributes(row.attributes_json),
    sourceType: row.source_type,
    sourceId: row.source_id,
    sourceConversationId: row.source_conversation_id,
    sourceMessageId: row.source_message_id,
    provenance: row.provenance,
    confidence: row.confidence,
    importance: row.importance,
    sourceReliability: row.source_reliability,
    revisionNumber: row.revision_number,
    verificationState: row.verification_state,
    approvalState: row.approval_state,
    retention: row.retention,
    expiresAt: row.expires_at,
    lastRetrievedAt: row.last_retrieved_at,
    archivedAt: row.archived_at,
    supersededBy: row.superseded_by,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalise(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .trim();
}

function terms(query: string): string[] {
  return normalise(query)
    .split(' ')
    .filter((term) => term.length >= 2)
    .slice(0, 12);
}

function validateCategory(category: string): asserts category is MemoryCategory {
  if (!MEMORY_CATEGORIES.includes(category as MemoryCategory)) {
    throw new ValidationError('Unknown memory category.');
  }
}

function validateDetail(
  category: string | null | undefined,
): asserts category is MemoryDetailCategory | null | undefined {
  if (
    category !== null &&
    category !== undefined &&
    !MEMORY_DETAIL_CATEGORIES.includes(category as MemoryDetailCategory)
  ) {
    throw new ValidationError('Unknown memory detail category.');
  }
}

function validateUnit(value: number | undefined, label: string): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new ValidationError(`${label} must be between 0 and 1.`);
  }
  return value;
}

function normaliseTitle(value: string | undefined, content: string): string {
  const title = (value ?? content).trim().replace(/\s+/g, ' ');
  if (title.length === 0) throw new ValidationError('A memory title cannot be empty.');
  return title.slice(0, 120);
}

function validateContent(content: string): string {
  const trimmed = content.trim();
  if (trimmed.length === 0) throw new ValidationError('A memory cannot be empty.');
  if (trimmed.length > MAX_CONTENT) {
    throw new ValidationError(`Memories are limited to ${MAX_CONTENT} characters.`);
  }
  return trimmed;
}

function clampConfidence(value: number | undefined): number {
  if (value === undefined) return 0.5;
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new ValidationError('Confidence must be between 0 and 1.');
  }
  return value;
}

function score(record: MemoryRecord, query: string, now: string): number {
  const content = normalise(record.content);
  const attributes = normalise(JSON.stringify(record.attributes));
  const provenance = normalise(record.provenance);
  const phrase = normalise(query);
  let value = 0;
  if (phrase.length > 1) {
    if (content.includes(phrase)) value += 8;
    for (const term of terms(query)) {
      if (content.includes(term)) value += 4;
      if (attributes.includes(term)) value += 3;
      if (provenance.includes(term)) value += 1;
    }
  }
  if (value === 0) return 0;
  value += record.confidence * 2;
  value += record.importance * 3;
  value += record.sourceReliability * 1.5;
  if (record.verificationState === 'explicit' || record.verificationState === 'corrected') {
    value += 1;
  }
  if (record.categoryDetail === 'technical_architecture') value += 1.2;
  if (record.categoryDetail === 'important_constraint') value += 1.4;
  if (record.categoryDetail === 'active_project') value += 1.6;
  if (record.category === 'instruction') value += 2;
  if (record.category === 'constraint') value += 1.8;
  if (record.category === 'preference') value += 1.4;
  if (record.category === 'decision') value += 1.2;
  const ageDays = Math.max(
    0,
    (Date.parse(now) - Date.parse(record.updatedAt)) / (24 * 60 * 60 * 1000),
  );
  return value + Math.max(0, 2 - ageDays / 90);
}

function conflictFor(left: MemoryRecord, right: MemoryRecord): MemoryConflict | null {
  if (normalise(left.content) === normalise(right.content)) {
    return { left, right, reason: 'duplicate_content' };
  }
  const leftKey = typeof left.attributes.key === 'string' ? left.attributes.key : null;
  const rightKey = typeof right.attributes.key === 'string' ? right.attributes.key : null;
  const leftValue = typeof left.attributes.value === 'string' ? left.attributes.value : null;
  const rightValue = typeof right.attributes.value === 'string' ? right.attributes.value : null;
  if (leftKey && leftKey === rightKey && leftValue && rightValue) {
    if (normalise(leftValue) !== normalise(rightValue)) {
      return { left, right, reason: 'competing_value' };
    }
  }
  return null;
}

export interface MemoryRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

export function createSqliteMemoryRepository(
  options: MemoryRepositoryOptions = {},
): MemoryRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => crypto.randomUUID());

  function selectById(ownerId: string, memoryId: string): MemoryRow | undefined {
    return db
      .prepare('SELECT * FROM memories WHERE id = ? AND owner_id = ?')
      .get(memoryId, ownerId) as MemoryRow | undefined;
  }

  function audit(
    ownerId: string,
    action: string,
    memoryId: string | null,
    metadata: Record<string, unknown>,
    timestamp: string,
  ): void {
    db.prepare(
      `INSERT INTO memory_audit (id, owner_id, action, memory_id, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(generateId(), ownerId, action, memoryId, JSON.stringify(metadata), timestamp);
  }

  function revision(
    ownerId: string,
    memoryId: string,
    content: string,
    attributes: Record<string, unknown>,
    reason: string,
    timestamp: string,
  ): void {
    const row = db
      .prepare(
        'SELECT COALESCE(MAX(revision), 0) + 1 AS next FROM memory_revisions WHERE memory_id = ?',
      )
      .get(memoryId) as { next: number };
    db.prepare(
      `INSERT INTO memory_revisions
         (id, memory_id, owner_id, revision, content, attributes_json, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      generateId(),
      memoryId,
      ownerId,
      row.next,
      content,
      JSON.stringify(attributes),
      reason,
      timestamp,
    );
  }

  function insert(input: {
    ownerId: string;
    category: MemoryCategory;
    categoryDetail: MemoryDetailCategory | null;
    title: string;
    content: string;
    attributes: Record<string, unknown>;
    sourceType: MemoryRecord['sourceType'];
    sourceId: string | null;
    sourceConversationId: string | null;
    sourceMessageId: string | null;
    provenance: string;
    confidence: number;
    importance: number;
    sourceReliability: number;
    verificationState: MemoryRecord['verificationState'];
    approvalState: MemoryRecord['approvalState'];
    retention: MemoryRecord['retention'];
    expiresAt: string | null;
  }): MemoryRecord {
    const id = generateId();
    const timestamp = now();
    db.prepare(
      `INSERT INTO memories (
         id, owner_id, category, category_detail, title, content, attributes_json, source_type, source_id,
         source_conversation_id, source_message_id, provenance, confidence, importance,
         source_reliability, revision_number, verification_state, approval_state, retention,
         expires_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.ownerId,
      input.category,
      input.categoryDetail,
      input.title,
      input.content,
      JSON.stringify(input.attributes),
      input.sourceType,
      input.sourceId,
      input.sourceConversationId,
      input.sourceMessageId,
      input.provenance,
      input.confidence,
      input.importance,
      input.sourceReliability,
      input.verificationState,
      input.approvalState,
      input.retention,
      input.expiresAt,
      timestamp,
      timestamp,
    );
    revision(input.ownerId, id, input.content, input.attributes, 'created', timestamp);
    audit(input.ownerId, 'memory.created', id, { category: input.category }, timestamp);
    const row = selectById(input.ownerId, id);
    if (!row) throw new Error('Memory insert could not be read back.');
    return toRecord(row);
  }

  function listRows(ownerId: string, query: MemoryQuery = {}): MemoryRecord[] {
    const conditions = ['owner_id = ?'];
    const parameters: Array<string | number> = [ownerId];
    if (!query.includeDeleted) conditions.push('deleted_at IS NULL');
    if (!query.includeArchived) conditions.push('archived_at IS NULL');
    if (query.status) {
      conditions.push('approval_state = ?');
      parameters.push(query.status);
    } else if (!query.includePending) {
      conditions.push("approval_state = 'approved'");
    }
    if (query.categoryDetail) {
      conditions.push('category_detail = ?');
      parameters.push(query.categoryDetail);
    }
    if (query.categories && query.categories.length > 0) {
      conditions.push(`category IN (${query.categories.map(() => '?').join(', ')})`);
      parameters.push(...query.categories);
    }
    const rows = db
      .prepare(
        `SELECT * FROM memories WHERE ${conditions.join(' AND ')}
         ORDER BY updated_at DESC LIMIT 500`,
      )
      .all(...parameters) as unknown as MemoryRow[];
    const records = rows.map(toRecord);
    const project = query.project?.trim().toLowerCase();
    const filtered = project
      ? records.filter((record) => {
          const recordProject =
            typeof record.attributes.project === 'string'
              ? record.attributes.project.toLowerCase()
              : '';
          return recordProject === project || normalise(record.content).includes(project);
        })
      : records;
    const queryText = query.query?.trim() ?? '';
    return queryText
      ? filtered
          .map((record) => ({ record, score: score(record, queryText, now()) }))
          .filter((entry) => entry.score > 0)
          .sort((left, right) => right.score - left.score)
          .map((entry) => entry.record)
      : filtered;
  }

  function result(records: MemoryRecord[], query: MemoryQuery, total: number): MemoryListResult {
    const offset = Math.max(0, query.offset ?? 0);
    const limit = Math.min(MAX_LIMIT, Math.max(1, query.limit ?? DEFAULT_LIMIT));
    return {
      items: records.slice(offset, offset + limit),
      total,
      query: query.query?.trim() ?? '',
      categories: query.categories ?? [],
    };
  }

  return {
    async describe(): Promise<MemoryStorageStatus> {
      try {
        const row = db.prepare('SELECT COUNT(*) AS count FROM memories').get() as { count: number };
        return {
          state: 'ready',
          detail: `${row.count} retained memory record${row.count === 1 ? '' : 's'}.`,
          driver: 'sqlite',
          recordCount: row.count,
        };
      } catch {
        return { state: 'error', detail: 'Memory storage could not be read.', driver: 'none' };
      }
    },

    async create(ownerId, input): Promise<{ memory: MemoryRecord; deduplicated: boolean }> {
      validateCategory(input.category);
      const content = validateContent(input.content);
      const existing = listRows(ownerId, { includePending: true }).find(
        (record) =>
          !record.supersededBy &&
          !record.deletedAt &&
          normalise(record.content) === normalise(content),
      );
      if (existing) return { memory: existing, deduplicated: true };
      db.exec('BEGIN IMMEDIATE');
      try {
        const memory = insert({
          ownerId,
          category: input.category,
          categoryDetail: input.categoryDetail ?? null,
          title: normaliseTitle(input.title, content),
          content,
          attributes: input.attributes ?? {},
          sourceType: input.sourceType ?? 'manual',
          sourceId: input.sourceId ?? null,
          sourceConversationId: input.sourceConversationId ?? null,
          sourceMessageId: input.sourceMessageId ?? null,
          provenance: input.provenance.trim() || 'Owner-provided memory',
          confidence: clampConfidence(input.confidence),
          importance: validateUnit(input.importance, 'Importance') ?? 0.5,
          sourceReliability: validateUnit(input.sourceReliability, 'Source reliability') ?? 0.5,
          verificationState: input.verificationState ?? 'explicit',
          approvalState: input.approvalState ?? 'approved',
          retention: input.retention ?? 'durable',
          expiresAt: input.expiresAt ?? null,
        });
        db.exec('COMMIT');
        return { memory, deduplicated: false };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    async get(ownerId, memoryId) {
      const row = selectById(ownerId, memoryId);
      return row ? toRecord(row) : null;
    },

    async list(ownerId, query = {}) {
      const records = listRows(ownerId, query);
      return result(records, query, records.length);
    },

    async search(ownerId, query, options = {}) {
      const records = listRows(ownerId, { ...options, query });
      return result(records, { ...options, query }, records.length);
    },

    async update(ownerId, memoryId, input: UpdateMemoryInput) {
      const current = selectById(ownerId, memoryId);
      if (!current || current.deleted_at) return null;
      if (input.category) validateCategory(input.category);
      validateDetail(input.categoryDetail);
      const content =
        input.content === undefined ? current.content : validateContent(input.content);
      const attributes =
        input.attributes === undefined
          ? parseAttributes(current.attributes_json)
          : input.attributes;
      const timestamp = now();
      const archivedAt =
        input.archived === undefined ? current.archived_at : input.archived ? timestamp : null;
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(
          `UPDATE memories SET
             category = ?, category_detail = ?, title = ?, content = ?, attributes_json = ?,
             confidence = ?, importance = ?, source_reliability = ?, revision_number = ?,
             verification_state = ?, approval_state = ?, retention = ?, expires_at = ?,
             archived_at = ?, updated_at = ?
           WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
        ).run(
          input.category ?? current.category,
          input.categoryDetail === undefined ? current.category_detail : input.categoryDetail,
          input.title === undefined
            ? (current.title ?? current.content.slice(0, 80))
            : normaliseTitle(input.title, content),
          content,
          JSON.stringify(attributes),
          input.confidence === undefined ? current.confidence : clampConfidence(input.confidence),
          input.importance === undefined
            ? current.importance
            : (validateUnit(input.importance, 'Importance') ?? current.importance),
          input.sourceReliability === undefined
            ? current.source_reliability
            : (validateUnit(input.sourceReliability, 'Source reliability') ??
                current.source_reliability),
          current.revision_number + 1,
          input.verificationState ??
            (input.content !== undefined ? 'corrected' : current.verification_state),
          input.approvalState ?? current.approval_state,
          input.retention ?? current.retention,
          input.expiresAt === undefined ? current.expires_at : input.expiresAt,
          archivedAt,
          timestamp,
          memoryId,
          ownerId,
        );
        revision(
          ownerId,
          memoryId,
          content,
          attributes,
          input.reason?.trim() || 'owner update',
          timestamp,
        );
        audit(
          ownerId,
          input.archived === undefined
            ? 'memory.updated'
            : input.archived
              ? 'memory.archived'
              : 'memory.unarchived',
          memoryId,
          { fields: Object.keys(input) },
          timestamp,
        );
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      const row = selectById(ownerId, memoryId);
      return row ? toRecord(row) : null;
    },

    async supersede(ownerId, memoryId, input: SupersedeMemoryInput) {
      const current = selectById(ownerId, memoryId);
      if (!current || current.deleted_at || current.superseded_by) return null;
      validateCategory(input.category);
      const content = validateContent(input.content);
      const timestamp = now();
      db.exec('BEGIN IMMEDIATE');
      try {
        const replacement = insert({
          ownerId,
          category: input.category,
          categoryDetail: input.categoryDetail ?? null,
          title: normaliseTitle(input.title, content),
          content,
          attributes: { ...parseAttributes(current.attributes_json), ...(input.attributes ?? {}) },
          sourceType: input.sourceType ?? current.source_type,
          sourceId: input.sourceId ?? current.source_id,
          sourceConversationId: input.sourceConversationId ?? current.source_conversation_id,
          sourceMessageId: input.sourceMessageId ?? current.source_message_id,
          provenance: input.provenance.trim() || current.provenance,
          confidence: clampConfidence(input.confidence),
          importance: validateUnit(input.importance, 'Importance') ?? 0.5,
          sourceReliability: validateUnit(input.sourceReliability, 'Source reliability') ?? 0.5,
          verificationState: input.verificationState ?? 'explicit',
          approvalState: input.approvalState ?? 'approved',
          retention: input.retention ?? current.retention,
          expiresAt: input.expiresAt ?? null,
        });
        db.prepare(
          'UPDATE memories SET superseded_by = ?, updated_at = ? WHERE id = ? AND owner_id = ?',
        ).run(replacement.id, timestamp, memoryId, ownerId);
        revision(
          ownerId,
          memoryId,
          current.content,
          parseAttributes(current.attributes_json),
          `superseded by ${replacement.id}: ${input.reason}`,
          timestamp,
        );
        audit(ownerId, 'memory.superseded', memoryId, { replacementId: replacement.id }, timestamp);
        db.exec('COMMIT');
        const previousRow = selectById(ownerId, memoryId);
        if (!previousRow) throw new Error('Superseded memory could not be read back.');
        return { previous: toRecord(previousRow), replacement };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    async remove(ownerId, memoryId) {
      const current = selectById(ownerId, memoryId);
      if (!current || current.deleted_at) return false;
      const timestamp = now();
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(
          'UPDATE memories SET deleted_at = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND deleted_at IS NULL',
        ).run(timestamp, timestamp, memoryId, ownerId);
        audit(ownerId, 'memory.deleted', memoryId, {}, timestamp);
        db.exec('COMMIT');
        return true;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    async retrieve(
      ownerId,
      query,
      options: MemoryRetrievalOptions = {},
    ): Promise<MemoryRetrievalResult> {
      const maxChars = Math.max(500, options.maxChars ?? DEFAULT_RETRIEVAL_CHARS);
      const limit = Math.min(20, Math.max(1, options.limit ?? DEFAULT_RETRIEVAL_LIMIT));
      const timestamp = now();
      const records = listRows(ownerId, {
        query,
        categories: options.categories,
        project: options.project,
        includePending: false,
      }).filter(
        (record) =>
          !record.supersededBy &&
          !record.archivedAt &&
          (!record.expiresAt || record.expiresAt > timestamp) &&
          record.approvalState === 'approved',
      );
      const selected: MemoryRecord[] = [];
      const seen = new Set<string>();
      let characters = 0;
      for (const record of records) {
        const key = normalise(record.content);
        if (seen.has(key)) continue;
        if (selected.length >= limit) break;
        if (characters + record.content.length > maxChars && selected.length > 0) break;
        selected.push(record);
        seen.add(key);
        characters += record.content.length;
      }
      if (selected.length > 0) {
        const mark = db.prepare(
          'UPDATE memories SET last_retrieved_at = ? WHERE id = ? AND owner_id = ? AND deleted_at IS NULL',
        );
        for (const record of selected) {
          mark.run(timestamp, record.id, ownerId);
          record.lastRetrievedAt = timestamp;
        }
      }
      const conflicts: MemoryConflict[] = [];
      for (let left = 0; left < selected.length; left += 1) {
        for (let right = left + 1; right < selected.length; right += 1) {
          const conflict = conflictFor(selected[left]!, selected[right]!);
          if (conflict) conflicts.push(conflict);
        }
      }
      return { records: selected, conflicts, query: query.trim(), totalMatched: records.length };
    },

    async revisions(ownerId, memoryId): Promise<MemoryRevision[]> {
      const rows = db
        .prepare(
          'SELECT * FROM memory_revisions WHERE owner_id = ? AND memory_id = ? ORDER BY revision ASC',
        )
        .all(ownerId, memoryId) as Array<{
        id: string;
        memory_id: string;
        owner_id: string;
        revision: number;
        content: string;
        attributes_json: string;
        reason: string;
        created_at: string;
      }>;
      return rows.map((row) => ({
        id: row.id,
        memoryId: row.memory_id,
        ownerId: row.owner_id,
        revision: row.revision,
        content: row.content,
        attributes: parseAttributes(row.attributes_json),
        reason: row.reason,
        createdAt: row.created_at,
      }));
    },

    async audit(ownerId, limit = 50): Promise<MemoryAuditRecord[]> {
      const rows = db
        .prepare('SELECT * FROM memory_audit WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?')
        .all(ownerId, Math.min(200, Math.max(1, limit))) as Array<{
        id: string;
        owner_id: string;
        action: string;
        memory_id: string | null;
        metadata_json: string;
        created_at: string;
      }>;
      return rows.map((row) => ({
        id: row.id,
        ownerId: row.owner_id,
        action: row.action,
        memoryId: row.memory_id,
        metadata: parseAttributes(row.metadata_json),
        createdAt: row.created_at,
      }));
    },

    async expireDue(ownerId, at = now()): Promise<number> {
      const due = db
        .prepare(
          `SELECT id FROM memories
           WHERE owner_id = ? AND approval_state = 'approved' AND archived_at IS NULL
             AND deleted_at IS NULL AND expires_at IS NOT NULL AND expires_at <= ?`,
        )
        .all(ownerId, at) as Array<{ id: string }>;
      if (due.length === 0) return 0;
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const row of due) {
          db.prepare(
            'UPDATE memories SET archived_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?',
          ).run(at, at, row.id, ownerId);
          audit(ownerId, 'memory.expired', row.id, {}, at);
        }
        db.exec('COMMIT');
        return due.length;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    async findConflicts(ownerId, memoryId): Promise<MemoryConflict[]> {
      const current = selectById(ownerId, memoryId);
      if (!current || current.deleted_at) return [];
      const record = toRecord(current);
      return listRows(ownerId, { includePending: false })
        .filter((candidate) => candidate.id !== memoryId && !candidate.supersededBy)
        .map((candidate) => conflictFor(record, candidate))
        .filter((conflict): conflict is MemoryConflict => conflict !== null);
    },
  };
}

let repository: MemoryRepository | null = null;

export function getMemoryRepository(): MemoryRepository {
  repository ??= createSqliteMemoryRepository();
  return repository;
}

export function resetMemoryRepositoryForTests(): void {
  repository = null;
}
