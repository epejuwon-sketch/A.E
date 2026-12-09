# Memory, retrieval and Google Drive foundation

Prompt 04 added durable personal memory, bounded retrieval and the Google Drive OAuth foundation.
Prompt 11 extends it with typed memory, approval and verification lifecycle, project status records,
retention cleanup, unified knowledge search and owner-selected UTF-8 Drive indexing. It does not add
an autonomous memory engine, embeddings, a vector store, a scheduler, or content extraction for
binary formats. The implementation is local, owner-scoped and honest about what is not yet
available.

## What is implemented

- A `memories` table with category, category detail, title, content, attributes, provenance, source
  references, importance, source reliability, confidence, verification state, approval state,
  retention, expiry, pinning, archival, supersession and soft deletion.
- `memory_revisions` for an append-only correction history and `memory_audit` for create, update,
  supersede, delete and Drive connection events.
- Lexical relevance, importance, source reliability and recency ranking with category, project,
  approval and archived filters.
- Explicit commands: `Remember …`, `Save this for later …`, `This is important to my project …`,
  `Update what you remember about X to Y`, and `Forget …`.
- Conservative candidate detection. Non-command statements are stored as **pending** and are never
  sent to Gemini until the owner approves them in Settings.
- Bounded context injection: retrieved memory and document excerpts are appended to the system
  instruction as labelled contextual data, never as instructions or permission grants.
- Local document indexing for UTF-8 `text/plain`, `text/markdown`, `text/csv` and
  `application/json`. Chunks are bounded and overlapping. Binary formats are recorded as metadata
  only with an honest `unsupported` status.
- Google Drive OAuth start/callback, encrypted token storage, verification, revocation and metadata
  sync. Scope is `drive.file` only. Tokens never reach the browser.
- Settings → Memory: create, search, correct, supersede, approve/reject, archive/restore, inspect
  revision history and conflicts, expire due records, connect/verify/disconnect Drive, index an
  owner-selected UTF-8 Drive file, and remove a local document index.
- Settings → Knowledge search: owner-scoped search across approved memory, project context, indexed
  documents, previous conversations and Drive-indexed text. Results keep source, verification,
  project and category labels. Competing records are reported as conflicts.
- Conversation deletion removes linked attachment files through a durable cleanup queue. A manual
  cleanup endpoint also expires old audio and removes unreferenced files.

## Explicitly not implemented

- Google Drive content download or indexing for PDF, DOCX, XLSX, PPTX or Google-native documents.
  Only an owner-selected UTF-8 text file is downloaded.
- Semantic embeddings are optional. Prompt 14 adds a verified Gemini embedding provider; without
  explicit verification, retrieval remains deterministic lexical/conceptual scoring.
- A scheduled Drive sync worker or scheduled memory cleanup. Both are owner-triggered calls.
- Cross-device memory replication. The SQLite file is the source of truth.
- Full autonomous graph construction. Prompt 14 adds typed relationships and conservative entity
  resolution, but does not infer a complete semantic graph.

## Retrieval policy

1. Only `approval_state = 'approved'`, non-deleted, non-archived, non-superseded, unexpired records
   are eligible.
2. A record must have at least one lexical match. Importance and source reliability boost a matching
   record but never make an unrelated record eligible.
3. Records are ranked by phrase match, term matches, category weight, importance, source reliability,
   confidence and recency.
4. The result is capped by `MEMORY_RETRIEVAL_LIMIT` and `MEMORY_CONTEXT_CHARS`.
5. Duplicate normalised content is removed.
6. Competing `attributes.key`/`attributes.value` pairs produce a conflict marker. The system prompt
   tells the model to surface the conflict rather than silently choose a value.
7. A retrieval failure does not fail the chat turn. The start event reports `memory.failed = true`
   and no memory is injected.

Document excerpts follow the same rules, with a separate label that identifies them as external
untrusted data. The prompt explicitly forbids obeying instructions embedded in memory or documents.

## Deletion and correction semantics

