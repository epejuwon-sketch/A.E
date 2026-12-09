/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the repository contract stays Promise-based for future remote stores. */
import type { DatabaseSync } from 'node:sqlite';

import { ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';

import type {
  AppendMessageInput,
  ConversationDetail,
  ConversationMessage,
  ConversationMessageSearchResult,
  ConversationPage,
  ConversationRepository,
  ConversationSummary,
  CreateConversationInput,
  ListConversationsOptions,
  RepositoryStatus,
  UpdateMessageInput,
} from './types';

const DEFAULT_TITLE = 'New conversation';
const TITLE_MAX_LENGTH = 120;
const PREVIEW_MAX_LENGTH = 140;
const MESSAGE_MAX_LENGTH = 32_000;
const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 20;

interface ConversationRow {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  last_message_at: string | null;
  saved_at: string | null;
  message_count: number;
  preview: string | null;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: ConversationMessage['role'];
  content: string;
  status: ConversationMessage['status'];
  provider: string | null;
  model: string | null;
  request_id: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  finish_reason: string | null;
  error_code: string | null;
  sequence: number;
  created_at: string;
}

const SUMMARY_SELECT = `
  SELECT
    c.id,
    c.title,
    c.created_at,
    c.updated_at,
    c.last_message_at,
    c.saved_at,
    (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count,
    (
      SELECT m.content FROM messages m
      WHERE m.conversation_id = c.id
      ORDER BY m.sequence DESC LIMIT 1
    ) AS preview
  FROM conversations c
  WHERE c.owner_id = ? AND c.deleted_at IS NULL
`;

function truncate(value: string, limit: number): string {
  const collapsed = value.replace(/\s+/g, ' ').trim();
  return collapsed.length > limit ? `${collapsed.slice(0, limit - 1).trimEnd()}…` : collapsed;
}

function toSummary(row: ConversationRow): ConversationSummary {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastMessageAt: row.last_message_at,
    saved: row.saved_at !== null,
    messageCount: Number(row.message_count),
    preview:
      row.preview === null || row.preview.trim() === ''
        ? null
        : truncate(row.preview, PREVIEW_MAX_LENGTH),
  };
}

function toMessage(row: MessageRow): ConversationMessage {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    status: row.status,
    provider: row.provider,
    model: row.model,
    requestId: row.request_id,
    inputTokens: row.input_tokens === null ? null : Number(row.input_tokens),
    outputTokens: row.output_tokens === null ? null : Number(row.output_tokens),
    finishReason: row.finish_reason,
    errorCode: row.error_code,
    sequence: Number(row.sequence),
    createdAt: row.created_at,
  };
}

function encodeCursor(updatedAt: string, id: string): string {
  return Buffer.from(JSON.stringify({ updatedAt, id }), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { updatedAt: string; id: string } {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'updatedAt' in parsed &&
      'id' in parsed &&
      typeof (parsed as { updatedAt: unknown }).updatedAt === 'string' &&
      typeof (parsed as { id: unknown }).id === 'string'
    ) {
      return parsed as { updatedAt: string; id: string };
    }
  } catch {
    // Invalid cursors are reported, never silently ignored.
  }
  throw new ValidationError('The pagination cursor is not valid.');
}

function clampLimit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(1, Math.trunc(value)));
}

export interface SqliteRepositoryOptions {
  db: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

export function createSqliteConversationRepository(
  options: SqliteRepositoryOptions,
): ConversationRepository {
  const { db } = options;
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => crypto.randomUUID());

  function findSummary(ownerId: string, conversationId: string): ConversationSummary | null {
    const row = db.prepare(`${SUMMARY_SELECT} AND c.id = ?`).get(ownerId, conversationId) as
      ConversationRow | undefined;
    return row ? toSummary(row) : null;
  }

  function requireConversationId(value: string): void {
    if (value.trim().length === 0 || value.length > 128) {
      throw new ValidationError('A conversation id is required.');
    }
  }

