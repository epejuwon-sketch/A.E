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
  {
    version: 3,
    name: 'memory_drive_and_documents',
    sql: `
      CREATE TABLE memories (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        category TEXT NOT NULL CHECK (category IN (
          'preference', 'goal', 'project', 'decision', 'constraint',
          'workflow', 'reference', 'instruction'
        )),
        content TEXT NOT NULL,
        attributes_json TEXT NOT NULL DEFAULT '{}',
        source_type TEXT NOT NULL CHECK (source_type IN (
          'conversation', 'document', 'manual', 'system'
        )),
        source_id TEXT,
        source_conversation_id TEXT,
        source_message_id TEXT,
        provenance TEXT NOT NULL,
        confidence REAL NOT NULL DEFAULT 0.5 CHECK (confidence >= 0 AND confidence <= 1),
        verification_state TEXT NOT NULL CHECK (verification_state IN (
          'explicit', 'inferred', 'unverified', 'corrected'
        )),
        approval_state TEXT NOT NULL CHECK (approval_state IN (
          'approved', 'pending', 'rejected'
        )),
        retention TEXT NOT NULL CHECK (retention IN ('durable', 'until', 'ephemeral')),
        expires_at TEXT,
        superseded_by TEXT REFERENCES memories (id),
        deleted_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX memories_owner_updated_idx
        ON memories (owner_id, updated_at DESC)
        WHERE deleted_at IS NULL;

      CREATE INDEX memories_owner_category_idx
        ON memories (owner_id, category)
        WHERE deleted_at IS NULL;

      CREATE INDEX memories_owner_approval_idx
        ON memories (owner_id, approval_state)
        WHERE deleted_at IS NULL;

      CREATE INDEX memories_source_conversation_idx
        ON memories (owner_id, source_conversation_id)
        WHERE source_conversation_id IS NOT NULL;

      CREATE TABLE memory_revisions (
        id TEXT PRIMARY KEY,
        memory_id TEXT NOT NULL REFERENCES memories (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        revision INTEGER NOT NULL,
        content TEXT NOT NULL,
        attributes_json TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (memory_id, revision)
      );

      CREATE INDEX memory_revisions_owner_idx ON memory_revisions (owner_id, memory_id);

      CREATE TABLE memory_audit (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        action TEXT NOT NULL,
        memory_id TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE INDEX memory_audit_owner_idx ON memory_audit (owner_id, created_at DESC);

      CREATE TABLE oauth_states (
        state_hash TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        consumed_at TEXT
      );

      CREATE INDEX oauth_states_owner_idx ON oauth_states (owner_id, provider);

      CREATE TABLE drive_connections (
        owner_id TEXT PRIMARY KEY,
        account_label TEXT,
        scopes TEXT NOT NULL,
        token_ciphertext TEXT NOT NULL,
        token_expires_at TEXT,
        connected_at TEXT NOT NULL,
        last_verified_at TEXT,
        revoked_at TEXT
      );

      CREATE TABLE documents (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        source_type TEXT NOT NULL CHECK (source_type IN ('drive', 'upload', 'generated')),
        source_id TEXT NOT NULL,
        name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER,
        modified_at TEXT,
        content_hash TEXT,
        content_version TEXT,
        indexing_status TEXT NOT NULL CHECK (indexing_status IN (
          'pending', 'indexed', 'unsupported', 'failed', 'deleted'
        )),
        error_code TEXT,
        provenance TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        indexed_at TEXT,
        deleted_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, source_type, source_id)
      );

      CREATE INDEX documents_owner_idx ON documents (owner_id, updated_at DESC)
        WHERE deleted_at IS NULL;

      CREATE TABLE document_chunks (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        document_id TEXT NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
        sequence INTEGER NOT NULL,
        content TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (document_id, sequence)
      );

      CREATE INDEX document_chunks_owner_idx ON document_chunks (owner_id, document_id);
    `,
  },
  {
    version: 4,
    name: 'planning_tasks_and_approvals',
    sql: `
      CREATE TABLE task_plans (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        conversation_id TEXT REFERENCES conversations (id) ON DELETE SET NULL,
        source_message_id TEXT,
        original_request TEXT NOT NULL,
        intended_outcome TEXT NOT NULL,
        summary TEXT NOT NULL,
        understanding_json TEXT NOT NULL,
        context_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL CHECK (status IN (
          'draft', 'validating', 'awaiting_approval', 'approved', 'ready',
          'running', 'blocked', 'completed', 'failed', 'cancelled', 'rejected', 'expired'
        )),
        risk TEXT NOT NULL CHECK (risk IN ('low', 'medium', 'high', 'critical')),
        requires_approval INTEGER NOT NULL DEFAULT 0 CHECK (requires_approval IN (0, 1)),
        provider TEXT,
        model TEXT,
        planner_version TEXT NOT NULL,
        execution_support TEXT NOT NULL DEFAULT 'none' CHECK (execution_support IN ('none', 'adapter')),
        correlation_id TEXT NOT NULL,
        idempotency_key TEXT,
        approved_at TEXT,
        cancelled_at TEXT,
        completed_at TEXT,
        expires_at TEXT,
        last_error_code TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, idempotency_key)
      );

      CREATE INDEX task_plans_owner_updated_idx
        ON task_plans (owner_id, updated_at DESC);

      CREATE INDEX task_plans_owner_status_idx
        ON task_plans (owner_id, status, updated_at DESC);

      CREATE INDEX task_plans_conversation_idx
        ON task_plans (owner_id, conversation_id, updated_at DESC)
        WHERE conversation_id IS NOT NULL;

      CREATE TABLE task_steps (
        id TEXT PRIMARY KEY,
        plan_id TEXT NOT NULL REFERENCES task_plans (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        task_key TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN (
          'analysis', 'research', 'draft', 'review', 'action', 'approval', 'verification', 'other'
        )),
        status TEXT NOT NULL CHECK (status IN (
          'pending', 'ready', 'awaiting_approval', 'running', 'blocked',
          'completed', 'failed', 'cancelled', 'skipped'
        )),
        capabilities_json TEXT NOT NULL DEFAULT '[]',
        inputs_json TEXT NOT NULL DEFAULT '[]',
        expected_outputs_json TEXT NOT NULL DEFAULT '[]',
        preconditions_json TEXT NOT NULL DEFAULT '[]',
        risk TEXT NOT NULL CHECK (risk IN ('low', 'medium', 'high', 'critical')),
        approval_required INTEGER NOT NULL DEFAULT 0 CHECK (approval_required IN (0, 1)),
        optional INTEGER NOT NULL DEFAULT 0 CHECK (optional IN (0, 1)),
        conditional_note TEXT,
        estimated_complexity TEXT NOT NULL CHECK (estimated_complexity IN ('small', 'medium', 'large')),
        attempt_count INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 1,
        started_at TEXT,
        completed_at TEXT,
        failed_at TEXT,
        blocker_code TEXT,
        blocker_detail TEXT,
        failure_code TEXT,
        failure_detail TEXT,
        result_json TEXT,
        idempotency_key TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (plan_id, sequence),
        UNIQUE (plan_id, task_key)
      );

      CREATE INDEX task_steps_owner_status_idx
        ON task_steps (owner_id, status, updated_at DESC);

      CREATE INDEX task_steps_plan_idx ON task_steps (owner_id, plan_id, sequence);

      CREATE TABLE task_dependencies (
        plan_id TEXT NOT NULL REFERENCES task_plans (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        task_id TEXT NOT NULL REFERENCES task_steps (id) ON DELETE CASCADE,
        depends_on_task_id TEXT NOT NULL REFERENCES task_steps (id) ON DELETE CASCADE,
        PRIMARY KEY (task_id, depends_on_task_id),
        CHECK (task_id <> depends_on_task_id)
      );

      CREATE INDEX task_dependencies_plan_idx ON task_dependencies (owner_id, plan_id);

      CREATE TABLE task_approvals (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        plan_id TEXT NOT NULL REFERENCES task_plans (id) ON DELETE CASCADE,
        task_id TEXT REFERENCES task_steps (id) ON DELETE CASCADE,
        scope TEXT NOT NULL CHECK (scope IN ('plan', 'task')),
        action TEXT NOT NULL,
        payload_hash TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'pending', 'approved', 'rejected', 'expired', 'consumed', 'invalidated'
        )),
        requested_at TEXT NOT NULL,
        decided_at TEXT,
        expires_at TEXT,
        consumed_at TEXT,
        reason TEXT,
        CHECK ((scope = 'plan' AND task_id IS NULL) OR (scope = 'task' AND task_id IS NOT NULL))
      );

      CREATE INDEX task_approvals_owner_status_idx
        ON task_approvals (owner_id, status, requested_at DESC);

      CREATE INDEX task_approvals_plan_idx ON task_approvals (owner_id, plan_id);

      CREATE TABLE task_events (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        plan_id TEXT NOT NULL REFERENCES task_plans (id) ON DELETE CASCADE,
        task_id TEXT,
        topic TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}',
        correlation_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX task_events_owner_created_idx
        ON task_events (owner_id, created_at DESC);

      CREATE INDEX task_events_plan_idx ON task_events (owner_id, plan_id, created_at);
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
