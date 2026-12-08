import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

/**
 * Immutable, ordered schema history. Never edit an applied migration: add a new
 * version instead. Checksums make accidental edits fail loudly.
 */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'conversations_messages_sessions',
    sql: `
      CREATE TABLE conversations (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        title TEXT NOT NULL,
        title_source TEXT NOT NULL DEFAULT 'auto' CHECK (title_source IN ('auto', 'user')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_message_at TEXT,
        saved_at TEXT,
        deleted_at TEXT
      );

      CREATE INDEX conversations_owner_updated_idx
        ON conversations (owner_id, updated_at DESC)
        WHERE deleted_at IS NULL;

      CREATE INDEX conversations_owner_saved_idx
        ON conversations (owner_id, saved_at DESC)
        WHERE deleted_at IS NULL AND saved_at IS NOT NULL;

      CREATE TABLE messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
        content TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'complete', 'failed', 'cancelled')),
        provider TEXT,
        model TEXT,
        request_id TEXT,
        sequence INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (conversation_id, sequence)
      );

      CREATE INDEX messages_conversation_sequence_idx
        ON messages (conversation_id, sequence);

      CREATE INDEX messages_owner_idx ON messages (owner_id);

      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        subject TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('member', 'admin')),
        auth_method TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        revoked_at TEXT,
        user_agent TEXT
      );

      CREATE INDEX sessions_subject_idx ON sessions (subject);
      CREATE INDEX sessions_expiry_idx ON sessions (expires_at);
    `,
  },
  {
    version: 2,
    name: 'streaming_message_metadata',
    sql: `
      ALTER TABLE messages RENAME TO messages_v1;

      CREATE TABLE messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
        content TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'complete', 'failed', 'cancelled', 'interrupted')),
        provider TEXT,
        model TEXT,
        request_id TEXT,
        input_tokens INTEGER,
        output_tokens INTEGER,
        finish_reason TEXT,
        error_code TEXT,
        sequence INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (conversation_id, sequence)
      );

      INSERT INTO messages (
        id, conversation_id, owner_id, role, content, status, provider, model, request_id,
        input_tokens, output_tokens, finish_reason, error_code, sequence, created_at
      )
      SELECT
        id, conversation_id, owner_id, role, content, status, provider, model, request_id,
        NULL, NULL, NULL, NULL, sequence, created_at
      FROM messages_v1;

      DROP TABLE messages_v1;

      CREATE INDEX messages_conversation_sequence_idx
        ON messages (conversation_id, sequence);

      CREATE INDEX messages_owner_idx ON messages (owner_id);

      CREATE UNIQUE INDEX messages_assistant_request_idx
        ON messages (owner_id, conversation_id, request_id)
        WHERE role = 'assistant' AND request_id IS NOT NULL;
    `,
  },
];

export function migrationChecksum(sql: string): string {
  return createHash('sha256').update(sql).digest('hex');
}

export interface MigrationResult {
  applied: number[];
  skipped: number[];
}

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

/** Applies pending migrations in order, each inside its own transaction. */
export function runMigrations(
  db: DatabaseSync,
  migrations: readonly Migration[] = MIGRATIONS,
  now: () => string = () => new Date().toISOString(),
): MigrationResult {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL,
      checksum TEXT NOT NULL
    );
  `);

  const existing = db
    .prepare('SELECT version, checksum FROM schema_migrations ORDER BY version')
    .all() as Array<{ version: number; checksum: string }>;
  const appliedChecksums = new Map(existing.map((row) => [row.version, row.checksum]));

  const result: MigrationResult = { applied: [], skipped: [] };

  for (const migration of [...migrations].sort((a, b) => a.version - b.version)) {
    const checksum = migrationChecksum(migration.sql);
    const recorded = appliedChecksums.get(migration.version);

    if (recorded !== undefined) {
      if (recorded !== checksum) {
        throw new MigrationError(
          `Migration ${migration.version} (${migration.name}) changed after it was applied.`,
        );
      }
      result.skipped.push(migration.version);
      continue;
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at, checksum) VALUES (?, ?, ?, ?)',
      ).run(migration.version, migration.name, now(), checksum);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    result.applied.push(migration.version);
  }

  return result;
}