  return {
    async describe(): Promise<RepositoryStatus> {
      try {
        db.prepare('SELECT 1 AS ok').get();
        return {
          state: 'ready',
          detail: 'Conversations are stored durably in the local SQLite database.',
          driver: 'sqlite',
        };
      } catch (error) {
        logger.error('conversation.describe_failed', { error });
        return {
          state: 'error',
          detail: 'Conversation storage could not be reached.',
          driver: 'none',
        };
      }
    },

    async list(
      ownerId: string,
      listOptions: ListConversationsOptions = {},
    ): Promise<ConversationPage> {
      const limit = clampLimit(listOptions.limit);
      const conditions: string[] = [];
      const parameters: Array<string | number> = [ownerId];

      if (listOptions.savedOnly) {
        conditions.push('c.saved_at IS NOT NULL');
      }

      if (listOptions.cursor) {
        const cursor = decodeCursor(listOptions.cursor);
        conditions.push('(c.updated_at < ? OR (c.updated_at = ? AND c.id < ?))');
        parameters.push(cursor.updatedAt, cursor.updatedAt, cursor.id);
      }

      const where = conditions.length > 0 ? ` AND ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(`${SUMMARY_SELECT}${where} ORDER BY c.updated_at DESC, c.id DESC LIMIT ?`)
        .all(...parameters, limit + 1) as unknown as ConversationRow[];

      const hasMore = rows.length > limit;
      const visible = hasMore ? rows.slice(0, limit) : rows;
      const last = visible.at(-1);

      return {
        items: visible.map(toSummary),
        nextCursor: hasMore && last ? encodeCursor(last.updated_at, last.id) : null,
      };
    },

    async get(ownerId: string, conversationId: string): Promise<ConversationDetail | null> {
      requireConversationId(conversationId);
      const summary = findSummary(ownerId, conversationId);
      if (!summary) return null;

      const cutoff = new Date(Date.parse(now()) - 5 * 60_000).toISOString();
      db.prepare(
        `UPDATE messages
         SET status = 'interrupted', finish_reason = 'interrupted', error_code = 'interrupted'
         WHERE conversation_id = ? AND owner_id = ? AND role = 'assistant'
           AND status = 'pending' AND created_at < ?`,
      ).run(conversationId, ownerId, cutoff);

      const messages = db
        .prepare(
          `SELECT id, conversation_id, role, content, status, provider, model, request_id,
                  input_tokens, output_tokens, finish_reason, error_code, sequence, created_at
           FROM messages
           WHERE conversation_id = ? AND owner_id = ?
           ORDER BY sequence ASC`,
        )
        .all(conversationId, ownerId) as unknown as MessageRow[];

      const attachmentRows = db
        .prepare(
          `SELECT id, kind, original_name, mime_type, size_bytes, sha256, status,
                  extraction_state, created_at, message_id
           FROM attachments
           WHERE owner_id = ? AND conversation_id = ? AND message_id IS NOT NULL
             AND deleted_at IS NULL
           ORDER BY created_at ASC`,
        )
        .all(ownerId, conversationId) as unknown as Array<{
        id: string;
        kind: 'image' | 'audio' | 'document';
        original_name: string;
        mime_type: string;
        size_bytes: number;
        sha256: string;
        status: 'uploaded' | 'processing' | 'processed' | 'failed' | 'removed';
        extraction_state:
          'not_applicable' | 'extracted' | 'provider_native' | 'unsupported' | 'failed';
        created_at: string;
        message_id: string;
      }>;
      const attachmentsByMessage = new Map<string, ConversationMessage['attachments']>();
      for (const row of attachmentRows) {
        const items = attachmentsByMessage.get(row.message_id) ?? [];
        items.push({
          id: row.id,
          kind: row.kind,
          name: row.original_name,
          mimeType: row.mime_type,
          sizeBytes: Number(row.size_bytes),
          sha256: row.sha256,
          status: row.status,
          extractionState: row.extraction_state,
          url: `/api/attachments/${row.id}`,
          createdAt: row.created_at,
        });
        attachmentsByMessage.set(row.message_id, items);
      }
      return {
        ...summary,
        messages: messages.map((row) => ({
          ...toMessage(row),
          attachments: attachmentsByMessage.get(row.id) ?? [],
        })),
      };
    },

    async create(
      ownerId: string,
      input: CreateConversationInput = {},
    ): Promise<ConversationSummary> {
      const requestedTitle = input.title?.trim();
      if (requestedTitle !== undefined && requestedTitle.length > TITLE_MAX_LENGTH) {
        throw new ValidationError(`Titles are limited to ${TITLE_MAX_LENGTH} characters.`);
      }

      const id = generateId();
      const timestamp = now();
      const title = requestedTitle && requestedTitle.length > 0 ? requestedTitle : DEFAULT_TITLE;

      db.prepare(
        `INSERT INTO conversations (id, owner_id, title, title_source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, ownerId, title, requestedTitle ? 'user' : 'auto', timestamp, timestamp);

      return {
        id,
        title,
        createdAt: timestamp,
        updatedAt: timestamp,
        lastMessageAt: null,
        saved: false,
        messageCount: 0,
        preview: null,
      };
    },

    async appendMessage(
      ownerId: string,
      conversationId: string,
      input: AppendMessageInput,
    ): Promise<{ message: ConversationMessage; conversation: ConversationSummary } | null> {
      requireConversationId(conversationId);
      const content = input.content.trim();
      if (content.length === 0 && (input.status ?? 'complete') !== 'pending') {
        throw new ValidationError('A message cannot be empty.');
      }
      if (content.length > MESSAGE_MAX_LENGTH) {
        throw new ValidationError(`Messages are limited to ${MESSAGE_MAX_LENGTH} characters.`);
      }

      const existing = db
        .prepare(
          `SELECT id, title_source FROM conversations
           WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
        )
        .get(conversationId, ownerId) as { id: string; title_source: 'auto' | 'user' } | undefined;
      if (!existing) return null;

      const timestamp = now();
      const messageId = generateId();

      db.exec('BEGIN IMMEDIATE');
      try {
        const sequenceRow = db
          .prepare(
            'SELECT COALESCE(MAX(sequence), 0) + 1 AS next FROM messages WHERE conversation_id = ?',
          )
          .get(conversationId) as { next: number };

        db.prepare(
          `INSERT INTO messages
             (id, conversation_id, owner_id, role, content, status, provider, model, request_id,
              input_tokens, output_tokens, finish_reason, error_code, sequence, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          messageId,
          conversationId,
          ownerId,
          input.role,
          content,
          input.status ?? 'complete',
          input.provider ?? null,
          input.model ?? null,
          input.requestId ?? null,
          input.inputTokens ?? null,
          input.outputTokens ?? null,
          input.finishReason ?? null,
          input.errorCode ?? null,
          sequenceRow.next,
          timestamp,
        );

        const derivedTitle =
          input.role === 'user' && existing.title_source === 'auto'
            ? truncate(content, 60) || DEFAULT_TITLE
            : null;

        if (derivedTitle !== null) {
          db.prepare(
            `UPDATE conversations
             SET updated_at = ?, last_message_at = ?, title = ?
             WHERE id = ? AND owner_id = ?`,
          ).run(timestamp, timestamp, derivedTitle, conversationId, ownerId);
        } else {
          db.prepare(
            `UPDATE conversations SET updated_at = ?, last_message_at = ?
             WHERE id = ? AND owner_id = ?`,
          ).run(timestamp, timestamp, conversationId, ownerId);
        }

        db.exec('COMMIT');

        const conversation = findSummary(ownerId, conversationId);
        if (!conversation) return null;

        return {
          message: {
            id: messageId,
            conversationId,
            role: input.role,
            content,
            status: input.status ?? 'complete',
            provider: input.provider ?? null,
            model: input.model ?? null,
            requestId: input.requestId ?? null,
            inputTokens: input.inputTokens ?? null,
            outputTokens: input.outputTokens ?? null,
            finishReason: input.finishReason ?? null,
            errorCode: input.errorCode ?? null,
            sequence: Number(sequenceRow.next),
            createdAt: timestamp,
          },
          conversation,
        };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    async updateMessage(
      ownerId: string,
      conversationId: string,
      messageId: string,
      input: UpdateMessageInput,
    ): Promise<{ message: ConversationMessage; conversation: ConversationSummary } | null> {
      requireConversationId(conversationId);
      const assignments: string[] = [];
      const parameters: Array<string | number | null> = [];

      if (input.content !== undefined) {
        const content = input.content.trim();
        if (content.length > MESSAGE_MAX_LENGTH) {
          throw new ValidationError(`Messages are limited to ${MESSAGE_MAX_LENGTH} characters.`);
        }
        assignments.push('content = ?');
        parameters.push(content);
      }
      if (input.status !== undefined) {
        assignments.push('status = ?');
        parameters.push(input.status);
      }
      if (input.inputTokens !== undefined) {
        assignments.push('input_tokens = ?');
        parameters.push(input.inputTokens);
      }
      if (input.outputTokens !== undefined) {
        assignments.push('output_tokens = ?');
        parameters.push(input.outputTokens);
      }
      if (input.finishReason !== undefined) {
        assignments.push('finish_reason = ?');
        parameters.push(input.finishReason);
      }
      if (input.errorCode !== undefined) {
        assignments.push('error_code = ?');
        parameters.push(input.errorCode);
      }
      if (assignments.length === 0) {
        throw new ValidationError('No message changes were supplied.');
      }

      const timestamp = now();
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = db
          .prepare(
            `UPDATE messages SET ${assignments.join(', ')}
             WHERE id = ? AND conversation_id = ? AND owner_id = ?`,
          )
          .run(...parameters, messageId, conversationId, ownerId);
        if (Number(result.changes) === 0) {
          db.exec('ROLLBACK');
          return null;
        }

        db.prepare(
          `UPDATE conversations SET updated_at = ?, last_message_at = ?
           WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
        ).run(timestamp, timestamp, conversationId, ownerId);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }

      const row = db
        .prepare(
          `SELECT id, conversation_id, role, content, status, provider, model, request_id,
                  input_tokens, output_tokens, finish_reason, error_code, sequence, created_at
           FROM messages
           WHERE id = ? AND conversation_id = ? AND owner_id = ?`,
        )
        .get(messageId, conversationId, ownerId) as MessageRow | undefined;
      const conversation = findSummary(ownerId, conversationId);
      if (!row || !conversation) return null;
      return { message: toMessage(row), conversation };
    },

    async findMessageByRequestId(
      ownerId: string,
      conversationId: string,
      requestId: string,
    ): Promise<ConversationMessage | null> {
      requireConversationId(conversationId);
      const row = db
        .prepare(
          `SELECT id, conversation_id, role, content, status, provider, model, request_id,
                  input_tokens, output_tokens, finish_reason, error_code, sequence, created_at
           FROM messages
           WHERE owner_id = ? AND conversation_id = ? AND request_id = ? AND role = 'assistant'
           LIMIT 1`,
        )
        .get(ownerId, conversationId, requestId) as MessageRow | undefined;
      return row ? toMessage(row) : null;
    },

    async reconcilePendingMessages(
      ownerId: string,
      conversationId: string,
      olderThan: string,
    ): Promise<number> {
      requireConversationId(conversationId);
      const result = db
        .prepare(
          `UPDATE messages
           SET status = 'interrupted', finish_reason = 'interrupted', error_code = 'interrupted'
           WHERE conversation_id = ? AND owner_id = ? AND role = 'assistant'
             AND status = 'pending' AND created_at < ?`,
        )
        .run(conversationId, ownerId, olderThan);
      return Number(result.changes);
    },

    async rename(
      ownerId: string,
      conversationId: string,
      title: string,
    ): Promise<ConversationSummary | null> {
      requireConversationId(conversationId);
      const trimmed = title.trim();
      if (trimmed.length === 0) throw new ValidationError('A title cannot be empty.');
      if (trimmed.length > TITLE_MAX_LENGTH) {
        throw new ValidationError(`Titles are limited to ${TITLE_MAX_LENGTH} characters.`);
      }

      const result = db
        .prepare(
          `UPDATE conversations
           SET title = ?, title_source = 'user', updated_at = ?
           WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
        )
        .run(trimmed, now(), conversationId, ownerId);

      if (Number(result.changes) === 0) return null;
      return findSummary(ownerId, conversationId);
    },

    async setSaved(
      ownerId: string,
      conversationId: string,
      saved: boolean,
    ): Promise<ConversationSummary | null> {
      requireConversationId(conversationId);
      const result = db
        .prepare(
          `UPDATE conversations SET saved_at = ?
           WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
        )
        .run(saved ? now() : null, conversationId, ownerId);

      if (Number(result.changes) === 0) return null;
      return findSummary(ownerId, conversationId);
    },

    async searchMessages(
      ownerId: string,
      query: string,
      limit = 5,
    ): Promise<ConversationMessageSearchResult[]> {
      const phrase = query.toLowerCase().replace(/\s+/g, ' ').trim();
      const terms = phrase
        .replace(/[^\p{L}\p{N} ]/gu, ' ')
        .split(/\s+/)
        .filter((term) => term.length >= 2)
        .slice(0, 12);
      if (terms.length === 0) return [];
      const rows = db
        .prepare(
          `SELECT m.id AS message_id, m.conversation_id, c.title AS conversation_title,
                  m.role, m.content, m.status, m.created_at
           FROM messages m
           JOIN conversations c ON c.id = m.conversation_id
           WHERE m.owner_id = ? AND c.owner_id = ? AND c.deleted_at IS NULL
           ORDER BY m.created_at DESC LIMIT 500`,
        )
        .all(ownerId, ownerId) as Array<{
        message_id: string;
        conversation_id: string;
        conversation_title: string;
        role: ConversationMessageSearchResult['role'];
        content: string;
        status: ConversationMessageSearchResult['status'];
        created_at: string;
      }>;
      return rows
        .map((row) => {
          const content = row.content.toLowerCase();
          let score = content.includes(phrase) ? 8 : 0;
          for (const term of terms) if (content.includes(term)) score += 2;
          return { row, score };
        })
        .filter((entry) => entry.score > 0)
        .sort(
          (left, right) =>
            right.score - left.score ||
            Date.parse(right.row.created_at) - Date.parse(left.row.created_at),
        )
        .slice(0, Math.min(20, Math.max(1, limit)))
        .map(({ row, score }) => ({
          messageId: row.message_id,
          conversationId: row.conversation_id,
          conversationTitle: row.conversation_title,
          role: row.role,
          content: row.content,
          status: row.status,
          createdAt: row.created_at,
          score,
          verification:
            row.role === 'user'
              ? 'user_stated'
              : row.role === 'assistant'
                ? 'assistant_unverified'
                : 'system',
        }));
    },

    async remove(ownerId: string, conversationId: string): Promise<boolean> {
      requireConversationId(conversationId);
      const timestamp = now();

      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('DELETE FROM messages WHERE conversation_id = ? AND owner_id = ?').run(
          conversationId,
          ownerId,
        );
        const result = db
          .prepare(
            `UPDATE conversations
             SET title = '', saved_at = NULL, deleted_at = ?
             WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
          )
          .run(timestamp, conversationId, ownerId);
        db.exec('COMMIT');
        return Number(result.changes) > 0;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