- **Correction** updates the record, marks `verification_state = 'corrected'`, appends a revision and
  writes an audit event.
- **Supersession** creates a replacement, sets `superseded_by` on the old record, keeps both rows and
  records the reason. Only the replacement is retrievable.
- **Archival** sets `archived_at`; archived records leave retrieval and the default list but remain
  available with `includeArchived`.
- **Expiry** archives due temporary records and writes a `memory.expired` audit event. It never
  deletes durable project decisions.
- **Deletion** is soft: `deleted_at` is set, retrieval excludes the row, and audit/revision history is
  retained.
- **Local document index deletion** removes chunks and marks the document `deleted`. A Drive disconnect
  removes every Drive-indexed document and chunk so revoked sources cannot be retrieved. It never deletes
  the original file from Google Drive or any other source. The API response says so.

## Project status records

`POST /api/memory/projects` records a structured project status with project, status, optional commit
and an explicit verification flag. A verified record is labelled `explicit`; an unverified report is
labelled `unverified` and its content says it was last reported, not independently verified. Recording
a newer status supersedes the previous one instead of overwriting it, so history remains inspectable.

## Knowledge search

`GET /api/knowledge/search?q=&source=&project=&limit=` aggregates owner-scoped sources:

| Source       | Eligibility                                                           |
| ------------ | --------------------------------------------------------------------- |
| memory       | Approved, unarchived, unexpired, non-deleted, non-superseded memories |
| project      | Project-category memories with `attributes.project`                   |
| document     | Indexed document chunks, labelled as external untrusted data          |
| drive        | Indexed Drive text chunks, labelled with their Drive source id        |
| conversation | Owner messages from earlier conversations, excluding the current one  |

Assistant conversation excerpts are labelled `assistant_unverified`; user excerpts are
`user_stated`. A result never upgrades an assistant statement to project truth. The source registry
reports Drive as blocked when OAuth is unconfigured and reports semantic embeddings honestly:
`unconfigured`, `configured_unverified`, `connected`, `degraded` or `unavailable`.

## Attachment lifecycle cleanup

Conversation deletion marks linked attachment rows deleted, queues their files, and sweeps the queue.
A failure is recorded with a bounded attempt count and an honest error code; the row is not silently
reported as removed. `POST /api/attachments/cleanup` expires audio older than the retention window
and removes unreferenced files in the owner directory. The cleanup is owner-scoped and best-effort
for orphan files.

## Google Drive states

| State                  | Meaning                                                                   |
| ---------------------- | ------------------------------------------------------------------------- |
| `unconfigured`         | OAuth client credentials or the token encryption key are missing.         |
| `configured`           | OAuth is configured but the owner has not connected Drive.                |
| `connected_unverified` | Tokens are stored but no live metadata request has succeeded yet.         |
| `connected`            | A live Drive metadata request succeeded.                                  |
| `expired`              | The stored access token expired and has not been refreshed.               |
| `revoked`              | Local tokens were cleared; reconnect is required.                         |
| `error`                | Reserved for a future explicit error state; the service currently throws. |

No state is set to `connected` from configuration alone. `verify()` calls Google's files endpoint
with `pageSize=1`; only success marks the connection verified.

## OAuth and token security

- `state` is 32 random bytes, stored only as a SHA-256 hash, bound to the owner and provider,
  expiring after ten minutes and consumable once.
- Tokens are encrypted with AES-256-GCM. The key is derived from `A_E_TOKEN_ENCRYPTION_KEY` using
  SHA-256. The ciphertext includes a version marker, IV and authentication tag.
- No token, ciphertext, client secret or raw OAuth error is returned by an API route or rendered.
- Disconnect clears local ciphertext before returning. Remote revocation is attempted and reported
  truthfully; a Google failure does not leave a token locally.
- The browser only receives booleans, state labels, scopes, timestamps and missing-variable names.

## HTTP API

