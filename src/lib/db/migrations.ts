import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export interface Migration {
  version: number;
  name: string;
  sql: string;
  /** Rebuilds a table that has incoming foreign keys. Checked before commit. */
  disableForeignKeys?: boolean;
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
  {
    version: 5,
    name: 'development_workspaces_and_execution',
    sql: `
      CREATE TABLE development_workspaces (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        project_type TEXT NOT NULL CHECK (project_type IN (
          'website', 'web_application', 'mobile_application', 'game', 'script',
          'data_analysis', 'documentation', 'design_prototype', 'creative_3d'
        )),
        root_path TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('creating', 'active', 'closed', 'blocked', 'failed')),
        storage_limit_bytes INTEGER NOT NULL,
        file_limit INTEGER NOT NULL,
        file_size_limit_bytes INTEGER NOT NULL,
        plan_id TEXT REFERENCES task_plans (id) ON DELETE SET NULL,
        task_id TEXT REFERENCES task_steps (id) ON DELETE SET NULL,
        access_policy_json TEXT NOT NULL DEFAULT '{}',
        manifest_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_activity_at TEXT NOT NULL,
        closed_at TEXT
      );

      CREATE INDEX development_workspaces_owner_updated_idx
        ON development_workspaces (owner_id, updated_at DESC);

      CREATE INDEX development_workspaces_owner_status_idx
        ON development_workspaces (owner_id, status, updated_at DESC);

      CREATE TABLE development_files (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES development_workspaces (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        path TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('file', 'directory')),
        size_bytes INTEGER NOT NULL DEFAULT 0,
        content_hash TEXT,
        revision INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (workspace_id, path)
      );

      CREATE INDEX development_files_owner_workspace_idx
        ON development_files (owner_id, workspace_id, path);

      CREATE TABLE development_file_revisions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES development_workspaces (id) ON DELETE CASCADE,
        file_id TEXT NOT NULL REFERENCES development_files (id) ON DELETE CASCADE,
        path TEXT NOT NULL,
        revision INTEGER NOT NULL,
        content_hash TEXT NOT NULL,
        content TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        operation TEXT NOT NULL CHECK (operation IN (
          'create', 'replace', 'edit', 'rename', 'copy', 'restore'
        )),
        task_id TEXT REFERENCES task_steps (id) ON DELETE SET NULL,
        process_id TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (file_id, revision)
      );

      CREATE INDEX development_file_revisions_file_idx
        ON development_file_revisions (owner_id, workspace_id, file_id, revision DESC);

      CREATE TABLE development_processes (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES development_workspaces (id) ON DELETE CASCADE,
        plan_id TEXT REFERENCES task_plans (id) ON DELETE SET NULL,
        task_id TEXT REFERENCES task_steps (id) ON DELETE SET NULL,
        command_id TEXT NOT NULL,
        executable TEXT NOT NULL,
        args_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'queued', 'starting', 'running', 'completed', 'failed',
          'timed_out', 'cancelled', 'interrupted', 'blocked'
        )),
        exit_code INTEGER,
        stdout TEXT NOT NULL DEFAULT '',
        stderr TEXT NOT NULL DEFAULT '',
        stdout_truncated INTEGER NOT NULL DEFAULT 0 CHECK (stdout_truncated IN (0, 1)),
        stderr_truncated INTEGER NOT NULL DEFAULT 0 CHECK (stderr_truncated IN (0, 1)),
        timeout_ms INTEGER NOT NULL,
        memory_mb INTEGER NOT NULL,
        cpu_limit REAL NOT NULL,
        started_at TEXT,
        finished_at TEXT,
        last_output_at TEXT,
        error_code TEXT,
        error_detail TEXT,
        idempotency_key TEXT,
        correlation_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, idempotency_key)
      );

      CREATE INDEX development_processes_owner_created_idx
        ON development_processes (owner_id, created_at DESC);

      CREATE INDEX development_processes_workspace_idx
        ON development_processes (owner_id, workspace_id, created_at DESC);

      CREATE TABLE development_artifacts (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES development_workspaces (id) ON DELETE CASCADE,
        task_id TEXT REFERENCES task_steps (id) ON DELETE SET NULL,
        path TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        artifact_type TEXT NOT NULL CHECK (artifact_type IN (
          'source', 'project', 'test_report', 'build_output', 'documentation',
          'data_output', 'configuration_template', 'preview_metadata'
        )),
        verification_status TEXT NOT NULL CHECK (verification_status IN (
          'unverified', 'passed', 'failed', 'unavailable'
        )),
        size_bytes INTEGER NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (workspace_id, path, content_hash)
      );

      CREATE INDEX development_artifacts_owner_created_idx
        ON development_artifacts (owner_id, created_at DESC);

      CREATE TABLE development_audit (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT REFERENCES development_workspaces (id) ON DELETE SET NULL,
        task_id TEXT REFERENCES task_steps (id) ON DELETE SET NULL,
        action TEXT NOT NULL,
        outcome TEXT NOT NULL CHECK (outcome IN ('allowed', 'blocked', 'failed', 'completed')),
        path TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        correlation_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX development_audit_owner_created_idx
        ON development_audit (owner_id, created_at DESC);

      CREATE INDEX development_audit_workspace_idx
        ON development_audit (owner_id, workspace_id, created_at DESC);
    `,
  },
  {
    version: 6,
    name: 'isolated_project_previews',
    sql: `
      CREATE TABLE development_previews (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES development_workspaces (id) ON DELETE CASCADE,
        project_identifier TEXT NOT NULL,
        task_id TEXT REFERENCES task_steps (id) ON DELETE SET NULL,
        plan_id TEXT REFERENCES task_plans (id) ON DELETE SET NULL,
        provider_id TEXT NOT NULL,
        runtime_identifier TEXT,
        internal_port INTEGER,
        public_route TEXT,
        access_policy_json TEXT NOT NULL DEFAULT '{}',
        state TEXT NOT NULL CHECK (state IN (
          'unavailable', 'queued', 'building', 'starting', 'running', 'healthy',
          'unhealthy', 'stopping', 'stopped', 'expired', 'failed', 'blocked'
        )),
        health_status TEXT NOT NULL CHECK (health_status IN (
          'pending', 'healthy', 'degraded', 'unhealthy', 'unavailable'
        )),
        build_json TEXT NOT NULL DEFAULT '{}',
        verification_json TEXT NOT NULL DEFAULT '{}',
        resource_limits_json TEXT NOT NULL DEFAULT '{}',
        failure_reason TEXT,
        idempotency_key TEXT,
        correlation_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_activity_at TEXT NOT NULL,
        started_at TEXT,
        stopped_at TEXT,
        expires_at TEXT NOT NULL,
        cleaned_at TEXT,
        UNIQUE (owner_id, idempotency_key)
      );

      CREATE INDEX development_previews_owner_created_idx
        ON development_previews (owner_id, created_at DESC);

      CREATE INDEX development_previews_owner_state_idx
        ON development_previews (owner_id, state, updated_at DESC);

      CREATE INDEX development_previews_workspace_idx
        ON development_previews (owner_id, workspace_id, created_at DESC);

      CREATE TABLE development_preview_access (
        token_hash TEXT PRIMARY KEY,
        preview_id TEXT NOT NULL REFERENCES development_previews (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        revoked_at TEXT
      );

      CREATE INDEX development_preview_access_preview_idx
        ON development_preview_access (preview_id, created_at DESC);

      CREATE TABLE development_preview_health (
        id TEXT PRIMARY KEY,
        preview_id TEXT NOT NULL REFERENCES development_previews (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        checked_at TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN (
          'pending', 'healthy', 'degraded', 'unhealthy', 'unavailable'
        )),
        http_status INTEGER,
        latency_ms INTEGER,
        detail TEXT NOT NULL
      );

      CREATE INDEX development_preview_health_preview_idx
        ON development_preview_health (preview_id, checked_at DESC);

      CREATE TABLE development_preview_verification (
        id TEXT PRIMARY KEY,
        preview_id TEXT NOT NULL REFERENCES development_previews (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('passed', 'failed', 'unavailable')),
        report_json TEXT NOT NULL,
        screenshot_path TEXT,
        screenshot_hash TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX development_preview_verification_preview_idx
        ON development_preview_verification (preview_id, created_at DESC);
    `,
  },

  {
    version: 7,
    name: 'framework_projects_services_and_debugging',
    sql: `
      CREATE TABLE development_project_profiles (
        workspace_id TEXT PRIMARY KEY REFERENCES development_workspaces (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        framework_id TEXT,
        framework_version TEXT,
        package_manager TEXT NOT NULL DEFAULT 'npm',
        inspection_json TEXT NOT NULL DEFAULT '{}',
        template_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX development_project_profiles_owner_idx
        ON development_project_profiles (owner_id, updated_at DESC);

      CREATE TABLE development_dependency_installs (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES development_workspaces (id) ON DELETE CASCADE,
        status TEXT NOT NULL CHECK (status IN ('planned', 'blocked', 'running', 'completed', 'failed', 'cancelled')),
        package_manager TEXT NOT NULL,
        registry TEXT NOT NULL,
        project_path TEXT NOT NULL DEFAULT '.',
        plan_json TEXT NOT NULL DEFAULT '{}',
        process_id TEXT REFERENCES development_processes (id) ON DELETE SET NULL,
        lockfile_hash TEXT,
        stdout TEXT NOT NULL DEFAULT '',
        stderr TEXT NOT NULL DEFAULT '',
        error_code TEXT,
        error_detail TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX development_dependency_installs_workspace_idx
        ON development_dependency_installs (owner_id, workspace_id, created_at DESC);

      CREATE TABLE development_services (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES development_workspaces (id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        service_type TEXT NOT NULL CHECK (service_type IN ('frontend', 'backend', 'worker')),
        framework_id TEXT NOT NULL,
        project_path TEXT NOT NULL DEFAULT '.',
        start_command_id TEXT NOT NULL,
        socket_path TEXT,
        internal_port INTEGER,
        state TEXT NOT NULL CHECK (state IN ('created', 'starting', 'running', 'healthy', 'unhealthy', 'stopping', 'stopped', 'failed', 'blocked', 'expired')),
        health_status TEXT NOT NULL CHECK (health_status IN ('pending', 'healthy', 'degraded', 'unhealthy', 'unavailable')),
        runtime_identifier TEXT,
        resource_limits_json TEXT NOT NULL DEFAULT '{}',
        dependencies_json TEXT NOT NULL DEFAULT '[]',
        failure_reason TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_activity_at TEXT NOT NULL,
        started_at TEXT,
        stopped_at TEXT,
        expires_at TEXT NOT NULL,
        UNIQUE (owner_id, workspace_id, name)
      );

      CREATE INDEX development_services_workspace_idx
        ON development_services (owner_id, workspace_id, created_at DESC);

      CREATE INDEX development_services_state_idx
        ON development_services (owner_id, state, updated_at DESC);

      CREATE TABLE development_service_health (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        service_id TEXT NOT NULL REFERENCES development_services (id) ON DELETE CASCADE,
        checked_at TEXT NOT NULL,
        state TEXT NOT NULL,
        http_status INTEGER,
        latency_ms INTEGER,
        detail TEXT NOT NULL
      );

      CREATE INDEX development_service_health_service_idx
        ON development_service_health (service_id, checked_at DESC);

      CREATE TABLE development_databases (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES development_workspaces (id) ON DELETE CASCADE,
        engine TEXT NOT NULL CHECK (engine IN ('sqlite', 'postgres')),
        state TEXT NOT NULL CHECK (state IN ('created', 'ready', 'stopped', 'failed', 'blocked')),
        relative_path TEXT,
        credential_ref TEXT,
        connection_kind TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, workspace_id, engine)
      );

      CREATE TABLE development_test_runs (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES development_workspaces (id) ON DELETE CASCADE,
        process_id TEXT REFERENCES development_processes (id) ON DELETE SET NULL,
        command_id TEXT NOT NULL,
        framework_id TEXT,
        status TEXT NOT NULL CHECK (status IN ('passed', 'failed', 'blocked', 'unavailable')),
        exit_code INTEGER,
        passed_count INTEGER,
        failed_count INTEGER,
        skipped_count INTEGER,
        duration_ms INTEGER,
        output TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE INDEX development_test_runs_workspace_idx
        ON development_test_runs (owner_id, workspace_id, created_at DESC);

      CREATE TABLE development_debug_reports (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES development_workspaces (id) ON DELETE CASCADE,
        service_id TEXT REFERENCES development_services (id) ON DELETE SET NULL,
        source TEXT NOT NULL,
        category TEXT NOT NULL,
        severity TEXT NOT NULL,
        summary TEXT NOT NULL,
        evidence_json TEXT NOT NULL DEFAULT '{}',
        analysis_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL CHECK (status IN ('observed', 'analysed', 'repair_proposed', 'repaired', 'dismissed')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX development_debug_reports_workspace_idx
        ON development_debug_reports (owner_id, workspace_id, created_at DESC);
    `,
  },
  {
    version: 8,
    name: 'isolated_browser_sessions_workflows_and_evidence',
    sql: `
      CREATE TABLE browser_sessions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT REFERENCES development_workspaces (id) ON DELETE SET NULL,
        preview_id TEXT REFERENCES development_previews (id) ON DELETE SET NULL,
        browser_type TEXT NOT NULL DEFAULT 'chromium' CHECK (browser_type = 'chromium'),
        browser_version TEXT,
        status TEXT NOT NULL CHECK (status IN (
          'starting', 'ready', 'busy', 'stopped', 'expired', 'revoked', 'failed'
        )),
        scope TEXT NOT NULL CHECK (scope IN ('preview', 'external')),
        target_origin TEXT NOT NULL,
        execution_policy_json TEXT NOT NULL,
        resource_limits_json TEXT NOT NULL,
        runtime_identifier TEXT,
        current_url TEXT,
        current_title TEXT,
        failure_reason TEXT,
        correlation_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_activity_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        stopped_at TEXT,
        revoked_at TEXT
      );

      CREATE INDEX browser_sessions_owner_updated_idx
        ON browser_sessions (owner_id, updated_at DESC);

      CREATE INDEX browser_sessions_preview_idx
        ON browser_sessions (owner_id, preview_id);

      CREATE TABLE browser_workflows (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        session_id TEXT NOT NULL REFERENCES browser_sessions (id) ON DELETE CASCADE,
        workspace_id TEXT REFERENCES development_workspaces (id) ON DELETE SET NULL,
        preview_id TEXT REFERENCES development_previews (id) ON DELETE SET NULL,
        description TEXT NOT NULL,
        target_origin TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'draft', 'awaiting_approval', 'ready', 'running', 'passed', 'failed',
          'partially_verified', 'blocked', 'cancelled', 'expired'
        )),
        risk TEXT NOT NULL CHECK (risk IN ('low', 'medium', 'high', 'critical')),
        approval_required INTEGER NOT NULL DEFAULT 0 CHECK (approval_required IN (0, 1)),
        timeout_ms INTEGER NOT NULL,
        steps_json TEXT NOT NULL,
        expected_outcomes_json TEXT NOT NULL DEFAULT '[]',
        correlation_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        started_at TEXT,
        completed_at TEXT
      );

      CREATE INDEX browser_workflows_owner_updated_idx
        ON browser_workflows (owner_id, updated_at DESC);

      CREATE INDEX browser_workflows_session_idx
        ON browser_workflows (owner_id, session_id, created_at DESC);

      CREATE TABLE browser_approvals (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workflow_id TEXT NOT NULL REFERENCES browser_workflows (id) ON DELETE CASCADE,
        action TEXT NOT NULL DEFAULT 'browser.workflow.execute',
        payload_hash TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'pending', 'approved', 'rejected', 'expired', 'consumed', 'invalidated'
        )),
        requested_at TEXT NOT NULL,
        decided_at TEXT,
        expires_at TEXT NOT NULL,
        consumed_at TEXT,
        reason TEXT
      );

      CREATE INDEX browser_approvals_owner_status_idx
        ON browser_approvals (owner_id, status, requested_at DESC);

      CREATE INDEX browser_approvals_workflow_idx
        ON browser_approvals (owner_id, workflow_id);

      CREATE TABLE browser_workflow_runs (
        id TEXT PRIMARY KEY,
        workflow_id TEXT NOT NULL REFERENCES browser_workflows (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        session_id TEXT NOT NULL REFERENCES browser_sessions (id) ON DELETE CASCADE,
        status TEXT NOT NULL CHECK (status IN (
          'running', 'passed', 'failed', 'partially_verified', 'blocked', 'cancelled', 'expired'
        )),
        started_at TEXT NOT NULL,
        completed_at TEXT,
        step_results_json TEXT NOT NULL DEFAULT '[]',
        assertions_json TEXT NOT NULL DEFAULT '[]',
        console_json TEXT NOT NULL DEFAULT '[]',
        network_json TEXT NOT NULL DEFAULT '[]',
        page_errors_json TEXT NOT NULL DEFAULT '[]',
        accessibility_json TEXT NOT NULL DEFAULT '[]',
        evidence_json TEXT NOT NULL DEFAULT '[]',
        final_url TEXT,
        final_title TEXT,
        failure_reason TEXT,
        correlation_id TEXT NOT NULL
      );

      CREATE INDEX browser_workflow_runs_owner_idx
        ON browser_workflow_runs (owner_id, workflow_id, started_at DESC);
    `,
  },
  {
    version: 9,
    name: 'multimodal_conversation_attachments',
    sql: `
      CREATE TABLE attachments (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
        message_id TEXT REFERENCES messages (id) ON DELETE SET NULL,
        kind TEXT NOT NULL CHECK (kind IN ('image', 'audio', 'document')),
        original_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
        sha256 TEXT NOT NULL,
        storage_name TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'uploaded', 'processing', 'processed', 'failed', 'removed'
        )),
        extraction_state TEXT NOT NULL CHECK (extraction_state IN (
          'not_applicable', 'extracted', 'provider_native', 'unsupported', 'failed'
        )),
        extracted_text TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        error_code TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      CREATE INDEX attachments_owner_conversation_idx
        ON attachments (owner_id, conversation_id, created_at ASC)
        WHERE deleted_at IS NULL;

      CREATE INDEX attachments_message_idx
        ON attachments (message_id)
        WHERE message_id IS NOT NULL AND deleted_at IS NULL;

      CREATE INDEX attachments_owner_idx ON attachments (owner_id);
    `,
  },
  {
    version: 10,
    name: 'memory_knowledge_lifecycle',
    sql: `
      ALTER TABLE memories ADD COLUMN title TEXT;
      ALTER TABLE memories ADD COLUMN category_detail TEXT;
      ALTER TABLE memories ADD COLUMN importance REAL NOT NULL DEFAULT 0.5
        CHECK (importance >= 0 AND importance <= 1);
      ALTER TABLE memories ADD COLUMN source_reliability REAL NOT NULL DEFAULT 0.5
        CHECK (source_reliability >= 0 AND source_reliability <= 1);
      ALTER TABLE memories ADD COLUMN last_retrieved_at TEXT;
      ALTER TABLE memories ADD COLUMN archived_at TEXT;
      ALTER TABLE memories ADD COLUMN revision_number INTEGER NOT NULL DEFAULT 1;

      UPDATE memories
      SET title = substr(content, 1, 80)
      WHERE title IS NULL;
      UPDATE memories
      SET category_detail = category
      WHERE category_detail IS NULL;

      CREATE INDEX memories_owner_archived_idx
        ON memories (owner_id, archived_at, updated_at DESC)
        WHERE deleted_at IS NULL;
      CREATE INDEX memories_owner_category_detail_idx
        ON memories (owner_id, category_detail)
        WHERE deleted_at IS NULL;

      CREATE TABLE attachment_cleanup_queue (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        attachment_id TEXT NOT NULL REFERENCES attachments (id) ON DELETE CASCADE,
        storage_name TEXT NOT NULL,
        reason TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('pending', 'completed', 'failed')),
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, attachment_id)
      );

      CREATE INDEX attachment_cleanup_queue_state_idx
        ON attachment_cleanup_queue (state, created_at ASC);
      CREATE INDEX attachment_cleanup_queue_owner_idx
        ON attachment_cleanup_queue (owner_id, created_at ASC);
    `,
  },
  {
    version: 11,
    name: 'research_investigations_and_evidence',
    sql: `
      CREATE TABLE research_projects (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        title TEXT NOT NULL,
        objective TEXT NOT NULL,
        research_type TEXT NOT NULL CHECK (research_type IN (
          'factual', 'technical', 'market', 'company', 'product', 'competitor',
          'funding', 'scientific', 'regulatory', 'historical', 'comparative',
          'due_diligence', 'internal_project', 'general'
        )),
        mode TEXT NOT NULL CHECK (mode IN ('internal', 'hybrid')),
        status TEXT NOT NULL CHECK (status IN (
          'draft', 'planned', 'running', 'paused', 'completed', 'failed',
          'cancelled', 'needs_review', 'blocked', 'archived'
        )),
        stage TEXT NOT NULL CHECK (stage IN (
          'created', 'planned', 'internal_knowledge', 'searching', 'retrieving',
          'extracting', 'comparing', 'synthesizing', 'completed', 'blocked',
          'failed', 'cancelled'
        )),
        scope_json TEXT NOT NULL DEFAULT '{}',
        plan_json TEXT NOT NULL DEFAULT '{}',
        progress_json TEXT NOT NULL DEFAULT '{}',
        limitations_json TEXT NOT NULL DEFAULT '[]',
        provider TEXT,
        model TEXT,
        search_provider TEXT,
        parent_research_id TEXT REFERENCES research_projects (id) ON DELETE SET NULL,
        correlation_id TEXT NOT NULL,
        idempotency_key TEXT,
        report_version INTEGER NOT NULL DEFAULT 0,
        cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK (cancel_requested IN (0, 1)),
        error_code TEXT,
        error_detail TEXT,
        started_at TEXT,
        completed_at TEXT,
        cancelled_at TEXT,
        archived_at TEXT,
        deleted_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, idempotency_key)
      );

      CREATE INDEX research_projects_owner_updated_idx
        ON research_projects (owner_id, updated_at DESC)
        WHERE deleted_at IS NULL;
      CREATE INDEX research_projects_owner_status_idx
        ON research_projects (owner_id, status, updated_at DESC)
        WHERE deleted_at IS NULL;
      CREATE INDEX research_projects_parent_idx
        ON research_projects (owner_id, parent_research_id)
        WHERE parent_research_id IS NOT NULL;

      CREATE TABLE research_questions (
        id TEXT PRIMARY KEY,
        research_id TEXT NOT NULL REFERENCES research_projects (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        question TEXT NOT NULL,
        rationale TEXT NOT NULL,
        source_types_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL CHECK (status IN (
          'pending', 'searching', 'answered', 'insufficient', 'conflicting', 'skipped'
        )),
        answer TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (research_id, sequence)
      );

      CREATE INDEX research_questions_research_idx
        ON research_questions (owner_id, research_id, sequence);

      CREATE TABLE research_searches (
        id TEXT PRIMARY KEY,
        research_id TEXT NOT NULL REFERENCES research_projects (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        question_id TEXT REFERENCES research_questions (id) ON DELETE SET NULL,
        query TEXT NOT NULL,
        provider TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'pending', 'running', 'completed', 'failed', 'cancelled'
        )),
        result_count INTEGER NOT NULL DEFAULT 0,
        error_code TEXT,
        started_at TEXT,
        completed_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX research_searches_research_idx
        ON research_searches (owner_id, research_id, created_at);

      CREATE TABLE research_sources (
        id TEXT PRIMARY KEY,
        research_id TEXT NOT NULL REFERENCES research_projects (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        question_id TEXT REFERENCES research_questions (id) ON DELETE SET NULL,
        kind TEXT NOT NULL CHECK (kind IN (
          'web', 'memory', 'project', 'document', 'drive', 'conversation', 'research_report'
        )),
        url TEXT,
        canonical_url TEXT,
        title TEXT NOT NULL,
        publisher TEXT,
        published_at TEXT,
        source_updated_at TEXT,
        retrieved_at TEXT NOT NULL,
        verification TEXT NOT NULL CHECK (verification IN (
          'retrieved', 'search_snippet', 'owner_approved', 'owner_stated',
          'document', 'assistant_unverified', 'internal', 'unavailable'
        )),
        category TEXT NOT NULL CHECK (category IN (
          'government', 'academic', 'official', 'news', 'industry',
          'community', 'reference', 'internal', 'unknown'
        )),
        primary_source INTEGER NOT NULL DEFAULT 0 CHECK (primary_source IN (0, 1)),
        reliability TEXT NOT NULL CHECK (reliability IN (
          'high', 'moderate', 'limited', 'unknown', 'owner_verified'
        )),
        staleness TEXT NOT NULL CHECK (staleness IN (
          'fresh', 'stale', 'unknown', 'not_applicable'
        )),
        suspicious_content INTEGER NOT NULL DEFAULT 0 CHECK (suspicious_content IN (0, 1)),
        assessment_json TEXT NOT NULL DEFAULT '{}',
        excerpt TEXT NOT NULL DEFAULT '',
        content_hash TEXT,
        content_chars INTEGER NOT NULL DEFAULT 0,
        state TEXT NOT NULL CHECK (state IN ('retrieved', 'unavailable', 'rejected', 'internal')),
        error_code TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX research_sources_research_idx
        ON research_sources (owner_id, research_id, created_at);
      CREATE INDEX research_sources_url_idx
        ON research_sources (owner_id, research_id, canonical_url)
        WHERE canonical_url IS NOT NULL;

      CREATE TABLE research_evidence (
        id TEXT PRIMARY KEY,
        research_id TEXT NOT NULL REFERENCES research_projects (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        source_id TEXT NOT NULL REFERENCES research_sources (id) ON DELETE CASCADE,
        question_id TEXT REFERENCES research_questions (id) ON DELETE SET NULL,
        claim TEXT NOT NULL,
        excerpt TEXT NOT NULL,
        location TEXT NOT NULL,
        extraction_method TEXT NOT NULL,
        verification_state TEXT NOT NULL CHECK (verification_state IN (
          'unverified', 'corroborated', 'single_source', 'conflicting', 'internal'
        )),
        confidence TEXT NOT NULL CHECK (confidence IN ('high', 'moderate', 'low', 'unknown')),
        created_at TEXT NOT NULL
      );

      CREATE INDEX research_evidence_research_idx
        ON research_evidence (owner_id, research_id, created_at);
      CREATE INDEX research_evidence_source_idx
        ON research_evidence (owner_id, source_id);

      CREATE TABLE research_findings (
        id TEXT PRIMARY KEY,
        research_id TEXT NOT NULL REFERENCES research_projects (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        question_id TEXT REFERENCES research_questions (id) ON DELETE SET NULL,
        statement TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'corroborated', 'single_source', 'conflicting', 'insufficient'
        )),
        confidence TEXT NOT NULL CHECK (confidence IN ('high', 'moderate', 'low', 'unknown')),
        evidence_ids_json TEXT NOT NULL DEFAULT '[]',
        conflict_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX research_findings_research_idx
        ON research_findings (owner_id, research_id, created_at);

      CREATE TABLE research_citations (
        id TEXT PRIMARY KEY,
        research_id TEXT NOT NULL REFERENCES research_projects (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        evidence_id TEXT NOT NULL REFERENCES research_evidence (id) ON DELETE CASCADE,
        source_id TEXT NOT NULL REFERENCES research_sources (id) ON DELETE CASCADE,
        claim TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (research_id, evidence_id, source_id)
      );

      CREATE INDEX research_citations_research_idx
        ON research_citations (owner_id, research_id, created_at);

      CREATE TABLE research_reports (
        id TEXT PRIMARY KEY,
        research_id TEXT NOT NULL REFERENCES research_projects (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        markdown TEXT NOT NULL,
        findings_json TEXT NOT NULL DEFAULT '[]',
        limitations_json TEXT NOT NULL DEFAULT '[]',
        citations_json TEXT NOT NULL DEFAULT '[]',
        generated_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (research_id, version)
      );

      CREATE INDEX research_reports_research_idx
        ON research_reports (owner_id, research_id, version DESC);

      CREATE TABLE research_events (
        id TEXT PRIMARY KEY,
        research_id TEXT NOT NULL REFERENCES research_projects (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        topic TEXT NOT NULL,
        stage TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}',
        correlation_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX research_events_research_idx
        ON research_events (owner_id, research_id, created_at);
    `,
  },
  {
    version: 12,
    name: 'multi_stage_investigation_graph',
    sql: `
      ALTER TABLE research_projects ADD COLUMN pause_requested INTEGER NOT NULL DEFAULT 0;

      ALTER TABLE research_questions ADD COLUMN stage_id TEXT;
      ALTER TABLE research_questions ADD COLUMN parent_question_id TEXT;
      ALTER TABLE research_questions ADD COLUMN gap_id TEXT;
      ALTER TABLE research_questions ADD COLUMN followup_round INTEGER NOT NULL DEFAULT 0;

      ALTER TABLE research_findings ADD COLUMN confidence_label TEXT NOT NULL DEFAULT 'unverified';
      ALTER TABLE research_findings ADD COLUMN assessment_json TEXT NOT NULL DEFAULT '{}';

      CREATE TABLE research_stages (
        id TEXT PRIMARY KEY,
        research_id TEXT NOT NULL REFERENCES research_projects (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        key TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN (
          'landscape', 'investigation', 'verification', 'follow_up', 'comparison', 'synthesis'
        )),
        title TEXT NOT NULL,
        objective TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'pending', 'running', 'paused', 'completed', 'failed', 'blocked', 'skipped', 'cancelled'
        )),
        dependencies_json TEXT NOT NULL DEFAULT '[]',
        started_at TEXT,
        completed_at TEXT,
        error_code TEXT,
        error_detail TEXT,
        attempt INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (research_id, key)
      );

      CREATE INDEX research_stages_research_idx
        ON research_stages (owner_id, research_id, sequence);

      CREATE TABLE research_stage_questions (
        research_id TEXT NOT NULL REFERENCES research_projects (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        stage_id TEXT NOT NULL REFERENCES research_stages (id) ON DELETE CASCADE,
        question_id TEXT NOT NULL REFERENCES research_questions (id) ON DELETE CASCADE,
        PRIMARY KEY (stage_id, question_id)
      );

      CREATE INDEX research_stage_questions_question_idx
        ON research_stage_questions (owner_id, research_id, question_id);

      CREATE TABLE research_gaps (
        id TEXT PRIMARY KEY,
        research_id TEXT NOT NULL REFERENCES research_projects (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        stage_id TEXT REFERENCES research_stages (id) ON DELETE SET NULL,
        question_id TEXT REFERENCES research_questions (id) ON DELETE SET NULL,
        finding_id TEXT REFERENCES research_findings (id) ON DELETE SET NULL,
        kind TEXT NOT NULL CHECK (kind IN (
          'no_evidence', 'single_source', 'conflicting', 'missing_date', 'stale',
          'missing_official', 'unsupported_numeric', 'missing_geographic',
          'missing_eligibility', 'missing_effective_date', 'assumption_dependency'
        )),
        importance TEXT NOT NULL CHECK (importance IN ('high', 'medium', 'low')),
        status TEXT NOT NULL CHECK (status IN ('open', 'resolved', 'dismissed')),
        reason TEXT NOT NULL,
        recommended_followup TEXT NOT NULL,
        evidence_ids_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE UNIQUE INDEX research_gaps_identity_idx
        ON research_gaps (
          research_id, kind, COALESCE(question_id, ''), COALESCE(finding_id, '')
        );
      CREATE INDEX research_gaps_research_idx
        ON research_gaps (owner_id, research_id, status, importance);

      CREATE TABLE research_budgets (
        research_id TEXT PRIMARY KEY REFERENCES research_projects (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        limits_json TEXT NOT NULL,
        used_json TEXT NOT NULL,
        exhausted_reason TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE research_source_relations (
        id TEXT PRIMARY KEY,
        research_id TEXT NOT NULL REFERENCES research_projects (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        left_source_id TEXT NOT NULL REFERENCES research_sources (id) ON DELETE CASCADE,
        right_source_id TEXT NOT NULL REFERENCES research_sources (id) ON DELETE CASCADE,
        relation TEXT NOT NULL CHECK (relation IN (
          'independent', 'repeated_publication', 'shared_origin', 'unknown'
        )),
        rationale TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (research_id, left_source_id, right_source_id)
      );

      CREATE INDEX research_source_relations_research_idx
        ON research_source_relations (owner_id, research_id, relation);
    `,
  },

  {
    version: 13,
    name: 'knowledge_intelligence',
    sql: `
      ALTER TABLE document_chunks ADD COLUMN heading TEXT;
      ALTER TABLE document_chunks ADD COLUMN section_path TEXT;
      ALTER TABLE document_chunks ADD COLUMN char_start INTEGER;
      ALTER TABLE document_chunks ADD COLUMN char_end INTEGER;
      ALTER TABLE document_chunks ADD COLUMN metadata_json TEXT NOT NULL DEFAULT '{}';

      CREATE TABLE knowledge_relationships (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        source_kind TEXT NOT NULL CHECK (source_kind IN (
          'memory', 'project', 'document', 'drive', 'conversation', 'research', 'research_evidence'
        )),
        source_id TEXT NOT NULL,
        target_kind TEXT NOT NULL CHECK (target_kind IN (
          'memory', 'project', 'document', 'drive', 'conversation', 'research', 'research_evidence'
        )),
        target_id TEXT NOT NULL,
        relationship_type TEXT NOT NULL CHECK (relationship_type IN (
          'supports', 'contradicts', 'updates', 'supersedes', 'references',
          'belongs_to_project', 'derived_from', 'related_to', 'depends_on',
          'historical_version_of'
        )),
        provenance TEXT NOT NULL,
        verification_state TEXT NOT NULL CHECK (verification_state IN (
          'inferred', 'confirmed', 'rejected'
        )),
        evidence_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, source_kind, source_id, target_kind, target_id, relationship_type)
      );

      CREATE INDEX knowledge_relationships_source_idx
        ON knowledge_relationships (owner_id, source_kind, source_id);
      CREATE INDEX knowledge_relationships_target_idx
        ON knowledge_relationships (owner_id, target_kind, target_id);
      CREATE INDEX knowledge_relationships_type_idx
        ON knowledge_relationships (owner_id, relationship_type);

      CREATE TABLE knowledge_entities (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        entity_type TEXT NOT NULL CHECK (entity_type IN (
          'project', 'organisation', 'product', 'person', 'document', 'research_topic',
          'technology', 'funding_programme', 'concept'
        )),
        canonical_name TEXT NOT NULL,
        normalized_name TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('provisional', 'confirmed', 'merged', 'rejected')),
        attributes_json TEXT NOT NULL DEFAULT '{}',
        provenance TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, entity_type, normalized_name)
      );

      CREATE INDEX knowledge_entities_owner_idx
        ON knowledge_entities (owner_id, entity_type, status);
      CREATE INDEX knowledge_entities_name_idx
        ON knowledge_entities (owner_id, normalized_name);

      CREATE TABLE knowledge_entity_aliases (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        entity_id TEXT NOT NULL REFERENCES knowledge_entities (id) ON DELETE CASCADE,
        alias TEXT NOT NULL,
        normalized_alias TEXT NOT NULL,
        provenance TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, normalized_alias, entity_id)
      );

      CREATE INDEX knowledge_entity_aliases_lookup_idx
        ON knowledge_entity_aliases (owner_id, normalized_alias);
      CREATE INDEX knowledge_entity_aliases_entity_idx
        ON knowledge_entity_aliases (owner_id, entity_id);

      CREATE TABLE knowledge_entity_links (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        entity_id TEXT NOT NULL REFERENCES knowledge_entities (id) ON DELETE CASCADE,
        source_kind TEXT NOT NULL CHECK (source_kind IN (
          'memory', 'project', 'document', 'drive', 'conversation', 'research', 'research_evidence'
        )),
        source_id TEXT NOT NULL,
        relationship TEXT NOT NULL CHECK (relationship IN ('mentions', 'about', 'belongs_to')),
        provenance TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, entity_id, source_kind, source_id, relationship)
      );

      CREATE INDEX knowledge_entity_links_source_idx
        ON knowledge_entity_links (owner_id, source_kind, source_id);
      CREATE INDEX knowledge_entity_links_entity_idx
        ON knowledge_entity_links (owner_id, entity_id);

      CREATE TABLE knowledge_embeddings (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        source_kind TEXT NOT NULL CHECK (source_kind IN (
          'memory', 'project', 'document', 'drive', 'conversation', 'research', 'research_evidence'
        )),
        source_id TEXT NOT NULL,
        chunk_id TEXT,
        model TEXT NOT NULL,
        model_version TEXT NOT NULL,
        dimensions INTEGER NOT NULL,
        vector_json TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'ready', 'failed', 'stale')),
        error_code TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE UNIQUE INDEX knowledge_embeddings_identity_idx
        ON knowledge_embeddings (
          owner_id, source_kind, source_id, COALESCE(chunk_id, ''), model
        );
      CREATE INDEX knowledge_embeddings_owner_idx
        ON knowledge_embeddings (owner_id, model, status);

      CREATE TABLE knowledge_conflicts (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        left_kind TEXT NOT NULL CHECK (left_kind IN (
          'memory', 'project', 'document', 'drive', 'conversation', 'research', 'research_evidence'
        )),
        left_id TEXT NOT NULL,
        right_kind TEXT NOT NULL CHECK (right_kind IN (
          'memory', 'project', 'document', 'drive', 'conversation', 'research', 'research_evidence'
        )),
        right_id TEXT NOT NULL,
        conflict_type TEXT NOT NULL CHECK (conflict_type IN (
          'direct_contradiction', 'competing_value', 'different_period',
          'different_definition', 'updated_information', 'unresolved_disagreement',
          'apparent_missing_context'
        )),
        subject TEXT NOT NULL,
        reason TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('open', 'resolved', 'dismissed')),
        provenance TEXT NOT NULL,
        evidence_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, left_kind, left_id, right_kind, right_id, conflict_type)
      );

      CREATE INDEX knowledge_conflicts_owner_idx
        ON knowledge_conflicts (owner_id, status, conflict_type);
      CREATE INDEX knowledge_conflicts_left_idx
        ON knowledge_conflicts (owner_id, left_kind, left_id);

      CREATE TABLE knowledge_retrieval_audit (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        conversation_id TEXT,
        request_id TEXT,
        query_hash TEXT NOT NULL,
        query_length INTEGER NOT NULL,
        strategy TEXT NOT NULL,
        source_counts_json TEXT NOT NULL DEFAULT '{}',
        result_count INTEGER NOT NULL,
        context_chars INTEGER NOT NULL,
        conflict_count INTEGER NOT NULL,
        missing_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE INDEX knowledge_retrieval_audit_owner_idx
        ON knowledge_retrieval_audit (owner_id, created_at DESC);
    `,
  },
  {
    version: 14,
    name: 'owner_accounts_and_google_integrations',
    sql: `
      CREATE TABLE owner_profiles (
        owner_id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        username_normalized TEXT NOT NULL UNIQUE,
        email TEXT NOT NULL,
        email_normalized TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        preferred_name TEXT,
        avatar_data_url TEXT,
        time_zone TEXT NOT NULL DEFAULT 'UTC',
        language TEXT NOT NULL DEFAULT 'en',
        date_format TEXT NOT NULL DEFAULT 'auto' CHECK (date_format IN ('auto', 'iso', 'dmy', 'mdy')),
        time_format TEXT NOT NULL DEFAULT 'auto' CHECK (time_format IN ('auto', '12h', '24h')),
        notification_preferences_json TEXT NOT NULL DEFAULT '{}',
        security_preferences_json TEXT NOT NULL DEFAULT '{}',
        password_hash TEXT,
        role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner')),
        status TEXT NOT NULL DEFAULT 'pending_enrollment' CHECK (status IN (
          'pending_enrollment', 'active', 'suspended'
        )),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_login_at TEXT,
        password_changed_at TEXT
      );

      CREATE TABLE account_events (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        outcome TEXT NOT NULL CHECK (outcome IN ('success', 'failure', 'denied', 'info')),
        request_id TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE INDEX account_events_owner_idx
        ON account_events (owner_id, created_at DESC);

      CREATE TABLE google_oauth_config (
        id TEXT PRIMARY KEY CHECK (id = 'default'),
        client_id TEXT NOT NULL,
        client_secret_ciphertext TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'configured_unverified', 'verified', 'invalid'
        )),
        last_verified_at TEXT,
        last_error_code TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE google_connections (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL UNIQUE,
        account_subject TEXT NOT NULL,
        account_email TEXT,
        account_name TEXT,
        account_picture TEXT,
        scopes TEXT NOT NULL,
        token_ciphertext TEXT NOT NULL,
        token_expires_at TEXT,
        connected_at TEXT NOT NULL,
        last_verified_at TEXT,
        last_error_code TEXT,
        revoked_at TEXT
      );

      CREATE INDEX google_connections_owner_idx
        ON google_connections (owner_id, revoked_at);

      CREATE TABLE google_service_connections (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        connection_id TEXT NOT NULL REFERENCES google_connections (id) ON DELETE CASCADE,
        service_id TEXT NOT NULL,
        scopes TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'connected_unverified', 'connected', 'permission_insufficient', 'expired', 'revoked', 'error'
        )),
        connected_at TEXT NOT NULL,
        last_verified_at TEXT,
        last_error_code TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        UNIQUE (owner_id, service_id)
      );

      CREATE INDEX google_service_connections_owner_idx
        ON google_service_connections (owner_id, status);

      CREATE TABLE google_oauth_states (
        state_hash TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        service_id TEXT NOT NULL,
        code_verifier TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        scopes TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        consumed_at TEXT
      );

      CREATE INDEX google_oauth_states_owner_idx
        ON google_oauth_states (owner_id, service_id, expires_at);
    `,
  },
  {
    version: 15,
    name: 'durable_jobs_schedules_notifications_waterflow',
    sql: `
      CREATE TABLE job_schedules (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        job_type TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        payload_json TEXT NOT NULL DEFAULT '{}',
        schedule_kind TEXT NOT NULL CHECK (schedule_kind IN (
          'once', 'hourly', 'daily', 'weekly', 'monthly', 'interval'
        )),
        interval_minutes INTEGER,
        time_of_day TEXT,
        day_of_week INTEGER,
        day_of_month INTEGER,
        timezone TEXT NOT NULL,
        start_at TEXT NOT NULL,
        end_at TEXT,
        next_run_at TEXT,
        last_run_at TEXT,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN (
          'active', 'paused', 'cancelled', 'completed', 'error'
        )),
        missed_policy TEXT NOT NULL DEFAULT 'run_once' CHECK (missed_policy IN (
          'skip', 'run_once', 'fail'
        )),
        priority INTEGER NOT NULL DEFAULT 50 CHECK (priority BETWEEN 0 AND 100),
        max_retries INTEGER NOT NULL DEFAULT 3 CHECK (max_retries BETWEEN 0 AND 10),
        timeout_ms INTEGER NOT NULL DEFAULT 60000 CHECK (timeout_ms BETWEEN 1000 AND 900000),
        approval_required INTEGER NOT NULL DEFAULT 0,
        notify_on TEXT NOT NULL DEFAULT 'always' CHECK (notify_on IN (
          'always', 'failure', 'never'
        )),
        last_error_code TEXT,
        last_error_detail TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, id)
      );

      CREATE INDEX job_schedules_owner_status_idx
        ON job_schedules (owner_id, status, next_run_at);
      CREATE INDEX job_schedules_due_idx
        ON job_schedules (status, next_run_at);

      CREATE TABLE jobs (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        job_type TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        payload_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN (
          'pending', 'queued', 'running', 'completed', 'failed', 'cancelled',
          'paused', 'retry_waiting', 'expired', 'awaiting_approval', 'blocked'
        )),
        priority INTEGER NOT NULL DEFAULT 50 CHECK (priority BETWEEN 0 AND 100),
        scheduled_for TEXT NOT NULL,
        available_at TEXT NOT NULL,
        expires_at TEXT,
        started_at TEXT,
        completed_at TEXT,
        failed_at TEXT,
        cancelled_at TEXT,
        paused_at TEXT,
        paused_from_status TEXT,
        attempt_count INTEGER NOT NULL DEFAULT 0,
        max_retries INTEGER NOT NULL DEFAULT 3 CHECK (max_retries BETWEEN 0 AND 10),
        timeout_ms INTEGER NOT NULL DEFAULT 60000 CHECK (timeout_ms BETWEEN 1000 AND 900000),
        last_error_code TEXT,
        last_error_detail TEXT,
        result_summary TEXT,
        result_json TEXT,
        conversation_id TEXT,
        project_id TEXT,
        required_permissions_json TEXT NOT NULL DEFAULT '[]',
        approval_required INTEGER NOT NULL DEFAULT 0,
        approval_status TEXT NOT NULL DEFAULT 'not_required' CHECK (approval_status IN (
          'not_required', 'pending', 'approved', 'rejected', 'expired', 'consumed'
        )),
        approval_hash TEXT,
        approval_requested_at TEXT,
        approval_decided_at TEXT,
        approval_expires_at TEXT,
        approval_reason TEXT,
        idempotency_key TEXT,
        schedule_id TEXT REFERENCES job_schedules (id) ON DELETE SET NULL,
        notify_on TEXT NOT NULL DEFAULT 'always' CHECK (notify_on IN (
          'always', 'failure', 'never'
        )),
        lease_expires_at TEXT,
        worker_id TEXT,
        cancel_requested INTEGER NOT NULL DEFAULT 0,
        dead_lettered INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, idempotency_key)
      );

      CREATE INDEX jobs_owner_status_idx
        ON jobs (owner_id, status, available_at);
      CREATE INDEX jobs_owner_created_idx
        ON jobs (owner_id, created_at DESC);
      CREATE INDEX jobs_owner_scheduled_idx
        ON jobs (owner_id, scheduled_for);
      CREATE INDEX jobs_claim_idx
        ON jobs (status, available_at, priority DESC, scheduled_for);
      CREATE INDEX jobs_lease_idx
        ON jobs (status, lease_expires_at);

      CREATE TABLE job_events (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        job_id TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
        event_type TEXT NOT NULL,
        detail_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE INDEX job_events_job_idx
        ON job_events (job_id, created_at DESC);

      CREATE TABLE job_schedule_runs (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        schedule_id TEXT NOT NULL REFERENCES job_schedules (id) ON DELETE CASCADE,
        scheduled_for TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'queued', 'missed', 'skipped', 'failed', 'completed'
        )),
        job_id TEXT,
        detail TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (schedule_id, scheduled_for)
      );

      CREATE INDEX job_schedule_runs_schedule_idx
        ON job_schedule_runs (schedule_id, scheduled_for DESC);
      CREATE INDEX job_schedule_runs_owner_idx
        ON job_schedule_runs (owner_id, status, scheduled_for DESC);

      CREATE TABLE notifications (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        category TEXT NOT NULL CHECK (category IN (
          'job', 'schedule', 'research', 'google', 'security', 'account',
          'reminder', 'briefing', 'goal', 'project', 'system'
        )),
        priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN (
          'low', 'normal', 'high', 'critical'
        )),
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        related_job_id TEXT,
        related_schedule_id TEXT,
        action_href TEXT,
        dedupe_key TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        read_at TEXT,
        archived_at TEXT,
        expires_at TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, dedupe_key)
      );

      CREATE INDEX notifications_owner_created_idx
        ON notifications (owner_id, created_at DESC);
      CREATE INDEX notifications_owner_unread_idx
        ON notifications (owner_id, read_at, archived_at, created_at DESC);
      CREATE INDEX notifications_owner_category_idx
        ON notifications (owner_id, category, priority, created_at DESC);
      CREATE INDEX notifications_retention_idx
        ON notifications (expires_at);

      CREATE TABLE notification_deliveries (
        id TEXT PRIMARY KEY,
        notification_id TEXT NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        channel TEXT NOT NULL CHECK (channel IN ('in_app', 'browser', 'email')),
        status TEXT NOT NULL CHECK (status IN ('pending', 'delivered', 'failed', 'unavailable')),
        attempt_count INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        delivered_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (notification_id, channel)
      );

      CREATE INDEX notification_deliveries_pending_idx
        ON notification_deliveries (owner_id, channel, status, created_at);

      CREATE TABLE notification_settings (
        owner_id TEXT PRIMARY KEY,
        in_app_enabled INTEGER NOT NULL DEFAULT 1,
        browser_enabled INTEGER NOT NULL DEFAULT 0,
        email_enabled INTEGER NOT NULL DEFAULT 0,
        categories_json TEXT NOT NULL DEFAULT '{}',
        retention_days INTEGER NOT NULL DEFAULT 90 CHECK (retention_days BETWEEN 1 AND 3650),
        updated_at TEXT NOT NULL
      );

      CREATE TABLE waterflow_outbox (
        event_id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        topic TEXT NOT NULL,
        source TEXT NOT NULL,
        destination_module TEXT,
        job_id TEXT,
        occurred_at TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
          'pending', 'delivering', 'delivered', 'failed', 'dead_letter'
        )),
        attempt_count INTEGER NOT NULL DEFAULT 0,
        next_attempt_at TEXT NOT NULL,
        last_error TEXT,
        delivered_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX waterflow_outbox_due_idx
        ON waterflow_outbox (status, next_attempt_at);
      CREATE INDEX waterflow_outbox_owner_idx
        ON waterflow_outbox (owner_id, occurred_at DESC);
      CREATE INDEX waterflow_outbox_job_idx
        ON waterflow_outbox (job_id, occurred_at DESC);

      CREATE TABLE job_worker_state (
        id TEXT PRIMARY KEY CHECK (id = 'default'),
        state TEXT NOT NULL DEFAULT 'disabled' CHECK (state IN (
          'disabled', 'running', 'stopping', 'error'
        )),
        worker_id TEXT,
        last_tick_at TEXT,
        last_error TEXT,
        processed_count INTEGER NOT NULL DEFAULT 0,
        started_at TEXT,
        updated_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 16,
    name: 'job_dependencies',
    sql: `
      ALTER TABLE jobs ADD COLUMN depends_on_json TEXT NOT NULL DEFAULT '[]';

      CREATE TABLE job_dependencies (
        owner_id TEXT NOT NULL,
        job_id TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
        depends_on_job_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (job_id, depends_on_job_id)
      );

      CREATE INDEX job_dependencies_job_idx ON job_dependencies (job_id);
      CREATE INDEX job_dependencies_parent_idx ON job_dependencies (depends_on_job_id);
    `,
  },
  {
    version: 17,
    name: 'google_digital_verifications',
    sql: `
      CREATE TABLE google_digital_verifications (
        owner_id TEXT NOT NULL,
        provider_id TEXT NOT NULL,
        status TEXT NOT NULL,
        detail TEXT NOT NULL,
        verified_at TEXT,
        last_error_code TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL,
        PRIMARY KEY (owner_id, provider_id)
      );
    `,
  },
  {
    version: 18,
    name: 'skillforge_skills_versions_runs_and_evidence',
    sql: `
      CREATE TABLE skillforge_skills (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        category TEXT NOT NULL,
        lifecycle_status TEXT NOT NULL,
        active_version_id TEXT,
        latest_version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      CREATE UNIQUE INDEX skillforge_skills_owner_name_idx
        ON skillforge_skills (owner_id, name) WHERE deleted_at IS NULL;
      CREATE INDEX skillforge_skills_owner_status_idx
        ON skillforge_skills (owner_id, lifecycle_status, updated_at DESC);

      CREATE TABLE skillforge_skill_versions (
        id TEXT PRIMARY KEY,
        skill_id TEXT NOT NULL REFERENCES skillforge_skills (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        status TEXT NOT NULL,
        manifest_json TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        source_json TEXT NOT NULL DEFAULT '{}',
        provenance_json TEXT NOT NULL DEFAULT '{}',
        permissions_json TEXT NOT NULL DEFAULT '[]',
        validation_json TEXT NOT NULL DEFAULT '{}',
        test_results_json TEXT NOT NULL DEFAULT '[]',
        validation_expires_at TEXT,
        approval_reference TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        activated_at TEXT,
        suspended_at TEXT,
        deprecated_at TEXT,
        UNIQUE (skill_id, version)
      );

      CREATE INDEX skillforge_versions_skill_idx
        ON skillforge_skill_versions (skill_id, version DESC);
      CREATE INDEX skillforge_versions_owner_status_idx
        ON skillforge_skill_versions (owner_id, status, updated_at DESC);

      CREATE TABLE skillforge_skill_runs (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        skill_id TEXT NOT NULL REFERENCES skillforge_skills (id) ON DELETE CASCADE,
        version_id TEXT NOT NULL REFERENCES skillforge_skill_versions (id) ON DELETE CASCADE,
        skill_version INTEGER NOT NULL,
        job_id TEXT,
        plan_id TEXT,
        task_id TEXT,
        status TEXT NOT NULL,
        input_json TEXT NOT NULL DEFAULT '{}',
        output_json TEXT,
        error_code TEXT,
        error_detail TEXT,
        evidence_json TEXT NOT NULL DEFAULT '{}',
        started_at TEXT,
        completed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX skillforge_runs_owner_idx
        ON skillforge_skill_runs (owner_id, created_at DESC);
      CREATE INDEX skillforge_runs_skill_idx
        ON skillforge_skill_runs (skill_id, created_at DESC);

      CREATE TABLE skillforge_gap_reports (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        request_text TEXT NOT NULL,
        result_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX skillforge_gaps_owner_idx
        ON skillforge_gap_reports (owner_id, created_at DESC);

      CREATE TABLE skillforge_research (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        skill_id TEXT NOT NULL REFERENCES skillforge_skills (id) ON DELETE CASCADE,
        version_id TEXT NOT NULL REFERENCES skillforge_skill_versions (id) ON DELETE CASCADE,
        research_id TEXT NOT NULL,
        objective TEXT NOT NULL,
        status TEXT NOT NULL,
        sources_json TEXT NOT NULL DEFAULT '[]',
        specification_json TEXT NOT NULL DEFAULT '{}',
        assumptions_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX skillforge_research_skill_idx
        ON skillforge_research (skill_id, created_at DESC);

      CREATE TABLE skillforge_events (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        skill_id TEXT NOT NULL,
        version INTEGER,
        event_type TEXT NOT NULL,
        actor TEXT NOT NULL,
        detail_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE INDEX skillforge_events_owner_idx
        ON skillforge_events (owner_id, created_at DESC);
      CREATE INDEX skillforge_events_skill_idx
        ON skillforge_events (skill_id, created_at DESC);
    `,
  },
  {
    version: 19,
    name: 'vigil_incidents_anomalies_responses_and_security_evidence',
    sql: `
      CREATE TABLE vigil_incidents (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        severity TEXT NOT NULL CHECK (severity IN ('info', 'low', 'medium', 'high', 'critical')),
        status TEXT NOT NULL CHECK (status IN (
          'detected', 'open', 'investigating', 'contained', 'resolved', 'closed',
          'false_positive', 'reopened', 'escalated'
        )),
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        detection_rule_id TEXT,
        grouping_key TEXT NOT NULL,
        affected_resources_json TEXT NOT NULL DEFAULT '[]',
        source_event_ids_json TEXT NOT NULL DEFAULT '[]',
        assigned_owner TEXT,
        recommended_containment_json TEXT NOT NULL DEFAULT '[]',
        false_positive_reason TEXT,
        resolution_summary TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        detected_at TEXT NOT NULL,
        closed_at TEXT
      );

      CREATE UNIQUE INDEX vigil_incidents_active_group_idx
        ON vigil_incidents (owner_id, grouping_key)
        WHERE status NOT IN ('closed', 'false_positive');
      CREATE INDEX vigil_incidents_owner_status_idx
        ON vigil_incidents (owner_id, status, updated_at DESC);
      CREATE INDEX vigil_incidents_owner_severity_idx
        ON vigil_incidents (owner_id, severity, updated_at DESC);

      CREATE TABLE vigil_incident_timeline (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        incident_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        actor TEXT NOT NULL,
        message TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE INDEX vigil_timeline_incident_idx
        ON vigil_incident_timeline (owner_id, incident_id, created_at ASC);

      CREATE TABLE vigil_anomalies (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        rule_id TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        severity TEXT NOT NULL CHECK (severity IN ('info', 'low', 'medium', 'high', 'critical')),
        confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
        window_start TEXT NOT NULL,
        window_end TEXT NOT NULL,
        threshold INTEGER NOT NULL,
        observed_count INTEGER NOT NULL,
        grouping_key TEXT NOT NULL,
        affected_resource TEXT NOT NULL,
        evidence_json TEXT NOT NULL DEFAULT '[]',
        recommended_response TEXT NOT NULL,
        false_positive_considerations TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('open', 'grouped', 'dismissed')),
        incident_id TEXT,
        detected_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, fingerprint)
      );

      CREATE INDEX vigil_anomalies_owner_idx
        ON vigil_anomalies (owner_id, detected_at DESC);
      CREATE INDEX vigil_anomalies_incident_idx
        ON vigil_anomalies (owner_id, incident_id);

      CREATE TABLE vigil_responses (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        incident_id TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        job_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'requested', 'running', 'completed', 'failed', 'rejected', 'cancelled'
        )),
        detail TEXT NOT NULL,
        error_code TEXT,
        error_detail TEXT,
        requested_at TEXT NOT NULL,
        completed_at TEXT,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, job_id)
      );

      CREATE INDEX vigil_responses_owner_idx
        ON vigil_responses (owner_id, requested_at DESC);
      CREATE INDEX vigil_responses_incident_idx
        ON vigil_responses (owner_id, incident_id, requested_at DESC);

      CREATE TABLE vigil_dependency_scans (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('completed', 'failed')),
        source TEXT NOT NULL,
        lockfile_hash TEXT,
        package_count INTEGER NOT NULL DEFAULT 0,
        critical INTEGER NOT NULL DEFAULT 0,
        high INTEGER NOT NULL DEFAULT 0,
        moderate INTEGER NOT NULL DEFAULT 0,
        low INTEGER NOT NULL DEFAULT 0,
        info INTEGER NOT NULL DEFAULT 0,
        total INTEGER NOT NULL DEFAULT 0,
        vulnerabilities_json TEXT NOT NULL DEFAULT '[]',
        advisory_source TEXT NOT NULL,
        scanned_at TEXT NOT NULL,
        duration_ms INTEGER NOT NULL,
        error_code TEXT,
        error_detail TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX vigil_dependency_scans_owner_idx
        ON vigil_dependency_scans (owner_id, scanned_at DESC);

      CREATE TABLE vigil_posture_snapshots (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        overall_status TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        controls_json TEXT NOT NULL DEFAULT '[]',
        generated_at TEXT NOT NULL
      );

      CREATE INDEX vigil_posture_owner_idx
        ON vigil_posture_snapshots (owner_id, generated_at DESC);

      CREATE TABLE vigil_settings (
        owner_id TEXT PRIMARY KEY,
        event_retention_days INTEGER NOT NULL DEFAULT 365,
        anomaly_retention_days INTEGER NOT NULL DEFAULT 90,
        dependency_retention_days INTEGER NOT NULL DEFAULT 365,
        monitoring_enabled INTEGER NOT NULL DEFAULT 1,
        notification_dedupe_minutes INTEGER NOT NULL DEFAULT 60,
        thresholds_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 20,
    name: 'multimodal_image_assets_and_versions',
    sql: `
      CREATE TABLE multimodal_asset_metadata (
        attachment_id TEXT PRIMARY KEY REFERENCES attachments (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        origin TEXT NOT NULL CHECK (origin IN ('upload', 'generated', 'edited', 'audio_output')),
        provider TEXT,
        model TEXT,
        prompt TEXT,
        aspect_ratio TEXT,
        parent_attachment_id TEXT,
        root_attachment_id TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
        generation_job_id TEXT,
        generation_output_index INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL CHECK (status IN ('ready', 'deleted')),
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX multimodal_asset_owner_created_idx
        ON multimodal_asset_metadata (owner_id, created_at DESC);
      CREATE INDEX multimodal_asset_parent_idx
        ON multimodal_asset_metadata (owner_id, parent_attachment_id);
      CREATE INDEX multimodal_asset_root_idx
        ON multimodal_asset_metadata (owner_id, root_attachment_id, version ASC);
      CREATE UNIQUE INDEX multimodal_asset_generation_output_idx
        ON multimodal_asset_metadata (owner_id, generation_job_id, generation_output_index)
        WHERE generation_job_id IS NOT NULL;
    `,
  },
  {
    version: 21,
    name: 'creative_studio_projects_brand_kits_compositions_exports',
    sql: `
      CREATE TABLE studio_brand_kits (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        name TEXT NOT NULL,
        logo_attachment_id TEXT REFERENCES attachments (id) ON DELETE SET NULL,
        primary_color TEXT NOT NULL,
        secondary_color TEXT NOT NULL,
        heading_font TEXT NOT NULL,
        body_font TEXT NOT NULL,
        guidance TEXT NOT NULL DEFAULT '',
        layout_preferences_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      CREATE INDEX studio_brand_kits_owner_idx
        ON studio_brand_kits (owner_id, updated_at DESC)
        WHERE deleted_at IS NULL;

      CREATE TABLE studio_projects (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        brief TEXT NOT NULL DEFAULT '',
        conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE RESTRICT,
        brand_kit_id TEXT REFERENCES studio_brand_kits (id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        archived_at TEXT,
        deleted_at TEXT
      );

      CREATE INDEX studio_projects_owner_updated_idx
        ON studio_projects (owner_id, updated_at DESC)
        WHERE deleted_at IS NULL;
      CREATE INDEX studio_projects_owner_status_idx
        ON studio_projects (owner_id, status, updated_at DESC)
        WHERE deleted_at IS NULL;
      CREATE UNIQUE INDEX studio_projects_conversation_idx
        ON studio_projects (owner_id, conversation_id)
        WHERE deleted_at IS NULL;

      CREATE TABLE studio_project_assets (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES studio_projects (id) ON DELETE CASCADE,
        attachment_id TEXT NOT NULL REFERENCES attachments (id) ON DELETE CASCADE,
        role TEXT NOT NULL DEFAULT 'source' CHECK (role IN ('source', 'output')),
        created_at TEXT NOT NULL,
        UNIQUE (project_id, attachment_id)
      );

      CREATE INDEX studio_project_assets_project_idx
        ON studio_project_assets (project_id, created_at DESC);
      CREATE INDEX studio_project_assets_attachment_idx
        ON studio_project_assets (owner_id, attachment_id);

      CREATE TABLE studio_compositions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES studio_projects (id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        current_version INTEGER NOT NULL DEFAULT 1 CHECK (current_version >= 1),
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        background_color TEXT NOT NULL,
        document_json TEXT NOT NULL,
        source_asset_ids_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      CREATE INDEX studio_compositions_project_idx
        ON studio_compositions (owner_id, project_id, updated_at DESC)
        WHERE deleted_at IS NULL;

      CREATE TABLE studio_composition_versions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        composition_id TEXT NOT NULL REFERENCES studio_compositions (id) ON DELETE CASCADE,
        version INTEGER NOT NULL CHECK (version >= 1),
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        background_color TEXT NOT NULL,
        document_json TEXT NOT NULL,
        source_asset_ids_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        UNIQUE (composition_id, version)
      );

      CREATE INDEX studio_composition_versions_idx
        ON studio_composition_versions (composition_id, version DESC);

      CREATE TABLE studio_exports (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES studio_projects (id) ON DELETE CASCADE,
        composition_id TEXT NOT NULL REFERENCES studio_compositions (id) ON DELETE CASCADE,
        composition_version INTEGER NOT NULL CHECK (composition_version >= 1),
        attachment_id TEXT NOT NULL REFERENCES attachments (id) ON DELETE RESTRICT,
        format TEXT NOT NULL CHECK (format IN ('png', 'jpeg')),
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        quality INTEGER,
        created_at TEXT NOT NULL,
        UNIQUE (composition_id, composition_version, attachment_id)
      );

      CREATE INDEX studio_exports_composition_idx
        ON studio_exports (owner_id, composition_id, created_at DESC);
      CREATE INDEX studio_exports_project_idx
        ON studio_exports (owner_id, project_id, created_at DESC);
    `,
  },
  {
    version: 22,
    name: 'video_studio_projects_timelines_exports',
    disableForeignKeys: true,
    sql: `
      CREATE TABLE attachments_video_upgrade (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
        message_id TEXT REFERENCES messages (id) ON DELETE SET NULL,
        kind TEXT NOT NULL CHECK (kind IN ('image', 'audio', 'video', 'document')),
        original_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
        sha256 TEXT NOT NULL,
        storage_name TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'uploaded', 'processing', 'processed', 'failed', 'removed'
        )),
        extraction_state TEXT NOT NULL CHECK (extraction_state IN (
          'not_applicable', 'extracted', 'provider_native', 'unsupported', 'failed'
        )),
        extracted_text TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        error_code TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      INSERT INTO attachments_video_upgrade (
        id, owner_id, conversation_id, message_id, kind, original_name, mime_type, size_bytes,
        sha256, storage_name, status, extraction_state, extracted_text, metadata_json,
        error_code, created_at, updated_at, deleted_at
      )
      SELECT
        id, owner_id, conversation_id, message_id, kind, original_name, mime_type, size_bytes,
        sha256, storage_name, status, extraction_state, extracted_text, metadata_json,
        error_code, created_at, updated_at, deleted_at
      FROM attachments;

      DROP TABLE attachments;
      ALTER TABLE attachments_video_upgrade RENAME TO attachments;

      CREATE INDEX attachments_owner_conversation_idx
        ON attachments (owner_id, conversation_id, created_at ASC)
        WHERE deleted_at IS NULL;
      CREATE INDEX attachments_message_idx
        ON attachments (message_id)
        WHERE message_id IS NOT NULL AND deleted_at IS NULL;
      CREATE INDEX attachments_owner_idx ON attachments (owner_id);
      CREATE INDEX attachments_owner_kind_created_idx
        ON attachments (owner_id, kind, created_at DESC)
        WHERE deleted_at IS NULL;

      CREATE TABLE video_projects (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        studio_project_id TEXT REFERENCES studio_projects (id) ON DELETE SET NULL,
        conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE RESTRICT,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        brief TEXT NOT NULL DEFAULT '',
        template_id TEXT NOT NULL DEFAULT 'custom',
        width INTEGER NOT NULL CHECK (width >= 128 AND width <= 4096),
        height INTEGER NOT NULL CHECK (height >= 128 AND height <= 4096),
        fps INTEGER NOT NULL CHECK (fps >= 1 AND fps <= 120),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
        current_version INTEGER NOT NULL DEFAULT 1 CHECK (current_version >= 1),
        timeline_json TEXT NOT NULL,
        duration_seconds REAL NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
        scene_count INTEGER NOT NULL DEFAULT 0 CHECK (scene_count >= 0),
        clip_count INTEGER NOT NULL DEFAULT 0 CHECK (clip_count >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        archived_at TEXT,
        deleted_at TEXT
      );

      CREATE INDEX video_projects_owner_updated_idx
        ON video_projects (owner_id, updated_at DESC)
        WHERE deleted_at IS NULL;
      CREATE INDEX video_projects_owner_status_idx
        ON video_projects (owner_id, status, updated_at DESC)
        WHERE deleted_at IS NULL;
      CREATE UNIQUE INDEX video_projects_conversation_idx
        ON video_projects (owner_id, conversation_id)
        WHERE deleted_at IS NULL;

      CREATE TABLE video_project_assets (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES video_projects (id) ON DELETE CASCADE,
        attachment_id TEXT NOT NULL REFERENCES attachments (id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        UNIQUE (project_id, attachment_id)
      );

      CREATE INDEX video_project_assets_project_idx
        ON video_project_assets (project_id, created_at DESC);
      CREATE INDEX video_project_assets_attachment_idx
        ON video_project_assets (owner_id, attachment_id);

      CREATE TABLE video_project_versions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES video_projects (id) ON DELETE CASCADE,
        version INTEGER NOT NULL CHECK (version >= 1),
        timeline_json TEXT NOT NULL,
        source_asset_ids_json TEXT NOT NULL DEFAULT '[]',
        duration_seconds REAL NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
        scene_count INTEGER NOT NULL DEFAULT 0 CHECK (scene_count >= 0),
        clip_count INTEGER NOT NULL DEFAULT 0 CHECK (clip_count >= 0),
        created_at TEXT NOT NULL,
        UNIQUE (project_id, version)
      );

      CREATE INDEX video_project_versions_idx
        ON video_project_versions (project_id, version DESC);

      CREATE TABLE video_exports (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES video_projects (id) ON DELETE CASCADE,
        project_version INTEGER NOT NULL CHECK (project_version >= 1),
        attachment_id TEXT NOT NULL REFERENCES attachments (id) ON DELETE RESTRICT,
        format TEXT NOT NULL CHECK (format IN ('webm', 'mp4')),
        mime_type TEXT NOT NULL,
        width INTEGER NOT NULL CHECK (width >= 128 AND width <= 4096),
        height INTEGER NOT NULL CHECK (height >= 128 AND height <= 4096),
        fps INTEGER NOT NULL CHECK (fps >= 1 AND fps <= 120),
        duration_seconds REAL NOT NULL CHECK (duration_seconds > 0),
        verification_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        UNIQUE (project_id, project_version, attachment_id)
      );

      CREATE INDEX video_exports_project_idx
        ON video_exports (owner_id, project_id, created_at DESC);
      CREATE INDEX video_exports_attachment_idx
        ON video_exports (owner_id, attachment_id);
    `,
  },
  {
    version: 23,
    name: 'video_narration_derived_media_and_export_profiles',
    sql: `
      CREATE TABLE video_project_settings (
        project_id TEXT PRIMARY KEY REFERENCES video_projects (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        narration_required INTEGER NOT NULL DEFAULT 0 CHECK (narration_required IN (0, 1)),
        updated_at TEXT NOT NULL
      );

      INSERT INTO video_project_settings (project_id, owner_id, narration_required, updated_at)
      SELECT id, owner_id, 0, updated_at FROM video_projects;

      CREATE TABLE video_narration_scripts (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES video_projects (id) ON DELETE CASCADE,
        scene_clip_id TEXT,
        title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'accepted', 'archived')),
        current_version INTEGER NOT NULL DEFAULT 1 CHECK (current_version >= 1),
        estimated_seconds REAL NOT NULL DEFAULT 0 CHECK (estimated_seconds >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      CREATE INDEX video_narration_scripts_project_idx
        ON video_narration_scripts (owner_id, project_id, created_at ASC)
        WHERE deleted_at IS NULL;
      CREATE UNIQUE INDEX video_narration_scripts_scene_idx
        ON video_narration_scripts (owner_id, project_id, scene_clip_id)
        WHERE scene_clip_id IS NOT NULL AND deleted_at IS NULL;

      CREATE TABLE video_narration_versions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        script_id TEXT NOT NULL REFERENCES video_narration_scripts (id) ON DELETE CASCADE,
        version INTEGER NOT NULL CHECK (version >= 1),
        body TEXT NOT NULL,
        estimated_seconds REAL NOT NULL DEFAULT 0 CHECK (estimated_seconds >= 0),
        source TEXT NOT NULL DEFAULT 'owner' CHECK (source IN ('owner', 'gemini')),
        provider TEXT,
        model TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (script_id, version)
      );

      CREATE INDEX video_narration_versions_idx
        ON video_narration_versions (script_id, version DESC);

      CREATE TABLE video_narration_audio (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES video_projects (id) ON DELETE CASCADE,
        script_id TEXT REFERENCES video_narration_scripts (id) ON DELETE SET NULL,
        scene_clip_id TEXT,
        attachment_id TEXT NOT NULL REFERENCES attachments (id) ON DELETE RESTRICT,
        kind TEXT NOT NULL CHECK (kind IN ('imported', 'generated')),
        provider TEXT,
        model TEXT,
        voice TEXT,
        language TEXT,
        format TEXT NOT NULL,
        duration_seconds REAL,
        job_id TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (project_id, attachment_id)
      );

      CREATE INDEX video_narration_audio_project_idx
        ON video_narration_audio (owner_id, project_id, created_at DESC);
      CREATE INDEX video_narration_audio_script_idx
        ON video_narration_audio (script_id, created_at DESC);
      CREATE INDEX video_narration_audio_job_idx
        ON video_narration_audio (owner_id, job_id)
        WHERE job_id IS NOT NULL;

      CREATE TABLE video_derived_assets (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES video_projects (id) ON DELETE CASCADE,
        source_attachment_id TEXT NOT NULL REFERENCES attachments (id) ON DELETE CASCADE,
        attachment_id TEXT NOT NULL REFERENCES attachments (id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('thumbnail', 'filmstrip_frame')),
        time_seconds REAL NOT NULL CHECK (time_seconds >= 0),
        frame_index INTEGER,
        width INTEGER NOT NULL CHECK (width > 0),
        height INTEGER NOT NULL CHECK (height > 0),
        method TEXT NOT NULL DEFAULT 'browser_canvas',
        selected INTEGER NOT NULL DEFAULT 0 CHECK (selected IN (0, 1)),
        created_at TEXT NOT NULL,
        UNIQUE (attachment_id)
      );

      CREATE INDEX video_derived_assets_project_idx
        ON video_derived_assets (owner_id, project_id, created_at DESC);
      CREATE INDEX video_derived_assets_source_idx
        ON video_derived_assets (project_id, source_attachment_id, kind, created_at DESC);

      CREATE TABLE video_export_profiles (
        export_id TEXT PRIMARY KEY REFERENCES video_exports (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        preset_id TEXT,
        video_bits_per_second INTEGER,
        audio_bits_per_second INTEGER,
        created_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 24,
    name: 'three_d_studio_scenes_assets_and_exports',
    disableForeignKeys: true,
    sql: `
      CREATE TABLE attachments_model_upgrade (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
        message_id TEXT REFERENCES messages (id) ON DELETE SET NULL,
        kind TEXT NOT NULL CHECK (kind IN ('image', 'audio', 'video', 'document', 'model')),
        original_name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
        sha256 TEXT NOT NULL,
        storage_name TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'uploaded', 'processing', 'processed', 'failed', 'removed'
        )),
        extraction_state TEXT NOT NULL CHECK (extraction_state IN (
          'not_applicable', 'extracted', 'provider_native', 'unsupported', 'failed'
        )),
        extracted_text TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        error_code TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      INSERT INTO attachments_model_upgrade (
        id, owner_id, conversation_id, message_id, kind, original_name, mime_type, size_bytes,
        sha256, storage_name, status, extraction_state, extracted_text, metadata_json,
        error_code, created_at, updated_at, deleted_at
      )
      SELECT
        id, owner_id, conversation_id, message_id, kind, original_name, mime_type, size_bytes,
        sha256, storage_name, status, extraction_state, extracted_text, metadata_json,
        error_code, created_at, updated_at, deleted_at
      FROM attachments;

      DROP TABLE attachments;
      ALTER TABLE attachments_model_upgrade RENAME TO attachments;

      CREATE INDEX attachments_owner_conversation_idx
        ON attachments (owner_id, conversation_id, created_at ASC)
        WHERE deleted_at IS NULL;
      CREATE INDEX attachments_message_idx
        ON attachments (message_id)
        WHERE message_id IS NOT NULL AND deleted_at IS NULL;
      CREATE INDEX attachments_owner_idx ON attachments (owner_id);
      CREATE INDEX attachments_owner_kind_created_idx
        ON attachments (owner_id, kind, created_at DESC)
        WHERE deleted_at IS NULL;

      CREATE TABLE three_projects (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE RESTRICT,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        brief TEXT NOT NULL DEFAULT '',
        template_id TEXT NOT NULL DEFAULT 'blank',
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
        current_version INTEGER NOT NULL DEFAULT 1 CHECK (current_version >= 1),
        scene_json TEXT NOT NULL,
        script_source TEXT NOT NULL,
        object_count INTEGER NOT NULL DEFAULT 0 CHECK (object_count >= 0),
        material_count INTEGER NOT NULL DEFAULT 0 CHECK (material_count >= 0),
        animation_count INTEGER NOT NULL DEFAULT 0 CHECK (animation_count >= 0),
        interaction_count INTEGER NOT NULL DEFAULT 0 CHECK (interaction_count >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        archived_at TEXT,
        deleted_at TEXT
      );

      CREATE INDEX three_projects_owner_updated_idx
        ON three_projects (owner_id, updated_at DESC)
        WHERE deleted_at IS NULL;

      CREATE TABLE three_project_versions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES three_projects (id) ON DELETE CASCADE,
        version INTEGER NOT NULL CHECK (version >= 1),
        scene_json TEXT NOT NULL,
        script_source TEXT NOT NULL,
        source_asset_ids_json TEXT NOT NULL DEFAULT '[]',
        metrics_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (project_id, version)
      );

      CREATE INDEX three_project_versions_idx
        ON three_project_versions (owner_id, project_id, version DESC);

      CREATE TABLE three_project_assets (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES three_projects (id) ON DELETE CASCADE,
        attachment_id TEXT NOT NULL REFERENCES attachments (id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('texture', 'model', 'reference', 'export')),
        linked INTEGER NOT NULL DEFAULT 0 CHECK (linked IN (0, 1)),
        created_at TEXT NOT NULL,
        UNIQUE (project_id, attachment_id)
      );

      CREATE INDEX three_project_assets_project_idx
        ON three_project_assets (owner_id, project_id, created_at DESC);
      CREATE INDEX three_project_assets_attachment_idx
        ON three_project_assets (owner_id, attachment_id);

      CREATE TABLE three_exports (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES three_projects (id) ON DELETE CASCADE,
        project_version INTEGER NOT NULL CHECK (project_version >= 1),
        attachment_id TEXT NOT NULL REFERENCES attachments (id) ON DELETE RESTRICT,
        format TEXT NOT NULL CHECK (format IN ('glb', 'gltf', 'obj', 'json')),
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        UNIQUE (project_id, project_version, attachment_id, format)
      );

      CREATE INDEX three_exports_project_idx
        ON three_exports (owner_id, project_id, created_at DESC);
    `,
  },
  {
    version: 25,
    name: 'game_studio_projects_versions_assets_and_builds',
    sql: `
      CREATE TABLE game_projects (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE RESTRICT,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        brief TEXT NOT NULL DEFAULT '',
        template_id TEXT NOT NULL DEFAULT 'blank',
        genre TEXT NOT NULL,
        dimension TEXT NOT NULL CHECK (dimension IN ('2d', '3d')),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
        current_version INTEGER NOT NULL DEFAULT 1 CHECK (current_version >= 1),
        project_json TEXT NOT NULL,
        metrics_json TEXT NOT NULL,
        source_asset_ids_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        archived_at TEXT,
        deleted_at TEXT
      );

      CREATE INDEX game_projects_owner_updated_idx
        ON game_projects (owner_id, updated_at DESC)
        WHERE deleted_at IS NULL;
      CREATE INDEX game_projects_owner_status_idx
        ON game_projects (owner_id, status, updated_at DESC)
        WHERE deleted_at IS NULL;

      CREATE TABLE game_project_versions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES game_projects (id) ON DELETE CASCADE,
        version INTEGER NOT NULL CHECK (version >= 1),
        project_json TEXT NOT NULL,
        source_asset_ids_json TEXT NOT NULL DEFAULT '[]',
        metrics_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (project_id, version)
      );

      CREATE INDEX game_project_versions_idx
        ON game_project_versions (owner_id, project_id, version DESC);

      CREATE TABLE game_project_assets (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES game_projects (id) ON DELETE CASCADE,
        attachment_id TEXT NOT NULL REFERENCES attachments (id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('model', 'texture', 'audio', 'image', 'reference')),
        created_at TEXT NOT NULL,
        UNIQUE (project_id, attachment_id)
      );

      CREATE INDEX game_project_assets_project_idx
        ON game_project_assets (owner_id, project_id, created_at DESC);
      CREATE INDEX game_project_assets_attachment_idx
        ON game_project_assets (owner_id, attachment_id);

      CREATE TABLE game_builds (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES game_projects (id) ON DELETE CASCADE,
        project_version INTEGER NOT NULL CHECK (project_version >= 1),
        job_id TEXT,
        status TEXT NOT NULL DEFAULT 'queued'
          CHECK (status IN ('queued', 'building', 'completed', 'failed', 'cancelled')),
        format TEXT NOT NULL DEFAULT 'html' CHECK (format IN ('html')),
        runtime_version TEXT NOT NULL,
        size_bytes INTEGER NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
        sha256 TEXT,
        warnings_json TEXT NOT NULL DEFAULT '[]',
        error_code TEXT,
        error_detail TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        output_html TEXT,
        created_at TEXT NOT NULL,
        completed_at TEXT
      );

      CREATE INDEX game_builds_project_idx
        ON game_builds (owner_id, project_id, created_at DESC);
      CREATE INDEX game_builds_status_idx
        ON game_builds (owner_id, status, created_at ASC);
    `,
  },
  {
    version: 26,
    name: 'vault_credentials_provider_validation_and_provenance',
    sql: `
      CREATE TABLE vault_import_batches (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('manual', 'env_file', 'txt_file', 'paste')),
        file_name TEXT,
        scope TEXT NOT NULL CHECK (scope IN ('development', 'staging', 'production')),
        imported_count INTEGER NOT NULL DEFAULT 0 CHECK (imported_count >= 0),
        replaced_count INTEGER NOT NULL DEFAULT 0 CHECK (replaced_count >= 0),
        skipped_count INTEGER NOT NULL DEFAULT 0 CHECK (skipped_count >= 0),
        rejected_count INTEGER NOT NULL DEFAULT 0 CHECK (rejected_count >= 0),
        created_at TEXT NOT NULL
      );

      CREATE INDEX vault_import_batches_owner_idx
        ON vault_import_batches (owner_id, created_at DESC);

      CREATE TABLE vault_credentials (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        provider_id TEXT NOT NULL,
        variable_name TEXT NOT NULL,
        scope TEXT NOT NULL CHECK (scope IN ('development', 'staging', 'production')),
        ciphertext TEXT NOT NULL,
        key_fingerprint TEXT NOT NULL,
        value_fingerprint TEXT NOT NULL,
        masked_hint TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('manual', 'env_file', 'txt_file', 'paste')),
        batch_id TEXT REFERENCES vault_import_batches (id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'replaced')),
        revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_rotated_at TEXT,
        revoked_at TEXT
      );

      CREATE UNIQUE INDEX vault_credentials_active_unique
        ON vault_credentials (owner_id, variable_name, scope)
        WHERE status = 'active';
      CREATE INDEX vault_credentials_owner_provider_idx
        ON vault_credentials (owner_id, provider_id, updated_at DESC);
      CREATE INDEX vault_credentials_owner_status_idx
        ON vault_credentials (owner_id, status, updated_at DESC);

      CREATE TABLE vault_credential_events (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        credential_id TEXT REFERENCES vault_credentials (id) ON DELETE SET NULL,
        batch_id TEXT REFERENCES vault_import_batches (id) ON DELETE SET NULL,
        provider_id TEXT,
        variable_name TEXT NOT NULL,
        operation TEXT NOT NULL CHECK (operation IN (
          'preview', 'import', 'replace', 'revoke', 'validate', 'reject'
        )),
        outcome TEXT NOT NULL CHECK (outcome IN ('success', 'failure', 'denied', 'info')),
        actor TEXT NOT NULL,
        request_id TEXT,
        detail_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE INDEX vault_credential_events_owner_idx
        ON vault_credential_events (owner_id, created_at DESC);
      CREATE INDEX vault_credential_events_provider_idx
        ON vault_credential_events (owner_id, provider_id, created_at DESC);

      CREATE TABLE vault_provider_validations (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        provider_id TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN (
          'NOT_CONFIGURED', 'CONFIGURED', 'VALIDATING', 'AUTH_FAILED',
          'PROVIDER_UNAVAILABLE', 'VERIFIED', 'DEGRADED'
        )),
        verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
        detail TEXT NOT NULL,
        error_code TEXT,
        latency_ms INTEGER CHECK (latency_ms IS NULL OR latency_ms >= 0),
        credential_fingerprint TEXT NOT NULL,
        checked_at TEXT NOT NULL,
        last_success_at TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        UNIQUE (owner_id, provider_id)
      );

      CREATE INDEX vault_provider_validations_owner_idx
        ON vault_provider_validations (owner_id, checked_at DESC);
    `,
  },
  {
    version: 27,
    name: 'research_monitoring_topics_runs_and_discoveries',
    sql: `
      CREATE TABLE research_monitors (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        title TEXT NOT NULL,
        objective TEXT NOT NULL,
        research_type TEXT NOT NULL,
        discovery_kind TEXT NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('internal', 'hybrid')),
        scope_json TEXT NOT NULL DEFAULT '{}',
        cadence TEXT NOT NULL CHECK (cadence IN (
          'manual', 'hourly', 'daily', 'weekly', 'monthly', 'interval'
        )),
        schedule_id TEXT,
        status TEXT NOT NULL CHECK (status IN ('active', 'paused', 'error', 'archived')),
        last_run_at TEXT,
        next_run_at TEXT,
        last_research_id TEXT,
        last_change_summary TEXT,
        consecutive_failures INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        archived_at TEXT
      );

      CREATE INDEX research_monitors_owner_idx
        ON research_monitors (owner_id, status, updated_at DESC)
        WHERE archived_at IS NULL;
      CREATE INDEX research_monitors_schedule_idx
        ON research_monitors (owner_id, schedule_id)
        WHERE schedule_id IS NOT NULL;

      CREATE TABLE research_monitor_runs (
        id TEXT PRIMARY KEY,
        monitor_id TEXT NOT NULL REFERENCES research_monitors (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        research_id TEXT REFERENCES research_projects (id) ON DELETE SET NULL,
        status TEXT NOT NULL CHECK (status IN (
          'running', 'completed', 'blocked', 'failed', 'skipped'
        )),
        trigger TEXT NOT NULL CHECK (trigger IN ('manual', 'schedule')),
        job_id TEXT,
        known_source_count INTEGER NOT NULL DEFAULT 0 CHECK (known_source_count >= 0),
        new_source_count INTEGER NOT NULL DEFAULT 0 CHECK (new_source_count >= 0),
        updated_source_count INTEGER NOT NULL DEFAULT 0 CHECK (updated_source_count >= 0),
        new_evidence_count INTEGER NOT NULL DEFAULT 0 CHECK (new_evidence_count >= 0),
        new_finding_count INTEGER NOT NULL DEFAULT 0 CHECK (new_finding_count >= 0),
        change_summary TEXT NOT NULL DEFAULT '',
        error_code TEXT,
        started_at TEXT NOT NULL,
        completed_at TEXT
      );

      CREATE INDEX research_monitor_runs_monitor_idx
        ON research_monitor_runs (owner_id, monitor_id, started_at DESC);

      CREATE TABLE research_discoveries (
        id TEXT PRIMARY KEY,
        monitor_id TEXT NOT NULL REFERENCES research_monitors (id) ON DELETE CASCADE,
        owner_id TEXT NOT NULL,
        run_id TEXT NOT NULL REFERENCES research_monitor_runs (id) ON DELETE CASCADE,
        research_id TEXT NOT NULL,
        source_id TEXT REFERENCES research_sources (id) ON DELETE SET NULL,
        source_key TEXT NOT NULL,
        canonical_url TEXT,
        title TEXT NOT NULL,
        publisher TEXT,
        published_at TEXT,
        first_seen_at TEXT NOT NULL,
        content_hash TEXT,
        change_kind TEXT NOT NULL CHECK (change_kind IN (
          'new_source', 'updated_source', 'unchanged'
        )),
        is_new INTEGER NOT NULL DEFAULT 0 CHECK (is_new IN (0, 1)),
        summary TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE INDEX research_discoveries_monitor_idx
        ON research_discoveries (owner_id, monitor_id, created_at DESC);
      CREATE INDEX research_discoveries_url_idx
        ON research_discoveries (owner_id, monitor_id, canonical_url)
        WHERE canonical_url IS NOT NULL;
      CREATE INDEX research_discoveries_key_idx
        ON research_discoveries (owner_id, monitor_id, source_key, created_at DESC);
    `,
  },
  {
    version: 28,
    name: 'email_intelligence_accounts_scans_discoveries_and_evidence',
    sql: `
      CREATE TABLE email_accounts (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        provider TEXT NOT NULL CHECK (provider IN ('gmail')),
        account_subject TEXT NOT NULL,
        email_address TEXT NOT NULL,
        display_name TEXT,
        scopes TEXT NOT NULL,
        token_ciphertext TEXT,
        token_expires_at TEXT,
        status TEXT NOT NULL CHECK (status IN (
          'connected', 'connected_unverified', 'permission_insufficient',
          'expired', 'revoked', 'error'
        )),
        history_id TEXT,
        last_scan_at TEXT,
        last_verified_at TEXT,
        last_error_code TEXT,
        scan_frequency TEXT NOT NULL DEFAULT 'manual' CHECK (scan_frequency IN (
          'manual', 'daily', 'weekly'
        )),
        lookback_days INTEGER NOT NULL DEFAULT 365 CHECK (lookback_days BETWEEN 30 AND 3650),
        retention_days INTEGER NOT NULL DEFAULT 365 CHECK (retention_days BETWEEN 1 AND 3650),
        schedule_id TEXT,
        connected_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        revoked_at TEXT,
        UNIQUE (owner_id, provider, account_subject)
      );

      CREATE INDEX email_accounts_owner_idx
        ON email_accounts (owner_id, status, updated_at DESC);
      CREATE UNIQUE INDEX email_accounts_owner_email_idx
        ON email_accounts (owner_id, provider, lower(email_address));

      CREATE TABLE email_discovery_scans (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        account_id TEXT NOT NULL REFERENCES email_accounts (id) ON DELETE CASCADE,
        status TEXT NOT NULL CHECK (status IN (
          'queued', 'running', 'completed', 'failed', 'cancelled', 'blocked'
        )),
        trigger TEXT NOT NULL CHECK (trigger IN ('initial', 'manual', 'scheduled', 'retry')),
        mode TEXT NOT NULL CHECK (mode IN ('initial', 'incremental', 'full')),
        job_id TEXT,
        history_id_before TEXT,
        history_id_after TEXT,
        fallback_used INTEGER NOT NULL DEFAULT 0 CHECK (fallback_used IN (0, 1)),
        messages_scanned INTEGER NOT NULL DEFAULT 0 CHECK (messages_scanned >= 0),
        messages_matched INTEGER NOT NULL DEFAULT 0 CHECK (messages_matched >= 0),
        services_found INTEGER NOT NULL DEFAULT 0 CHECK (services_found >= 0),
        new_services INTEGER NOT NULL DEFAULT 0 CHECK (new_services >= 0),
        changed_services INTEGER NOT NULL DEFAULT 0 CHECK (changed_services >= 0),
        error_code TEXT,
        error_detail TEXT,
        started_at TEXT,
        completed_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX email_discovery_scans_owner_idx
        ON email_discovery_scans (owner_id, created_at DESC);
      CREATE INDEX email_discovery_scans_account_idx
        ON email_discovery_scans (owner_id, account_id, created_at DESC);
      CREATE UNIQUE INDEX email_discovery_scans_active_idx
        ON email_discovery_scans (owner_id, account_id)
        WHERE status IN ('queued', 'running');

      CREATE TABLE email_discovered_services (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        account_id TEXT NOT NULL REFERENCES email_accounts (id) ON DELETE CASCADE,
        service_key TEXT NOT NULL,
        service_name TEXT NOT NULL,
        category TEXT NOT NULL CHECK (category IN (
          'gaming', 'entertainment', 'social', 'shopping', 'productivity', 'cloud',
          'developer', 'finance', 'education', 'travel', 'communication', 'other'
        )),
        website_url TEXT,
        integration_id TEXT,
        discovery_status TEXT NOT NULL CHECK (discovery_status IN (
          'discovered', 'confirmed', 'dismissed'
        )),
        confidence TEXT NOT NULL CHECK (confidence IN (
          'strong', 'likely', 'possible', 'unverified'
        )),
        evidence_categories_json TEXT NOT NULL DEFAULT '[]',
        first_discovered_at TEXT NOT NULL,
        last_evidence_at TEXT NOT NULL,
        last_email_at TEXT,
        email_count INTEGER NOT NULL DEFAULT 0 CHECK (email_count >= 0),
        evidence_summary TEXT NOT NULL DEFAULT '',
        confirmed_at TEXT,
        dismissed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, account_id, service_key)
      );

      CREATE INDEX email_discovered_services_owner_idx
        ON email_discovered_services (owner_id, discovery_status, updated_at DESC);
      CREATE INDEX email_discovered_services_account_idx
        ON email_discovered_services (owner_id, account_id, category, confidence);
      CREATE INDEX email_discovered_services_key_idx
        ON email_discovered_services (owner_id, service_key);

      CREATE TABLE email_discovery_evidence (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        account_id TEXT NOT NULL REFERENCES email_accounts (id) ON DELETE CASCADE,
        discovery_id TEXT NOT NULL REFERENCES email_discovered_services (id) ON DELETE CASCADE,
        scan_id TEXT NOT NULL REFERENCES email_discovery_scans (id) ON DELETE CASCADE,
        message_id TEXT NOT NULL,
        thread_id TEXT,
        sender_domain TEXT NOT NULL,
        received_at TEXT,
        evidence_category TEXT NOT NULL CHECK (evidence_category IN (
          'registration_confirmation', 'email_verification', 'welcome_message',
          'security_notification', 'purchase_receipt', 'subscription_confirmation',
          'account_notification', 'password_reset', 'marketing', 'other'
        )),
        confidence TEXT NOT NULL CHECK (confidence IN (
          'strong', 'likely', 'possible', 'unverified'
        )),
        reason_code TEXT NOT NULL,
        subject_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, account_id, message_id, discovery_id)
      );

      CREATE INDEX email_discovery_evidence_discovery_idx
        ON email_discovery_evidence (owner_id, discovery_id, created_at DESC);
      CREATE INDEX email_discovery_evidence_account_idx
        ON email_discovery_evidence (owner_id, account_id, created_at DESC);
    `,
  },
  {
    version: 29,
    name: 'business_intelligence_workspaces_research_competitors_and_growth',
    sql: `
      CREATE TABLE business_workspaces (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        name TEXT NOT NULL,
        business_name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        industry TEXT,
        geography TEXT,
        stage TEXT NOT NULL CHECK (stage IN ('idea', 'early', 'growth', 'mature')),
        target_customer TEXT,
        business_model TEXT,
        website_url TEXT,
        currency TEXT NOT NULL DEFAULT 'NGN',
        objectives_json TEXT NOT NULL DEFAULT '[]',
        constraints_json TEXT NOT NULL DEFAULT '[]',
        archived_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE UNIQUE INDEX business_workspaces_owner_name_idx
        ON business_workspaces (owner_id, lower(name));
      CREATE INDEX business_workspaces_owner_updated_idx
        ON business_workspaces (owner_id, updated_at DESC);

      CREATE TABLE business_market_research (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES business_workspaces (id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        research_kind TEXT NOT NULL CHECK (research_kind IN (
          'industry', 'market_trends', 'customer_problems', 'segmentation',
          'geographic', 'demand', 'regulatory', 'technology', 'pricing',
          'business_models', 'market_entry'
        )),
        industry TEXT,
        country TEXT,
        region TEXT,
        customer_segment TEXT,
        product_category TEXT,
        business_model TEXT,
        problem TEXT,
        objective TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN (
          'planned', 'running', 'paused', 'completed', 'needs_review', 'failed', 'blocked', 'cancelled'
        )),
        research_id TEXT,
        error_detail TEXT,
        last_synced_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX business_market_research_owner_idx
        ON business_market_research (owner_id, workspace_id, created_at DESC);
      CREATE INDEX business_market_research_research_idx
        ON business_market_research (owner_id, research_id);

      CREATE TABLE business_competitors (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES business_workspaces (id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        website_url TEXT,
        industry TEXT,
        geography TEXT,
        products_json TEXT NOT NULL DEFAULT '[]',
        customer_segments_json TEXT NOT NULL DEFAULT '[]',
        pricing_summary TEXT,
        positioning TEXT,
        business_model TEXT,
        strengths_json TEXT NOT NULL DEFAULT '[]',
        weaknesses_json TEXT NOT NULL DEFAULT '[]',
        risks_json TEXT NOT NULL DEFAULT '[]',
        evidence_level TEXT NOT NULL CHECK (evidence_level IN (
          'verified', 'source_reported', 'estimate', 'hypothesis', 'unknown'
        )),
        source_url TEXT,
        research_id TEXT,
        last_checked_at TEXT,
        archived_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE UNIQUE INDEX business_competitors_owner_name_idx
        ON business_competitors (owner_id, workspace_id, lower(name));
      CREATE INDEX business_competitors_owner_updated_idx
        ON business_competitors (owner_id, workspace_id, updated_at DESC);

      CREATE TABLE business_competitor_observations (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        competitor_id TEXT NOT NULL REFERENCES business_competitors (id) ON DELETE CASCADE,
        observation_type TEXT NOT NULL CHECK (observation_type IN (
          'announcement', 'product_change', 'market_expansion', 'partnership',
          'pricing_change', 'funding', 'other'
        )),
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        source_url TEXT,
        source_title TEXT,
        observed_at TEXT,
        evidence_level TEXT NOT NULL CHECK (evidence_level IN (
          'verified', 'source_reported', 'estimate', 'hypothesis', 'unknown'
        )),
        research_id TEXT,
        fingerprint TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, competitor_id, fingerprint)
      );

      CREATE INDEX business_competitor_observations_owner_idx
        ON business_competitor_observations (owner_id, competitor_id, created_at DESC);

      CREATE TABLE business_customer_research (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES business_workspaces (id) ON DELETE CASCADE,
        segment_name TEXT NOT NULL,
        geography TEXT,
        problem_statement TEXT NOT NULL,
        observed_evidence_json TEXT NOT NULL DEFAULT '[]',
        inferred_characteristics_json TEXT NOT NULL DEFAULT '[]',
        persona_json TEXT NOT NULL DEFAULT '{}',
        evidence_level TEXT NOT NULL CHECK (evidence_level IN (
          'verified', 'source_reported', 'estimate', 'hypothesis', 'unknown'
        )),
        confidence TEXT NOT NULL CHECK (confidence IN (
          'strong', 'likely', 'possible', 'unverified'
        )),
        status TEXT NOT NULL CHECK (status IN (
          'hypothesis', 'researching', 'validated', 'dismissed'
        )),
        research_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX business_customer_research_owner_idx
        ON business_customer_research (owner_id, workspace_id, created_at DESC);

      CREATE TABLE business_models (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES business_workspaces (id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        model_type TEXT NOT NULL CHECK (model_type IN (
          'subscription', 'marketplace', 'saas', 'transaction', 'enterprise',
          'advertising', 'service', 'licensing', 'freemium', 'hybrid'
        )),
        description TEXT NOT NULL DEFAULT '',
        revenue_sources_json TEXT NOT NULL DEFAULT '[]',
        cost_structure_json TEXT NOT NULL DEFAULT '[]',
        distribution TEXT,
        customer_acquisition TEXT,
        retention TEXT,
        operational_requirements_json TEXT NOT NULL DEFAULT '[]',
        advantages_json TEXT NOT NULL DEFAULT '[]',
        scalability_constraints_json TEXT NOT NULL DEFAULT '[]',
        risks_json TEXT NOT NULL DEFAULT '[]',
        assumptions_json TEXT NOT NULL DEFAULT '[]',
        scenarios_json TEXT NOT NULL DEFAULT '[]',
        evidence_level TEXT NOT NULL CHECK (evidence_level IN (
          'verified', 'source_reported', 'estimate', 'hypothesis', 'unknown'
        )),
        research_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX business_models_owner_idx
        ON business_models (owner_id, workspace_id, created_at DESC);

      CREATE TABLE business_opportunities (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES business_workspaces (id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        opportunity_type TEXT NOT NULL CHECK (opportunity_type IN (
          'underserved_need', 'geographic_expansion', 'partnership',
          'product_category', 'pricing', 'distribution', 'industry_demand', 'efficiency'
        )),
        market TEXT,
        customer TEXT,
        competitive_context TEXT,
        evidence_json TEXT NOT NULL DEFAULT '[]',
        difficulty TEXT NOT NULL CHECK (difficulty IN ('low', 'medium', 'high')),
        resources_json TEXT NOT NULL DEFAULT '[]',
        risks_json TEXT NOT NULL DEFAULT '[]',
        validation_experiment TEXT NOT NULL,
        confidence TEXT NOT NULL CHECK (confidence IN (
          'strong', 'likely', 'possible', 'unverified'
        )),
        validation_priority TEXT NOT NULL CHECK (validation_priority IN ('high', 'medium', 'low')),
        status TEXT NOT NULL CHECK (status IN ('saved', 'converted', 'dismissed')),
        converted_plan_id TEXT,
        converted_monitor_id TEXT,
        research_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX business_opportunities_owner_idx
        ON business_opportunities (owner_id, workspace_id, validation_priority, created_at DESC);

      CREATE TABLE business_growth_plans (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES business_workspaces (id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        objective TEXT NOT NULL,
        horizon TEXT NOT NULL CHECK (horizon IN ('short', 'medium', 'long')),
        status TEXT NOT NULL CHECK (status IN ('draft', 'active', 'blocked', 'completed', 'cancelled')),
        baseline_json TEXT NOT NULL DEFAULT '[]',
        targets_json TEXT NOT NULL DEFAULT '[]',
        initiatives_json TEXT NOT NULL DEFAULT '[]',
        milestones_json TEXT NOT NULL DEFAULT '[]',
        dependencies_json TEXT NOT NULL DEFAULT '[]',
        resources_json TEXT NOT NULL DEFAULT '[]',
        risks_json TEXT NOT NULL DEFAULT '[]',
        measurement_methods_json TEXT NOT NULL DEFAULT '[]',
        review_schedule TEXT,
        review_due_at TEXT,
        plan_id TEXT,
        progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
        verified_result TEXT,
        completed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX business_growth_plans_owner_idx
        ON business_growth_plans (owner_id, workspace_id, created_at DESC);

      CREATE TABLE business_marketing_experiments (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES business_workspaces (id) ON DELETE CASCADE,
        growth_plan_id TEXT REFERENCES business_growth_plans (id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        hypothesis TEXT NOT NULL,
        target_audience TEXT NOT NULL,
        channel TEXT NOT NULL,
        activity TEXT NOT NULL,
        resources_json TEXT NOT NULL DEFAULT '[]',
        success_metric TEXT NOT NULL,
        measurement_period TEXT NOT NULL,
        risks_json TEXT NOT NULL DEFAULT '[]',
        evidence_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL CHECK (status IN ('planned', 'running', 'completed', 'cancelled')),
        result_summary TEXT,
        result_verified INTEGER NOT NULL DEFAULT 0 CHECK (result_verified IN (0, 1)),
        started_at TEXT,
        completed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX business_marketing_experiments_owner_idx
        ON business_marketing_experiments (owner_id, workspace_id, created_at DESC);

      CREATE TABLE business_reports (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES business_workspaces (id) ON DELETE CASCADE,
        report_type TEXT NOT NULL CHECK (report_type IN (
          'market_intelligence', 'competitor_comparison', 'customer_demand',
          'business_model', 'marketing_strategy', 'growth_opportunity',
          'geographic_expansion', 'industry_monitoring'
        )),
        title TEXT NOT NULL,
        version INTEGER NOT NULL CHECK (version > 0),
        research_id TEXT,
        markdown TEXT NOT NULL,
        executive_summary TEXT NOT NULL,
        findings_json TEXT NOT NULL DEFAULT '[]',
        evidence_json TEXT NOT NULL DEFAULT '[]',
        opportunities_json TEXT NOT NULL DEFAULT '[]',
        risks_json TEXT NOT NULL DEFAULT '[]',
        recommendations_json TEXT NOT NULL DEFAULT '[]',
        experiments_json TEXT NOT NULL DEFAULT '[]',
        unknowns_json TEXT NOT NULL DEFAULT '[]',
        citations_json TEXT NOT NULL DEFAULT '[]',
        generated_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, workspace_id, report_type, version)
      );

      CREATE INDEX business_reports_owner_idx
        ON business_reports (owner_id, workspace_id, created_at DESC);

      CREATE TABLE business_monitors (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        workspace_id TEXT NOT NULL REFERENCES business_workspaces (id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        monitor_type TEXT NOT NULL CHECK (monitor_type IN (
          'competitor_announcements', 'product_changes', 'industry',
          'regulatory', 'market_trends', 'funding', 'new_entrants', 'pricing'
        )),
        target TEXT NOT NULL,
        objective TEXT NOT NULL,
        cadence TEXT NOT NULL CHECK (cadence IN ('manual', 'daily', 'weekly')),
        status TEXT NOT NULL CHECK (status IN ('active', 'paused', 'archived', 'error')),
        research_monitor_id TEXT,
        schedule_id TEXT,
        last_checked_at TEXT,
        last_change_at TEXT,
        error_detail TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX business_monitors_owner_idx
        ON business_monitors (owner_id, workspace_id, status, created_at DESC);
    `,
  },
  {
    version: 30,
    name: 'business_operations_departments_workflows_and_operations',
    sql: `
      CREATE TABLE business_organisations (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        name TEXT NOT NULL,
        legal_name TEXT,
        industry TEXT,
        country TEXT,
        currency TEXT NOT NULL DEFAULT 'NGN',
        timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
        stage TEXT NOT NULL CHECK (stage IN ('solo', 'startup', 'growing', 'established')),
        description TEXT NOT NULL DEFAULT '',
        objectives_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL CHECK (status IN ('active', 'archived')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX business_organisations_owner_idx ON business_organisations (owner_id, status, created_at DESC);

      CREATE TABLE business_departments (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('executive','finance','marketing','sales','operations','hr','support','product','legal','custom')),
        purpose TEXT NOT NULL DEFAULT '',
        objectives_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL CHECK (status IN ('active','paused','archived')),
        default_role_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, organisation_id, name)
      );
      CREATE INDEX business_departments_owner_idx ON business_departments (owner_id, organisation_id, status, created_at DESC);

      CREATE TABLE business_teams (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        department_id TEXT NOT NULL REFERENCES business_departments (id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        purpose TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('active','archived')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX business_teams_owner_idx ON business_teams (owner_id, department_id, status);

      CREATE TABLE business_roles (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        department_id TEXT REFERENCES business_departments (id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        purpose TEXT NOT NULL DEFAULT '',
        permissions_json TEXT NOT NULL DEFAULT '[]',
        is_owner_role INTEGER NOT NULL DEFAULT 0 CHECK (is_owner_role IN (0,1)),
        status TEXT NOT NULL CHECK (status IN ('active','archived')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, organisation_id, department_id, name)
      );
      CREATE INDEX business_roles_owner_idx ON business_roles (owner_id, organisation_id, department_id, status);

      CREATE TABLE business_responsibilities (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        department_id TEXT NOT NULL REFERENCES business_departments (id) ON DELETE CASCADE,
        role_id TEXT REFERENCES business_roles (id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('active','archived')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX business_responsibilities_owner_idx ON business_responsibilities (owner_id, department_id, status);

      CREATE TABLE business_projects (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        department_id TEXT REFERENCES business_departments (id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        objective TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('planned','active','blocked','completed','cancelled')),
        plan_id TEXT NOT NULL,
        due_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX business_projects_owner_idx ON business_projects (owner_id, organisation_id, department_id, status, created_at DESC);

      CREATE TABLE business_task_assignments (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        project_id TEXT NOT NULL REFERENCES business_projects (id) ON DELETE CASCADE,
        plan_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        role_id TEXT REFERENCES business_roles (id) ON DELETE SET NULL,
        due_at TEXT,
        status TEXT NOT NULL CHECK (status IN ('assigned','completed','blocked','cancelled')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, project_id, task_id)
      );
      CREATE INDEX business_task_assignments_owner_idx ON business_task_assignments (owner_id, project_id, status);

      CREATE TABLE business_workflows (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        department_id TEXT NOT NULL REFERENCES business_departments (id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        objective TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('draft','active','paused','archived')),
        steps_json TEXT NOT NULL DEFAULT '[]',
        sop_id TEXT,
        approval_required INTEGER NOT NULL DEFAULT 0 CHECK (approval_required IN (0,1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX business_workflows_owner_idx ON business_workflows (owner_id, organisation_id, department_id, status);

      CREATE TABLE business_sops (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        department_id TEXT REFERENCES business_departments (id) ON DELETE SET NULL,
        kind TEXT NOT NULL CHECK (kind IN ('policy','procedure')),
        title TEXT NOT NULL,
        purpose TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('draft','under_review','active','archived')),
        version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
        steps_json TEXT NOT NULL DEFAULT '[]',
        responsibilities_json TEXT NOT NULL DEFAULT '[]',
        approval_required INTEGER NOT NULL DEFAULT 0 CHECK (approval_required IN (0,1)),
        review_due_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX business_sops_owner_idx ON business_sops (owner_id, organisation_id, department_id, status, created_at DESC);

      CREATE TABLE business_sop_versions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        sop_id TEXT NOT NULL REFERENCES business_sops (id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        snapshot_json TEXT NOT NULL,
        change_note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, sop_id, version)
      );
      CREATE INDEX business_sop_versions_owner_idx ON business_sop_versions (owner_id, sop_id, version DESC);
      CREATE TABLE business_crm_contacts (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        department_id TEXT REFERENCES business_departments (id) ON DELETE SET NULL,
        kind TEXT NOT NULL CHECK (kind IN ('lead','prospect','customer','partner')),
        name TEXT NOT NULL,
        company TEXT,
        email TEXT,
        phone TEXT,
        source TEXT,
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('active','archived')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX business_crm_contacts_owner_idx ON business_crm_contacts (owner_id, organisation_id, kind, status, created_at DESC);

      CREATE TABLE business_crm_interactions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        contact_id TEXT NOT NULL REFERENCES business_crm_contacts (id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('note','call','meeting','email_draft','follow_up')),
        summary TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        due_at TEXT,
        plan_id TEXT,
        task_id TEXT,
        status TEXT NOT NULL CHECK (status IN ('logged','planned','completed','cancelled')),
        created_at TEXT NOT NULL
      );
      CREATE INDEX business_crm_interactions_owner_idx ON business_crm_interactions (owner_id, contact_id, occurred_at DESC);

      CREATE TABLE business_sales_opportunities (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        contact_id TEXT REFERENCES business_crm_contacts (id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        stage TEXT NOT NULL CHECK (stage IN ('new','qualified','proposal','negotiation','won','lost')),
        value_minor INTEGER CHECK (value_minor IS NULL OR value_minor >= 0),
        currency TEXT NOT NULL DEFAULT 'NGN',
        probability INTEGER NOT NULL DEFAULT 0 CHECK (probability BETWEEN 0 AND 100),
        expected_close_at TEXT,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX business_sales_opportunities_owner_idx ON business_sales_opportunities (owner_id, organisation_id, stage, created_at DESC);

      CREATE TABLE business_budgets (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        department_id TEXT REFERENCES business_departments (id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        period_start TEXT NOT NULL,
        period_end TEXT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'NGN',
        lines_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL CHECK (status IN ('draft','active','closed')),
        approval_required INTEGER NOT NULL DEFAULT 1 CHECK (approval_required IN (0,1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX business_budgets_owner_idx ON business_budgets (owner_id, organisation_id, department_id, status);

      CREATE TABLE business_financial_entries (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        department_id TEXT REFERENCES business_departments (id) ON DELETE SET NULL,
        budget_id TEXT REFERENCES business_budgets (id) ON DELETE SET NULL,
        kind TEXT NOT NULL CHECK (kind IN ('revenue','expense')),
        category TEXT NOT NULL,
        amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
        currency TEXT NOT NULL DEFAULT 'NGN',
        occurred_on TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL CHECK (source IN ('manual','connected')),
        verification TEXT NOT NULL CHECK (verification IN ('unverified','verified')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX business_financial_entries_owner_idx ON business_financial_entries (owner_id, organisation_id, kind, occurred_on DESC);

      CREATE TABLE business_support_tickets (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        department_id TEXT REFERENCES business_departments (id) ON DELETE SET NULL,
        contact_id TEXT REFERENCES business_crm_contacts (id) ON DELETE SET NULL,
        subject TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'general',
        priority TEXT NOT NULL CHECK (priority IN ('low','normal','high','urgent')),
        status TEXT NOT NULL CHECK (status IN ('open','in_progress','waiting','escalated','resolved','closed')),
        assignee_role_id TEXT REFERENCES business_roles (id) ON DELETE SET NULL,
        resolution TEXT,
        feedback_rating INTEGER CHECK (feedback_rating IS NULL OR feedback_rating BETWEEN 1 AND 5),
        feedback_note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX business_support_tickets_owner_idx ON business_support_tickets (owner_id, organisation_id, status, priority, created_at DESC);

      CREATE TABLE business_support_notes (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        ticket_id TEXT NOT NULL REFERENCES business_support_tickets (id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('internal','response_draft','customer_feedback')),
        body TEXT NOT NULL,
        author TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX business_support_notes_owner_idx ON business_support_notes (owner_id, ticket_id, created_at DESC);

      CREATE TABLE business_hiring_plans (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        department_id TEXT REFERENCES business_departments (id) ON DELETE SET NULL,
        role_title TEXT NOT NULL,
        headcount INTEGER NOT NULL CHECK (headcount > 0),
        status TEXT NOT NULL CHECK (status IN ('planned','open','on_hold','closed')),
        target_date TEXT,
        responsibilities_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX business_hiring_plans_owner_idx ON business_hiring_plans (owner_id, organisation_id, status);

      CREATE TABLE business_candidates (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        hiring_plan_id TEXT NOT NULL REFERENCES business_hiring_plans (id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        email TEXT,
        stage TEXT NOT NULL CHECK (stage IN ('identified','contacted','interview','offer','hired','rejected')),
        notes TEXT NOT NULL DEFAULT '',
        consent_basis TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX business_candidates_owner_idx ON business_candidates (owner_id, hiring_plan_id, stage);

      CREATE TABLE business_onboarding_checklists (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        department_id TEXT REFERENCES business_departments (id) ON DELETE SET NULL,
        role_id TEXT REFERENCES business_roles (id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        steps_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL CHECK (status IN ('draft','active','completed','archived')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE business_training_records (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        role_id TEXT REFERENCES business_roles (id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('planned','in_progress','completed','cancelled')),
        completed_at TEXT,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE business_performance_reviews (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        role_id TEXT REFERENCES business_roles (id) ON DELETE SET NULL,
        period TEXT NOT NULL,
        template_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL CHECK (status IN ('draft','scheduled','completed')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE business_kpi_definitions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        department_id TEXT REFERENCES business_departments (id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        metric_key TEXT NOT NULL CHECK (metric_key IN ('revenue_recorded','expenses_recorded','budget_variance','sales_pipeline_value','lead_conversion','support_resolution','project_completion','operational_task_completion','marketing_experiment_results','hiring_pipeline_progress')),
        source TEXT NOT NULL,
        calculation TEXT NOT NULL,
        period TEXT NOT NULL CHECK (period IN ('month','quarter','year','all')),
        unit TEXT NOT NULL,
        target_value REAL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX business_kpi_definitions_owner_idx ON business_kpi_definitions (owner_id, organisation_id, department_id, metric_key);

      CREATE TABLE business_kpi_snapshots (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        kpi_id TEXT NOT NULL REFERENCES business_kpi_definitions (id) ON DELETE CASCADE,
        period_start TEXT NOT NULL,
        period_end TEXT NOT NULL,
        value REAL,
        available INTEGER NOT NULL CHECK (available IN (0,1)),
        detail TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX business_kpi_snapshots_owner_idx ON business_kpi_snapshots (owner_id, kpi_id, created_at DESC);

      CREATE TABLE business_operational_reports (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        report_type TEXT NOT NULL CHECK (report_type IN ('weekly_management','department','finance','sales','support')),
        period_start TEXT NOT NULL,
        period_end TEXT NOT NULL,
        markdown TEXT NOT NULL,
        data_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      CREATE INDEX business_operational_reports_owner_idx ON business_operational_reports (owner_id, organisation_id, report_type, created_at DESC);

      CREATE TABLE business_approval_references (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        entity_type TEXT NOT NULL CHECK (entity_type IN ('budget','workflow','sop','support_response')),
        entity_id TEXT NOT NULL,
        action TEXT NOT NULL,
        plan_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        approval_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, plan_id, approval_id)
      );
      CREATE INDEX business_approval_references_owner_idx ON business_approval_references (owner_id, organisation_id, entity_type, entity_id);
    `,
  },
  {
    version: 31,
    name: 'business_execution_requests_steps_verification_and_settings',
    sql: `
      CREATE TABLE business_executions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        objective TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        source_type TEXT,
        source_id TEXT,
        status TEXT NOT NULL CHECK (status IN ('draft','awaiting_approval','approved','queued','running','partially_completed','completed','failed','cancelled','verification_required')),
        risk TEXT NOT NULL CHECK (risk IN ('low','medium','high','critical')),
        approval_required INTEGER NOT NULL DEFAULT 0 CHECK (approval_required IN (0,1)),
        approval_plan_id TEXT,
        job_id TEXT,
        conversation_id TEXT,
        cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK (cancel_requested IN (0,1)),
        idempotency_key TEXT,
        failure_code TEXT,
        failure_detail TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        started_at TEXT,
        completed_at TEXT,
        cancelled_at TEXT,
        UNIQUE (owner_id, idempotency_key)
      );
      CREATE INDEX business_executions_owner_idx ON business_executions (owner_id, organisation_id, status, created_at DESC);
      CREATE INDEX business_executions_plan_idx ON business_executions (owner_id, approval_plan_id);

      CREATE TABLE business_execution_steps (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        execution_id TEXT NOT NULL REFERENCES business_executions (id) ON DELETE CASCADE,
        sequence INTEGER NOT NULL,
        capability_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        input_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL CHECK (status IN ('pending','blocked','awaiting_approval','ready','running','completed','failed','cancelled','skipped','verification_required')),
        risk TEXT NOT NULL CHECK (risk IN ('low','medium','high','critical')),
        approval_required INTEGER NOT NULL DEFAULT 0 CHECK (approval_required IN (0,1)),
        external_state INTEGER NOT NULL DEFAULT 0 CHECK (external_state IN (0,1)),
        retry_safe INTEGER NOT NULL DEFAULT 0 CHECK (retry_safe IN (0,1)),
        attempt_count INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 2,
        idempotency_key TEXT NOT NULL,
        approval_task_id TEXT,
        approval_id TEXT,
        started_at TEXT,
        completed_at TEXT,
        failed_at TEXT,
        result_json TEXT,
        error_code TEXT,
        error_detail TEXT,
        verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('verified','unverified','failed','not_applicable')),
        compensation_status TEXT NOT NULL DEFAULT 'not_supported' CHECK (compensation_status IN ('not_supported','available','completed','failed','manual_recovery')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, execution_id, sequence)
      );
      CREATE INDEX business_execution_steps_owner_idx ON business_execution_steps (owner_id, execution_id, sequence);
      CREATE INDEX business_execution_steps_status_idx ON business_execution_steps (owner_id, status);

      CREATE TABLE business_execution_verifications (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        execution_id TEXT NOT NULL REFERENCES business_executions (id) ON DELETE CASCADE,
        step_id TEXT NOT NULL REFERENCES business_execution_steps (id) ON DELETE CASCADE,
        status TEXT NOT NULL CHECK (status IN ('verified','unverified','failed','not_applicable')),
        method TEXT NOT NULL,
        expected_json TEXT NOT NULL DEFAULT '{}',
        observed_json TEXT NOT NULL DEFAULT '{}',
        source_service TEXT NOT NULL,
        evidence_ref TEXT,
        detail TEXT NOT NULL DEFAULT '',
        checked_at TEXT NOT NULL
      );
      CREATE INDEX business_execution_verifications_owner_idx ON business_execution_verifications (owner_id, execution_id, checked_at DESC);

      CREATE TABLE business_execution_attempts (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        execution_id TEXT NOT NULL REFERENCES business_executions (id) ON DELETE CASCADE,
        step_id TEXT NOT NULL REFERENCES business_execution_steps (id) ON DELETE CASCADE,
        attempt_number INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('running','completed','failed','interrupted')),
        started_at TEXT NOT NULL,
        finished_at TEXT,
        worker_id TEXT,
        job_id TEXT,
        result_json TEXT,
        error_code TEXT,
        error_detail TEXT,
        idempotency_key TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT '',
        UNIQUE (owner_id, step_id, attempt_number)
      );
      CREATE INDEX business_execution_attempts_owner_idx ON business_execution_attempts (owner_id, execution_id, step_id, attempt_number);

      CREATE TABLE business_execution_events (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        execution_id TEXT NOT NULL REFERENCES business_executions (id) ON DELETE CASCADE,
        event_type TEXT NOT NULL,
        detail_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      CREATE INDEX business_execution_events_owner_idx ON business_execution_events (owner_id, execution_id, created_at ASC);

      CREATE TABLE business_execution_settings (
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        enabled_capabilities_json TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT NOT NULL,
        PRIMARY KEY (owner_id, organisation_id)
      );
    `,
  },
  {
    version: 32,
    name: 'growth_operations_campaigns_content_leads_experiments_metrics',
    sql: `
      CREATE TABLE growth_objectives (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        objective TEXT NOT NULL,
        metric TEXT NOT NULL,
        baseline_value REAL,
        target_value REAL,
        unit TEXT NOT NULL DEFAULT '',
        period_start TEXT NOT NULL,
        period_end TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft','active','paused','achieved','missed','cancelled')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX growth_objectives_owner_idx ON growth_objectives (owner_id, organisation_id, created_at DESC);

      CREATE TABLE growth_segments (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        criteria_json TEXT NOT NULL DEFAULT '[]',
        manual_include_json TEXT NOT NULL DEFAULT '[]',
        manual_exclude_json TEXT NOT NULL DEFAULT '[]',
        consent_required INTEGER NOT NULL DEFAULT 1 CHECK (consent_required IN (0,1)),
        source TEXT NOT NULL DEFAULT 'owner',
        data_freshness TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX growth_segments_owner_idx ON growth_segments (owner_id, organisation_id, created_at DESC);

      CREATE TABLE growth_campaigns (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        objective_id TEXT REFERENCES growth_objectives (id) ON DELETE SET NULL,
        segment_id TEXT REFERENCES growth_segments (id) ON DELETE SET NULL,
        business_workspace_id TEXT,
        title TEXT NOT NULL,
        objective TEXT NOT NULL,
        value_proposition TEXT NOT NULL,
        channel TEXT NOT NULL CHECK (channel IN ('email','organic_social','search','website','product_announcement','customer_education','referral','partnership','event','retention')),
        status TEXT NOT NULL CHECK (status IN ('draft','ready_for_approval','approved','scheduled','running','paused','completed','failed','cancelled')),
        current_version_id TEXT,
        budget_estimate_minor INTEGER,
        currency TEXT NOT NULL DEFAULT 'NGN',
        planned_start_at TEXT,
        planned_end_at TEXT,
        success_metrics_json TEXT NOT NULL DEFAULT '[]',
        measurement_source TEXT NOT NULL DEFAULT '',
        required_approvals_json TEXT NOT NULL DEFAULT '[]',
        approved_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX growth_campaigns_owner_idx ON growth_campaigns (owner_id, organisation_id, status, created_at DESC);

      CREATE TABLE growth_campaign_versions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        campaign_id TEXT NOT NULL REFERENCES growth_campaigns (id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, campaign_id, version)
      );
      CREATE INDEX growth_campaign_versions_owner_idx ON growth_campaign_versions (owner_id, campaign_id, version DESC);

      CREATE TABLE growth_content_assets (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        campaign_id TEXT REFERENCES growth_campaigns (id) ON DELETE SET NULL,
        kind TEXT NOT NULL CHECK (kind IN ('campaign_brief','social_post','email','landing_page','product_announcement','article','advertising_copy','onboarding','follow_up')),
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        source_refs_json TEXT NOT NULL DEFAULT '[]',
        brand_voice TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('draft','approved','archived')),
        version INTEGER NOT NULL DEFAULT 1,
        generated_by TEXT NOT NULL CHECK (generated_by IN ('owner','provider')),
        provider_model TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX growth_content_assets_owner_idx ON growth_content_assets (owner_id, organisation_id, campaign_id, created_at DESC);

      CREATE TABLE growth_content_versions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        content_asset_id TEXT NOT NULL REFERENCES growth_content_assets (id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        source_refs_json TEXT NOT NULL DEFAULT '[]',
        brand_voice TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('draft','approved','archived')),
        generated_by TEXT NOT NULL CHECK (generated_by IN ('owner','provider')),
        provider_model TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, content_asset_id, version)
      );
      CREATE INDEX growth_content_versions_owner_idx ON growth_content_versions (owner_id, content_asset_id, version DESC);

      CREATE TABLE growth_leads (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        campaign_id TEXT REFERENCES growth_campaigns (id) ON DELETE SET NULL,
        contact_id TEXT NOT NULL REFERENCES business_crm_contacts (id) ON DELETE CASCADE,
        source TEXT NOT NULL,
        attribution_method TEXT NOT NULL CHECK (attribution_method IN ('none','manual','first_touch','last_touch','utm','provider_reported')),
        status TEXT NOT NULL CHECK (status IN ('new','qualified','contacted','converted','disqualified','suppressed')),
        qualification TEXT NOT NULL DEFAULT '',
        consent_status TEXT NOT NULL CHECK (consent_status IN ('unknown','granted','withdrawn','not_required')),
        consent_source TEXT NOT NULL DEFAULT '',
        suppression_reason TEXT,
        opportunity_id TEXT REFERENCES business_sales_opportunities (id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, organisation_id, campaign_id, contact_id)
      );
      CREATE INDEX growth_leads_owner_idx ON growth_leads (owner_id, organisation_id, campaign_id, status, created_at DESC);

      CREATE TABLE growth_experiments (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        campaign_id TEXT REFERENCES growth_campaigns (id) ON DELETE SET NULL,
        segment_id TEXT REFERENCES growth_segments (id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        hypothesis TEXT NOT NULL,
        intervention TEXT NOT NULL,
        control_method TEXT NOT NULL DEFAULT '',
        primary_metric TEXT NOT NULL,
        secondary_metrics_json TEXT NOT NULL DEFAULT '[]',
        start_at TEXT,
        end_at TEXT,
        sample_size_limitations TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('planned','running','completed','cancelled')),
        result TEXT NOT NULL DEFAULT '',
        decision TEXT NOT NULL DEFAULT '',
        completed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX growth_experiments_owner_idx ON growth_experiments (owner_id, organisation_id, campaign_id, status, created_at DESC);

      CREATE TABLE growth_experiment_observations (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        experiment_id TEXT NOT NULL REFERENCES growth_experiments (id) ON DELETE CASCADE,
        metric TEXT NOT NULL,
        value REAL,
        unit TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL,
        period_start TEXT NOT NULL,
        period_end TEXT NOT NULL,
        collected_at TEXT NOT NULL,
        verification_status TEXT NOT NULL CHECK (verification_status IN ('unverified','manual','provider_reported','verified','estimated')),
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX growth_experiment_observations_owner_idx ON growth_experiment_observations (owner_id, experiment_id, collected_at DESC);

      CREATE TABLE growth_metrics (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        campaign_id TEXT REFERENCES growth_campaigns (id) ON DELETE SET NULL,
        experiment_id TEXT REFERENCES growth_experiments (id) ON DELETE SET NULL,
        metric TEXT NOT NULL,
        value REAL,
        unit TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL,
        period_start TEXT NOT NULL,
        period_end TEXT NOT NULL,
        collected_at TEXT NOT NULL,
        verification_status TEXT NOT NULL CHECK (verification_status IN ('unverified','manual','provider_reported','verified','estimated')),
        attribution_method TEXT NOT NULL CHECK (attribution_method IN ('none','manual','first_touch','last_touch','utm','provider_reported')),
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX growth_metrics_owner_idx ON growth_metrics (owner_id, organisation_id, campaign_id, metric, collected_at DESC);

      CREATE TABLE growth_reports (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        campaign_id TEXT REFERENCES growth_campaigns (id) ON DELETE SET NULL,
        report_type TEXT NOT NULL CHECK (report_type IN ('campaign_performance','growth_summary','experiment_result')),
        title TEXT NOT NULL,
        markdown TEXT NOT NULL,
        generated_at TEXT NOT NULL,
        created_by TEXT NOT NULL
      );
      CREATE INDEX growth_reports_owner_idx ON growth_reports (owner_id, organisation_id, generated_at DESC);
    `,
  },
  {
    version: 33,
    name: 'growth_external_integrations_observations_and_sync_runs',
    sql: `
      CREATE TABLE growth_external_connections (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        provider TEXT NOT NULL CHECK (provider IN ('google_analytics_4','google_search_console')),
        account_ref TEXT NOT NULL,
        account_label TEXT NOT NULL DEFAULT '',
        property_ref TEXT NOT NULL,
        property_label TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('connected','permission_insufficient','error','revoked')),
        scopes_json TEXT NOT NULL DEFAULT '[]',
        last_verified_at TEXT,
        last_sync_at TEXT,
        last_success_at TEXT,
        last_error_code TEXT,
        last_error_detail TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, organisation_id, provider, property_ref)
      );
      CREATE INDEX growth_external_connections_owner_idx ON growth_external_connections (owner_id, organisation_id, provider, status);

      CREATE TABLE growth_external_observations (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        connection_id TEXT NOT NULL REFERENCES growth_external_connections (id) ON DELETE CASCADE,
        provider TEXT NOT NULL CHECK (provider IN ('google_analytics_4','google_search_console')),
        metric TEXT NOT NULL,
        value REAL NOT NULL,
        unit TEXT NOT NULL DEFAULT '',
        currency TEXT,
        dimensions_json TEXT NOT NULL DEFAULT '{}',
        period_start TEXT NOT NULL,
        period_end TEXT NOT NULL,
        observed_at TEXT NOT NULL,
        provider_ref TEXT NOT NULL,
        verification_status TEXT NOT NULL CHECK (verification_status IN ('unverified','manual','provider_reported','verified','estimated')),
        source_metadata_json TEXT NOT NULL DEFAULT '{}',
        dedupe_key TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, dedupe_key)
      );
      CREATE INDEX growth_external_observations_owner_idx ON growth_external_observations (owner_id, organisation_id, connection_id, metric, period_start DESC);
      CREATE INDEX growth_external_observations_provider_idx ON growth_external_observations (owner_id, provider, metric, observed_at DESC);

      CREATE TABLE growth_external_sync_runs (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        connection_id TEXT NOT NULL REFERENCES growth_external_connections (id) ON DELETE CASCADE,
        provider TEXT NOT NULL CHECK (provider IN ('google_analytics_4','google_search_console')),
        mode TEXT NOT NULL CHECK (mode IN ('manual','scheduled','backfill')),
        status TEXT NOT NULL CHECK (status IN ('running','completed','partial','failed','cancelled')),
        range_start TEXT NOT NULL,
        range_end TEXT NOT NULL,
        records_read INTEGER NOT NULL DEFAULT 0,
        records_written INTEGER NOT NULL DEFAULT 0,
        records_deduplicated INTEGER NOT NULL DEFAULT 0,
        partial INTEGER NOT NULL DEFAULT 0 CHECK (partial IN (0,1)),
        error_code TEXT,
        error_detail TEXT,
        warnings_json TEXT NOT NULL DEFAULT '[]',
        started_at TEXT NOT NULL,
        completed_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX growth_external_sync_runs_owner_idx ON growth_external_sync_runs (owner_id, organisation_id, connection_id, started_at DESC);
    `,
  },
  {
    version: 34,
    name: 'growth_continuous_intelligence_and_scheduling',
    sql: `
      CREATE TABLE growth_external_backfills (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        connection_id TEXT NOT NULL REFERENCES growth_external_connections (id) ON DELETE CASCADE,
        provider TEXT NOT NULL CHECK (provider IN ('google_analytics_4','google_search_console')),
        requested_start TEXT NOT NULL,
        requested_end TEXT NOT NULL,
        cursor_date TEXT NOT NULL,
        chunk_days INTEGER NOT NULL CHECK (chunk_days BETWEEN 1 AND 90),
        status TEXT NOT NULL CHECK (status IN ('queued','running','paused','completed','partial','failed','cancelled')),
        total_days INTEGER NOT NULL,
        completed_days INTEGER NOT NULL DEFAULT 0,
        records_read INTEGER NOT NULL DEFAULT 0,
        records_written INTEGER NOT NULL DEFAULT 0,
        records_deduplicated INTEGER NOT NULL DEFAULT 0,
        partial INTEGER NOT NULL DEFAULT 0 CHECK (partial IN (0,1)),
        error_code TEXT,
        error_detail TEXT,
        warnings_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        started_at TEXT,
        completed_at TEXT,
        UNIQUE (owner_id, connection_id, requested_start, requested_end)
      );
      CREATE INDEX growth_external_backfills_owner_idx ON growth_external_backfills (owner_id, organisation_id, connection_id, created_at DESC);
      CREATE INDEX growth_external_backfills_status_idx ON growth_external_backfills (owner_id, status, updated_at);

      CREATE TABLE growth_findings (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        connection_id TEXT NOT NULL REFERENCES growth_external_connections (id) ON DELETE CASCADE,
        provider TEXT NOT NULL CHECK (provider IN ('google_analytics_4','google_search_console')),
        section TEXT NOT NULL,
        metric TEXT NOT NULL,
        dimensions_json TEXT NOT NULL DEFAULT '{}',
        current_start TEXT NOT NULL,
        current_end TEXT NOT NULL,
        previous_start TEXT NOT NULL,
        previous_end TEXT NOT NULL,
        current_value REAL NOT NULL,
        previous_value REAL NOT NULL,
        change_absolute REAL NOT NULL,
        change_percent REAL,
        calculation TEXT NOT NULL,
        evidence_quality TEXT NOT NULL CHECK (evidence_quality IN ('provider_reported')),
        confidence TEXT NOT NULL CHECK (confidence IN ('possible','likely','strong')),
        limitations_json TEXT NOT NULL DEFAULT '[]',
        evidence_json TEXT NOT NULL DEFAULT '{}',
        dedupe_key TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('open','dismissed','converted')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, dedupe_key)
      );
      CREATE INDEX growth_findings_owner_idx ON growth_findings (owner_id, organisation_id, provider, created_at DESC);
      CREATE INDEX growth_findings_status_idx ON growth_findings (owner_id, status, created_at DESC);

      CREATE TABLE growth_finding_recommendations (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        finding_id TEXT NOT NULL REFERENCES growth_findings (id) ON DELETE CASCADE,
        action_type TEXT NOT NULL CHECK (action_type IN ('research_request','business_opportunity','growth_experiment','landing_page_task','content_brief','seo_task','campaign_review','operational_report')),
        title TEXT NOT NULL,
        recommendation TEXT NOT NULL,
        evidence_json TEXT NOT NULL DEFAULT '[]',
        uncertainty TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('proposed','converted','dismissed')),
        converted_ref_type TEXT,
        converted_ref_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX growth_finding_recommendations_owner_idx ON growth_finding_recommendations (owner_id, organisation_id, created_at DESC);
      CREATE INDEX growth_finding_recommendations_finding_idx ON growth_finding_recommendations (owner_id, finding_id, created_at DESC);
    `,
  },
  {
    version: 35,
    name: 'enterprise_financial_operations_and_revenue_intelligence',
    sql: `
      ALTER TABLE business_budgets ADD COLUMN project_id TEXT;
      ALTER TABLE business_budgets ADD COLUMN campaign_id TEXT;
      ALTER TABLE business_budgets ADD COLUMN scope TEXT NOT NULL DEFAULT 'organisation';
      ALTER TABLE business_budgets ADD COLUMN threshold_percent INTEGER NOT NULL DEFAULT 80;
      ALTER TABLE business_budgets ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE business_budgets ADD COLUMN approved_at TEXT;
      ALTER TABLE business_budgets ADD COLUMN approved_by TEXT;

      ALTER TABLE business_financial_entries ADD COLUMN entry_type TEXT NOT NULL DEFAULT 'income';
      ALTER TABLE business_financial_entries ADD COLUMN provenance TEXT NOT NULL DEFAULT 'manual';
      ALTER TABLE business_financial_entries ADD COLUMN vendor TEXT;
      ALTER TABLE business_financial_entries ADD COLUMN customer_id TEXT REFERENCES business_crm_contacts (id) ON DELETE SET NULL;
      ALTER TABLE business_financial_entries ADD COLUMN campaign_id TEXT;
      ALTER TABLE business_financial_entries ADD COLUMN cost_centre TEXT;
      ALTER TABLE business_financial_entries ADD COLUMN base_amount_minor INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE business_financial_entries ADD COLUMN exchange_rate REAL;
      ALTER TABLE business_financial_entries ADD COLUMN exchange_rate_source TEXT;
      ALTER TABLE business_financial_entries ADD COLUMN due_on TEXT;
      ALTER TABLE business_financial_entries ADD COLUMN settled_on TEXT;
      ALTER TABLE business_financial_entries ADD COLUMN evidence_ref TEXT;
      ALTER TABLE business_financial_entries ADD COLUMN source_ref TEXT;
      ALTER TABLE business_financial_entries ADD COLUMN reverses_entry_id TEXT REFERENCES business_financial_entries (id) ON DELETE SET NULL;
      ALTER TABLE business_financial_entries ADD COLUMN idempotency_key TEXT;
      ALTER TABLE business_financial_entries ADD COLUMN created_by TEXT NOT NULL DEFAULT 'owner';
      ALTER TABLE business_financial_entries ADD COLUMN updated_by TEXT NOT NULL DEFAULT 'owner';
      UPDATE business_financial_entries SET base_amount_minor = amount_minor;
      UPDATE business_financial_entries SET entry_type = CASE WHEN kind = 'revenue' THEN 'income' ELSE 'operating_expense' END;
      CREATE UNIQUE INDEX business_financial_entries_idempotency_idx ON business_financial_entries (owner_id, organisation_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
      CREATE INDEX business_financial_entries_finance_idx ON business_financial_entries (owner_id, organisation_id, entry_type, occurred_on DESC);

      CREATE TABLE finance_invoices (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        customer_id TEXT REFERENCES business_crm_contacts (id) ON DELETE SET NULL,
        campaign_id TEXT,
        document_type TEXT NOT NULL CHECK (document_type IN ('invoice','quote')),
        number TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft','approved_for_dispatch','sent','partially_paid','paid','overdue','void')),
        issue_on TEXT NOT NULL,
        due_on TEXT NOT NULL,
        currency TEXT NOT NULL,
        subtotal_minor INTEGER NOT NULL CHECK (subtotal_minor >= 0),
        tax_minor INTEGER NOT NULL CHECK (tax_minor >= 0),
        total_minor INTEGER NOT NULL CHECK (total_minor >= 0),
        paid_minor INTEGER NOT NULL DEFAULT 0 CHECK (paid_minor >= 0),
        credited_minor INTEGER NOT NULL DEFAULT 0 CHECK (credited_minor >= 0),
        balance_minor INTEGER NOT NULL CHECK (balance_minor >= 0),
        notes TEXT NOT NULL DEFAULT '',
        payment_terms TEXT NOT NULL DEFAULT '',
        recipient TEXT,
        version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
        payload_hash TEXT NOT NULL,
        approved_execution_id TEXT,
        approved_at TEXT,
        sent_at TEXT,
        voided_at TEXT,
        idempotency_key TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, organisation_id, number)
      );
      CREATE UNIQUE INDEX finance_invoices_idempotency_idx ON finance_invoices (owner_id, organisation_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
      CREATE INDEX finance_invoices_owner_idx ON finance_invoices (owner_id, organisation_id, status, due_on);

      CREATE TABLE finance_invoice_lines (
        id TEXT PRIMARY KEY,
        invoice_id TEXT NOT NULL REFERENCES finance_invoices (id) ON DELETE CASCADE,
        description TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK (quantity > 0),
        unit_amount_minor INTEGER NOT NULL CHECK (unit_amount_minor >= 0),
        tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps BETWEEN 0 AND 10000),
        subtotal_minor INTEGER NOT NULL CHECK (subtotal_minor >= 0),
        tax_minor INTEGER NOT NULL CHECK (tax_minor >= 0),
        total_minor INTEGER NOT NULL CHECK (total_minor >= 0),
        sort_order INTEGER NOT NULL
      );
      CREATE INDEX finance_invoice_lines_invoice_idx ON finance_invoice_lines (invoice_id, sort_order);

      CREATE TABLE finance_invoice_payments (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        invoice_id TEXT NOT NULL REFERENCES finance_invoices (id) ON DELETE CASCADE,
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        currency TEXT NOT NULL,
        paid_on TEXT NOT NULL,
        method TEXT NOT NULL DEFAULT 'manual',
        reference TEXT,
        verification TEXT NOT NULL CHECK (verification IN ('unverified','verified')),
        idempotency_key TEXT NOT NULL,
        recorded_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (owner_id, invoice_id, idempotency_key)
      );
      CREATE INDEX finance_invoice_payments_invoice_idx ON finance_invoice_payments (owner_id, invoice_id, paid_on);

      CREATE TABLE finance_credit_notes (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        invoice_id TEXT NOT NULL REFERENCES finance_invoices (id) ON DELETE CASCADE,
        number TEXT NOT NULL,
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        currency TEXT NOT NULL,
        reason TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft','applied','void')),
        version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
        payload_hash TEXT NOT NULL,
        approved_execution_id TEXT,
        applied_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, organisation_id, number)
      );
      CREATE INDEX finance_credit_notes_invoice_idx ON finance_credit_notes (owner_id, invoice_id, status);

      CREATE TABLE finance_recurring_costs (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        department_id TEXT REFERENCES business_departments (id) ON DELETE SET NULL,
        budget_id TEXT REFERENCES business_budgets (id) ON DELETE SET NULL,
        vendor TEXT NOT NULL,
        category TEXT NOT NULL,
        cost_centre TEXT,
        description TEXT NOT NULL DEFAULT '',
        expected_amount_minor INTEGER NOT NULL CHECK (expected_amount_minor > 0),
        currency TEXT NOT NULL,
        frequency TEXT NOT NULL CHECK (frequency IN ('weekly','monthly','quarterly','annual')),
        next_due_on TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('active','paused','cancelled')),
        schedule_id TEXT,
        last_matched_entry_id TEXT REFERENCES business_financial_entries (id) ON DELETE SET NULL,
        last_matched_on TEXT,
        version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX finance_recurring_costs_owner_idx ON finance_recurring_costs (owner_id, organisation_id, status, next_due_on);

      CREATE TABLE business_budget_revisions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        budget_id TEXT NOT NULL REFERENCES business_budgets (id) ON DELETE CASCADE,
        version INTEGER NOT NULL CHECK (version > 0),
        reason TEXT NOT NULL,
        previous_lines_json TEXT NOT NULL,
        proposed_lines_json TEXT NOT NULL,
        proposed_threshold_percent INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('proposed','approved','rejected')),
        payload_hash TEXT NOT NULL,
        approved_execution_id TEXT,
        approved_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (owner_id, budget_id, version)
      );
      CREATE INDEX business_budget_revisions_budget_idx ON business_budget_revisions (owner_id, budget_id, status, version DESC);

      CREATE TABLE finance_forecasts (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        horizon_months INTEGER NOT NULL CHECK (horizon_months BETWEEN 1 AND 24),
        currency TEXT NOT NULL,
        method TEXT NOT NULL,
        confidence TEXT NOT NULL CHECK (confidence IN ('low','medium','high')),
        assumptions_json TEXT NOT NULL DEFAULT '[]',
        warnings_json TEXT NOT NULL DEFAULT '[]',
        historical_json TEXT NOT NULL DEFAULT '[]',
        scenarios_json TEXT NOT NULL DEFAULT '[]',
        input_entry_count INTEGER NOT NULL,
        data_start TEXT NOT NULL,
        data_end TEXT NOT NULL,
        generated_at TEXT NOT NULL
      );
      CREATE INDEX finance_forecasts_owner_idx ON finance_forecasts (owner_id, organisation_id, generated_at DESC);

      CREATE TABLE finance_audit_events (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL REFERENCES business_organisations (id) ON DELETE CASCADE,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        action TEXT NOT NULL,
        detail_json TEXT NOT NULL DEFAULT '{}',
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX finance_audit_events_owner_idx ON finance_audit_events (owner_id, organisation_id, created_at DESC);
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

    const foreignKeyRow = db.prepare('PRAGMA foreign_keys').get() as
      { foreign_keys?: number } | undefined;
    const restoreForeignKeys =
      migration.disableForeignKeys === true && Number(foreignKeyRow?.foreign_keys) === 1;
    if (restoreForeignKeys) db.exec('PRAGMA foreign_keys = OFF');
    try {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.exec(migration.sql);
        if (migration.disableForeignKeys) {
          const violations = db.prepare('PRAGMA foreign_key_check').all();
          if (violations.length > 0) {
            throw new MigrationError(
              `Migration ${migration.version} (${migration.name}) left foreign-key violations.`,
            );
          }
        }
        db.prepare(
          'INSERT INTO schema_migrations (version, name, applied_at, checksum) VALUES (?, ?, ?, ?)',
        ).run(migration.version, migration.name, now(), checksum);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    } finally {
      if (restoreForeignKeys) db.exec('PRAGMA foreign_keys = ON');
    }

    result.applied.push(migration.version);
  }

  return result;
}
