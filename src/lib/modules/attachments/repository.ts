/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the repository contract stays Promise-based. */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';
import { getServerEnv } from '@/lib/platform/env';
import { AuthorizationError, NotFoundError, ValidationError } from '@/lib/platform/errors';

import type {
  AttachmentCleanupReport,
  AttachmentContent,
  AttachmentConversationRemoval,
  AttachmentKind,
  AttachmentProviderPart,
  AttachmentRecord,
  AttachmentStatus,
  AttachmentSummary,
  CreateAttachmentInput,
} from './types';
import { validateAttachment } from './validate';

interface AttachmentRow {
  id: string;
  owner_id: string;
  conversation_id: string;
  message_id: string | null;
  kind: AttachmentKind;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  storage_name: string;
  status: AttachmentStatus;
  extraction_state: AttachmentRecord['extractionState'];
  extracted_text: string | null;
  metadata_json: string;
  error_code: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface AttachmentRepositoryOptions {
  db?: DatabaseSync;
  root?: string;
  now?: () => string;
  generateId?: () => string;
}

function rowToRecord(row: AttachmentRow): AttachmentRecord {
  let metadata: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(row.metadata_json);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      metadata = parsed as Record<string, unknown>;
    }
  } catch {
    metadata = {};
  }
  return {
    id: row.id,
    ownerId: row.owner_id,
    conversationId: row.conversation_id,
    messageId: row.message_id,
    kind: row.kind,
    name: row.original_name,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    sha256: row.sha256,
    storageName: row.storage_name,
    status: row.status,
    extractionState: row.extraction_state,
    extractedText: row.extracted_text,
    metadata,
    errorCode: row.error_code,
    url: `/api/attachments/${row.id}`,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function summary(record: AttachmentRecord): AttachmentSummary {
  return {
    id: record.id,
    kind: record.kind,
    name: record.name,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
    sha256: record.sha256,
    status: record.status,
    extractionState: record.extractionState,
    url: record.url,
    createdAt: record.createdAt,
  };
}

export function createAttachmentRepository(options: AttachmentRepositoryOptions = {}) {
  const db = options.db ?? getDatabase();
  const root = path.resolve(options.root ?? getServerEnv().A_E_ATTACHMENTS_ROOT);
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => randomUUID());

  function ownerDirectory(ownerId: string): string {
    return path.join(root, createHash('sha256').update(ownerId).digest('hex').slice(0, 16));
  }

  function filePath(record: Pick<AttachmentRecord, 'ownerId' | 'storageName'>): string {
    const resolved = path.resolve(ownerDirectory(record.ownerId), record.storageName);
    if (!resolved.startsWith(`${ownerDirectory(record.ownerId)}${path.sep}`)) {
      throw new ValidationError('The attachment path is not safe.');
    }
    return resolved;
  }

  interface CleanupRow {
    id: string;
    owner_id: string;
    attachment_id: string;
    storage_name: string;
    state: 'pending' | 'completed' | 'failed';
    attempts: number;
  }

  function queueRemoval(
    ownerId: string,
    attachmentId: string,
    storageName: string,
    reason: string,
    timestamp: string,
  ): void {
    db.prepare(
      `INSERT INTO attachment_cleanup_queue
         (id, owner_id, attachment_id, storage_name, reason, state, attempts, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?)
       ON CONFLICT (owner_id, attachment_id) DO UPDATE SET
         storage_name = excluded.storage_name,
         reason = excluded.reason,
         state = CASE WHEN attachment_cleanup_queue.state = 'completed' THEN 'completed' ELSE 'pending' END,
         updated_at = excluded.updated_at`,
    ).run(generateId(), ownerId, attachmentId, storageName, reason, timestamp, timestamp);
  }

  async function sweepQueue(
    ownerId: string,
    maxAttempts: number,
  ): Promise<{
    completed: number;
    failed: number;
    missing: number;
    pending: number;
  }> {
    const rows = db
      .prepare(
        `SELECT id, owner_id, attachment_id, storage_name, state, attempts
         FROM attachment_cleanup_queue
         WHERE owner_id = ? AND state IN ('pending', 'failed') AND attempts < ?
         ORDER BY created_at ASC LIMIT ?`,
      )
      .all(
        ownerId,
        maxAttempts,
        getServerEnv().A_E_ATTACHMENT_CLEANUP_BATCH,
      ) as unknown as CleanupRow[];
    let completed = 0;
    let failed = 0;
    let missing = 0;
    for (const row of rows) {
      const timestamp = now();
      try {
        const target = path.resolve(ownerDirectory(ownerId), row.storage_name);
        if (!target.startsWith(`${ownerDirectory(ownerId)}${path.sep}`)) {
          throw new Error('unsafe_path');
        }
        let existed = true;
        try {
          await stat(target);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') existed = false;
          else throw error;
        }
        if (existed) await rm(target, { force: true });
        else missing += 1;
        db.prepare(
          `UPDATE attachment_cleanup_queue
           SET state = 'completed', attempts = attempts + 1, last_error = NULL, updated_at = ?
           WHERE id = ? AND owner_id = ?`,
        ).run(timestamp, row.id, ownerId);
        completed += 1;
      } catch {
        failed += 1;
        db.prepare(
          `UPDATE attachment_cleanup_queue
           SET state = 'failed', attempts = attempts + 1, last_error = ?, updated_at = ?
           WHERE id = ? AND owner_id = ?`,
        ).run('file_removal_failed', timestamp, row.id, ownerId);
      }
    }
    const pendingRow = db
      .prepare(
        `SELECT COUNT(*) AS count FROM attachment_cleanup_queue
         WHERE owner_id = ? AND state IN ('pending', 'failed')`,
      )
      .get(ownerId) as { count: number };
    return { completed, failed, missing, pending: Number(pendingRow.count) };
  }

  async function expireAudio(ownerId: string, retentionDays: number): Promise<number> {
    const cutoff = new Date(Date.parse(now()) - retentionDays * 24 * 60 * 60 * 1000).toISOString();
    const rows = db
      .prepare(
        `SELECT id, storage_name FROM attachments
         WHERE owner_id = ? AND kind = 'audio' AND deleted_at IS NULL AND created_at < ?`,
      )
      .all(ownerId, cutoff) as Array<{ id: string; storage_name: string }>;
    const timestamp = now();
    for (const row of rows) {
      db.prepare(
        `UPDATE attachments SET deleted_at = ?, updated_at = ?, status = 'removed'
         WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
      ).run(timestamp, timestamp, row.id, ownerId);
      queueRemoval(ownerId, row.id, row.storage_name, 'audio_retention', timestamp);
    }
    return rows.length;
  }

  async function sweepOrphans(ownerId: string): Promise<number> {
    let entries: Array<{ isFile(): boolean; name: string }>;
    try {
      entries = await readdir(ownerDirectory(ownerId), { withFileTypes: true });
    } catch {
      return 0;
    }
    const referenced = new Set(
      (
        db
          .prepare('SELECT storage_name FROM attachments WHERE owner_id = ?')
          .all(ownerId) as Array<{ storage_name: string }>
      ).map((row) => row.storage_name),
    );
    let removed = 0;
    for (const entry of entries) {
      if (!entry.isFile() || referenced.has(entry.name)) continue;
      try {
        await rm(path.join(ownerDirectory(ownerId), entry.name), { force: true });
        removed += 1;
      } catch {
        // Orphan cleanup is best-effort; a later sweep retries safely.
      }
    }
    return removed;
  }

  function requireConversation(ownerId: string, conversationId: string): void {
    const row = db
      .prepare(
        'SELECT 1 AS ok FROM conversations WHERE id = ? AND owner_id = ? AND deleted_at IS NULL',
      )
      .get(conversationId, ownerId) as { ok?: number } | undefined;
    if (!row) throw new NotFoundError('Conversation not found.');
  }

  function find(ownerId: string, id: string): AttachmentRecord | null {
    const row = db
      .prepare(
        `SELECT id, owner_id, conversation_id, message_id, kind, original_name, mime_type,
                size_bytes, sha256, storage_name, status, extraction_state, extracted_text,
                metadata_json, error_code, created_at, updated_at, deleted_at
         FROM attachments WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
      )
      .get(id, ownerId) as AttachmentRow | undefined;
    return row ? rowToRecord(row) : null;
  }

  async function create(input: CreateAttachmentInput): Promise<AttachmentRecord> {
    requireConversation(input.ownerId, input.conversationId);
    const validated = validateAttachment(input);
    if (!validated.ok || !validated.kind || !validated.mimeType) {
      throw new ValidationError(validated.detail);
    }
    const id = generateId();
    const timestamp = now();
    const extension = validated.extension
      ? `.${validated.extension.replace(/[^a-z0-9]/gi, '')}`
      : '';
    const storageName = `${id}${extension || '.bin'}`;
    const record: AttachmentRecord = {
      id,
      ownerId: input.ownerId,
      conversationId: input.conversationId,
      messageId: null,
      kind: validated.kind,
      name: input.name.trim().slice(0, 200),
      mimeType: validated.mimeType,
      sizeBytes: input.bytes.length,
      sha256: createHash('sha256').update(input.bytes).digest('hex'),
      storageName,
      status: 'uploaded',
      extractionState: validated.extractionState,
      extractedText: validated.extractedText,
      metadata: { validation: validated.detail, ...(validated.metadata ?? {}) },
      errorCode: null,
      url: `/api/attachments/${id}`,
      createdAt: timestamp,
      updatedAt: timestamp,
      deletedAt: null,
    };

    await mkdir(ownerDirectory(input.ownerId), { recursive: true, mode: 0o700 });
    await writeFile(filePath(record), input.bytes, { mode: 0o600 });
    try {
      db.prepare(
        `INSERT INTO attachments (
          id, owner_id, conversation_id, message_id, kind, original_name, mime_type, size_bytes,
          sha256, storage_name, status, extraction_state, extracted_text, metadata_json,
          error_code, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL)`,
      ).run(
        record.id,
        record.ownerId,
        record.conversationId,
        record.kind,
        record.name,
        record.mimeType,
        record.sizeBytes,
        record.sha256,
        record.storageName,
        record.status,
        record.extractionState,
        record.extractedText,
        JSON.stringify(record.metadata),
        record.createdAt,
        record.updatedAt,
      );
    } catch (error) {
      await rm(filePath(record), { force: true });
      throw error;
    }
    return record;
  }

  async function list(ownerId: string, conversationId: string): Promise<AttachmentSummary[]> {
    requireConversation(ownerId, conversationId);
    const rows = db
      .prepare(
        `SELECT id, owner_id, conversation_id, message_id, kind, original_name, mime_type,
                size_bytes, sha256, storage_name, status, extraction_state, extracted_text,
                metadata_json, error_code, created_at, updated_at, deleted_at
         FROM attachments
         WHERE owner_id = ? AND conversation_id = ? AND deleted_at IS NULL
         ORDER BY created_at ASC`,
      )
      .all(ownerId, conversationId) as unknown as AttachmentRow[];
    return rows.map((row) => summary(rowToRecord(row)));
  }

  async function get(ownerId: string, id: string): Promise<AttachmentRecord | null> {
    return find(ownerId, id);
  }

  async function read(ownerId: string, id: string): Promise<AttachmentContent> {
    const record = find(ownerId, id);
    if (!record) throw new NotFoundError('Attachment not found.');
    try {
      const bytes = new Uint8Array(await readFile(filePath(record)));
      return { record, bytes, contentType: record.mimeType };
    } catch {
      throw new NotFoundError('Attachment content is unavailable.');
    }
  }

  async function link(
    ownerId: string,
    conversationId: string,
    messageId: string,
    ids: readonly string[],
  ): Promise<AttachmentSummary[]> {
    if (ids.length === 0) return [];
    const message = db
      .prepare('SELECT 1 AS ok FROM messages WHERE id = ? AND conversation_id = ? AND owner_id = ?')
      .get(messageId, conversationId, ownerId) as { ok?: number } | undefined;
    if (!message) throw new NotFoundError('Message not found.');
    const linked: AttachmentSummary[] = [];
    for (const id of ids) {
      const record = find(ownerId, id);
      if (!record) throw new AuthorizationError('An attachment is not available to this owner.');
      if (record.conversationId !== conversationId) {
        throw new AuthorizationError('An attachment belongs to a different conversation.');
      }
      if (record.messageId && record.messageId !== messageId) {
        throw new AuthorizationError('An attachment is already linked to another message.');
      }
      const update = db
        .prepare(
          `UPDATE attachments SET message_id = ?, updated_at = ?
           WHERE id = ? AND owner_id = ? AND (message_id IS NULL OR message_id = ?)`,
        )
        .run(messageId, now(), id, ownerId, messageId);
      if (Number(update.changes) === 0) {
        throw new AuthorizationError('An attachment is already linked to another message.');
      }
      linked.push(summary({ ...record, messageId }));
    }
    return linked;
  }

  async function forMessages(
    ownerId: string,
    conversationId: string,
  ): Promise<Map<string, AttachmentSummary[]>> {
    const rows = db
      .prepare(
        `SELECT id, owner_id, conversation_id, message_id, kind, original_name, mime_type,
                size_bytes, sha256, storage_name, status, extraction_state, extracted_text,
                metadata_json, error_code, created_at, updated_at, deleted_at
         FROM attachments
         WHERE owner_id = ? AND conversation_id = ? AND message_id IS NOT NULL AND deleted_at IS NULL
         ORDER BY created_at ASC`,
      )
      .all(ownerId, conversationId) as unknown as AttachmentRow[];
    const grouped = new Map<string, AttachmentSummary[]>();
    for (const row of rows) {
      if (!row.message_id) continue;
      const items = grouped.get(row.message_id) ?? [];
      items.push(summary(rowToRecord(row)));
      grouped.set(row.message_id, items);
    }
    return grouped;
  }

  async function providerParts(
    ownerId: string,
    ids: readonly string[],
    options: { maxImageParts: number } = { maxImageParts: 2 },
  ): Promise<AttachmentProviderPart[]> {
    const parts: AttachmentProviderPart[] = [];
    let images = 0;
    for (const id of ids) {
      const content = await read(ownerId, id);
      if (content.record.kind === 'image') {
        if (images >= options.maxImageParts) {
          parts.push({
            part: {
              type: 'text',
              text: `[Image ${content.record.name} omitted: the multimodal image limit was reached.]`,
            },
            truncated: true,
          });
          continue;
        }
        images += 1;
      }
      if (content.record.extractionState === 'extracted' && content.record.extractedText) {
        const text = content.record.extractedText.slice(0, 30_000);
        parts.push({
          part: {
            type: 'text',
            text: `[Document: ${content.record.name} (${content.record.mimeType})]\n${text}`,
          },
          truncated: text.length < content.record.extractedText.length,
        });
        continue;
      }
      if (content.record.kind === 'image') {
        parts.push({
          part: {
            type: 'image',
            mimeType: content.record.mimeType,
            data: Buffer.from(content.bytes).toString('base64'),
            name: content.record.name,
          },
          truncated: false,
        });
      } else if (content.record.kind === 'video') {
        parts.push({
          part: {
            type: 'text',
            text: `[Video: ${content.record.name} (${content.record.mimeType}). Video bytes are kept media-only and are not sent to the model.]`,
          },
          truncated: false,
        });
      } else if (content.record.kind === 'audio') {
        parts.push({
          part: {
            type: 'audio',
            mimeType: content.record.mimeType,
            data: Buffer.from(content.bytes).toString('base64'),
            name: content.record.name,
          },
          truncated: false,
        });
      } else {
        parts.push({
          part: {
            type: 'document',
            mimeType: content.record.mimeType,
            data: Buffer.from(content.bytes).toString('base64'),
            name: content.record.name,
          },
          truncated: false,
        });
      }
    }
    return parts;
  }

  async function remove(ownerId: string, id: string): Promise<boolean> {
    const record = find(ownerId, id);
    if (!record) return false;
    const timestamp = now();
    db.prepare(
      'UPDATE attachments SET deleted_at = ?, updated_at = ?, status = ? WHERE id = ? AND owner_id = ?',
    ).run(timestamp, timestamp, 'removed', id, ownerId);
    queueRemoval(ownerId, id, record.storageName, 'owner_delete', timestamp);
    await sweepQueue(ownerId, getServerEnv().A_E_ATTACHMENT_CLEANUP_MAX_ATTEMPTS);
    return true;
  }

  async function removeForConversation(
    ownerId: string,
    conversationId: string,
  ): Promise<AttachmentConversationRemoval> {
    const rows = db
      .prepare(
        `SELECT id, storage_name FROM attachments
         WHERE owner_id = ? AND conversation_id = ? AND deleted_at IS NULL`,
      )
      .all(ownerId, conversationId) as Array<{ id: string; storage_name: string }>;
    const timestamp = now();
    for (const row of rows) {
      db.prepare(
        `UPDATE attachments SET deleted_at = ?, updated_at = ?, status = 'removed'
         WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
      ).run(timestamp, timestamp, row.id, ownerId);
      queueRemoval(ownerId, row.id, row.storage_name, 'conversation_delete', timestamp);
    }
    const queue = await sweepQueue(ownerId, getServerEnv().A_E_ATTACHMENT_CLEANUP_MAX_ATTEMPTS);
    return {
      attachments: rows.length,
      queued: rows.length,
      cleanup: {
        queued: rows.length,
        completed: queue.completed,
        failed: queue.failed,
        missing: queue.missing,
        expiredAudio: 0,
        orphanedFiles: 0,
        pending: queue.pending,
        detail:
          rows.length === 0
            ? 'No attachment files were linked to this conversation.'
            : queue.failed > 0
              ? 'Some attachment files could not be removed and remain queued for retry.'
              : 'Attachment files linked to this conversation were removed.',
      },
    };
  }

  async function cleanup(
    ownerId: string,
    options: { audioRetentionDays?: number; maxAttempts?: number } = {},
  ): Promise<AttachmentCleanupReport> {
    const env = getServerEnv();
    const expiredAudio = await expireAudio(
      ownerId,
      options.audioRetentionDays ?? env.A_E_ATTACHMENT_AUDIO_RETENTION_DAYS,
    );
    const queue = await sweepQueue(
      ownerId,
      options.maxAttempts ?? env.A_E_ATTACHMENT_CLEANUP_MAX_ATTEMPTS,
    );
    const orphanedFiles = await sweepOrphans(ownerId);
    return {
      queued: expiredAudio,
      completed: queue.completed,
      failed: queue.failed,
      missing: queue.missing,
      expiredAudio,
      orphanedFiles,
      pending: queue.pending,
      detail:
        queue.failed > 0
          ? 'Some attachment files could not be removed and remain queued for retry.'
          : 'Attachment cleanup completed.',
    };
  }

  async function recordAnalysis(
    ownerId: string,
    id: string,
    analysis: string,
  ): Promise<AttachmentRecord> {
    const record = find(ownerId, id);
    if (!record) throw new NotFoundError('Attachment not found.');
    const timestamp = now();
    db.prepare(
      `UPDATE attachments SET metadata_json = ?, status = 'processed', updated_at = ?
       WHERE id = ? AND owner_id = ?`,
    ).run(
      JSON.stringify({ ...record.metadata, analysis, analysedAt: timestamp }),
      timestamp,
      id,
      ownerId,
    );
    const updated = find(ownerId, id);
    if (!updated) throw new NotFoundError('Attachment not found.');
    return updated;
  }

  async function rename(
    ownerId: string,
    id: string,
    name: string,
  ): Promise<AttachmentRecord | null> {
    const record = find(ownerId, id);
    if (!record) return null;
    const next = name.trim().slice(0, 200);
    if (next.length === 0) throw new ValidationError('The attachment name cannot be empty.');
    db.prepare(
      'UPDATE attachments SET original_name = ?, updated_at = ? WHERE id = ? AND owner_id = ?',
    ).run(next, now(), id, ownerId);
    return find(ownerId, id);
  }

  async function markReady(ownerId: string, id: string): Promise<AttachmentRecord | null> {
    const record = find(ownerId, id);
    if (!record) return null;
    db.prepare(
      `UPDATE attachments SET status = 'processed', updated_at = ?
       WHERE id = ? AND owner_id = ?`,
    ).run(now(), id, ownerId);
    return find(ownerId, id);
  }

  async function markProcessed(
    ownerId: string,
    id: string,
    text: string | null,
  ): Promise<AttachmentRecord> {
    const record = find(ownerId, id);
    if (!record) throw new NotFoundError('Attachment not found.');
    const timestamp = now();
    db.prepare(
      `UPDATE attachments
       SET status = 'processed', extraction_state = ?, extracted_text = ?, updated_at = ?
       WHERE id = ? AND owner_id = ?`,
    ).run(text ? 'extracted' : record.extractionState, text, timestamp, id, ownerId);
    const updated = find(ownerId, id);
    if (!updated) throw new NotFoundError('Attachment not found.');
    return updated;
  }

  return {
    create,
    list,
    get,
    read,
    link,
    forMessages,
    providerParts,
    remove,
    removeForConversation,
    cleanup,
    markProcessed,
    markReady,
    rename,
    recordAnalysis,
    root,
  };
}

export type AttachmentRepository = ReturnType<typeof createAttachmentRepository>;

let singleton: AttachmentRepository | null = null;

export function getAttachmentRepository(): AttachmentRepository {
  singleton ??= createAttachmentRepository();
  return singleton;
}

export function resetAttachmentRepositoryForTests(): void {
  singleton = null;
}

export function toAttachmentSummary(record: AttachmentRecord): AttachmentSummary {
  return summary(record);
}