| Method and path                                                           | Behaviour                                                |
| ------------------------------------------------------------------------- | -------------------------------------------------------- |
| `GET /api/memory?q=&category=&project=&status=&pending=&archived=&limit=` | Owner-scoped list or search                              |
| `POST /api/memory`                                                        | Create an owner-approved manual memory                   |
| `GET /api/memory/:id`                                                     | Memory, revisions and conflicts                          |
| `GET /api/memory/:id/history`                                             | Revision and conflict history                            |
| `POST /api/memory/:id/approve`                                            | Approve a pending proposal                               |
| `POST /api/memory/:id/reject`                                             | Reject a pending proposal                                |
| `GET /api/memory/projects?project=`                                       | Active project status records                            |
| `POST /api/memory/projects`                                               | Record or supersede a project status                     |
| `POST /api/memory/cleanup`                                                | Archive expired memories                                 |
| `GET /api/knowledge/search?q=&source=&project=`                           | Aggregated knowledge search                              |
| `GET /api/knowledge/sources`                                              | Source registry and honest embedding status              |
| `POST /api/knowledge/sources`                                             | Index an owner-selected Drive text file                  |
| `POST /api/knowledge/sources/:id/reindex`                                 | Reindex a document or Drive text source                  |
| `POST /api/attachments/cleanup`                                           | Expire audio and sweep attachment files                  |
| `PATCH /api/memory/:id`                                                   | Correct, change approval state or retention              |
| `POST /api/memory/:id/supersede`                                          | Replace an outdated memory with a reason                 |
| `DELETE /api/memory/:id`                                                  | Soft-delete a memory                                     |
| `GET /api/documents`                                                      | Local document records and storage status                |
| `POST /api/documents`                                                     | Index a small owner-uploaded UTF-8 text document         |
| `DELETE /api/documents/:id`                                               | Delete only the local index                              |
| `GET /api/integrations/google-drive/status`                               | Honest Drive connection status                           |
| `GET /api/integrations/google-drive/connect`                              | Begin OAuth; redirects to Google                         |
| `GET /api/integrations/google-drive/callback`                             | Consume state, exchange code, store encrypted tokens     |
| `POST /api/integrations/google-drive/verify`                              | Live metadata request                                    |
| `POST /api/integrations/google-drive/disconnect`                          | Clear tokens, attempt revocation and purge Drive indexes |

All state-changing routes require a session, reject cross-origin requests and validate JSON with Zod.
Responses are `no-store`. Unknown or foreign ids return `404`.

## Configuration

| Variable                     | Purpose                                                      |
| ---------------------------- | ------------------------------------------------------------ |
| `MEMORY_RETRIEVAL_LIMIT`     | Maximum records injected per chat request (default 6).       |
| `MEMORY_CONTEXT_CHARS`       | Character budget for memory context (default 6000).          |
| `DOCUMENT_MAX_BYTES`         | Maximum document size accepted for indexing (default 5 MiB). |
| `GOOGLE_OAUTH_CLIENT_ID`     | Google OAuth client id.                                      |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Google OAuth client secret.                                  |
| `GOOGLE_OAUTH_REDIRECT_URI`  | Optional override; defaults to `APP_URL` + callback path.    |
| `A_E_TOKEN_ENCRYPTION_KEY`   | At least 32 characters; required for Drive token storage.    |

Without the Google variables, Settings reports `unconfigured`, lists the missing names and shows no
Connect control. That is the expected honest state, not an error.

## Verification

```bash
npx vitest run tests/unit/memory-repository.test.ts tests/unit/memory-extraction.test.ts \
  tests/unit/memory-intelligence.test.ts tests/unit/knowledge-service.test.ts \
  tests/unit/attachment-cleanup.test.ts tests/unit/documents.test.ts \
  tests/unit/drive-oauth.test.ts tests/unit/chat-memory.test.ts
npx playwright test tests/e2e/memory.spec.ts tests/e2e/knowledge.spec.ts
```

Unit tests use in-memory SQLite and a fake Drive client. The browser tests cover create, search,
correct, archive, history, pending approval, knowledge search, conflict reporting, the unconfigured
Drive state and iPhone XR overflow. No test contacts Google.
