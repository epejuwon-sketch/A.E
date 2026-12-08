# Memory, retrieval and Google Drive foundation

Prompt 04 adds durable personal memory, bounded retrieval and the Google Drive OAuth foundation. It
does not add an autonomous memory engine, Drive content indexing for every format, embeddings, or a
background sync worker. The implementation is local, owner-scoped and honest about what is not yet
available.

## What is implemented

- A `memories` table with category, content, attributes, provenance, source references, confidence,
  verification state, approval state, retention, expiry, supersession and soft deletion.
- `memory_revisions` for an append-only correction history and `memory_audit` for create, update,
  supersede, delete and Drive connection events.
- Keyword and recency ranking with category, project and owner filters.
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
- Settings → Memory: create, search, correct, supersede, approve/reject, delete, inspect provenance,
  connect/verify/disconnect Drive, and remove a local document index.

## Explicitly not implemented

- Google Drive content download or indexing for PDF, DOCX, XLSX, PPTX or Google-native documents.
- Embeddings or vector search. Ranking is deterministic keyword/recency scoring.
- A scheduled Drive sync worker. Metadata sync is an owner-triggered service call.
- Automatic retention cleanup. Expiry is enforced during retrieval, not by a background job.
- Cross-device memory replication. The SQLite file is the source of truth.

## Retrieval policy

1. Only `approval_state = 'approved'`, non-deleted, non-superseded, unexpired records are eligible.
2. Records are ranked by phrase match, term matches, category weight, confidence and recency.
3. The result is capped by `MEMORY_RETRIEVAL_LIMIT` and `MEMORY_CONTEXT_CHARS`.
4. Duplicate normalised content is removed.
5. Competing `attributes.key`/`attributes.value` pairs produce a conflict marker. The system prompt
   tells the model to surface the conflict rather than silently choose a value.
6. A retrieval failure does not fail the chat turn. The start event reports `memory.failed = true`
   and no memory is injected.

Document excerpts follow the same rules, with a separate label that identifies them as external
untrusted data. The prompt explicitly forbids obeying instructions embedded in memory or documents.

## Deletion and correction semantics

- **Correction** updates the record, marks `verification_state = 'corrected'`, appends a revision and
  writes an audit event.
- **Supersession** creates a replacement, sets `superseded_by` on the old record, keeps both rows and
  records the reason. Only the replacement is retrievable.
- **Deletion** is soft: `deleted_at` is set, retrieval excludes the row, and audit/revision history is
  retained.
- **Local document index deletion** removes chunks and marks the document `deleted`. It never deletes
  the original file from Google Drive or any other source. The API response says so.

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

| Method and path                                  | Behaviour                                            |
| ------------------------------------------------ | ---------------------------------------------------- |
| `GET /api/memory?q=&category=&pending=&limit=`   | Owner-scoped list or search                          |
| `POST /api/memory`                               | Create an owner-approved manual memory               |
| `GET /api/memory/:id`                            | Memory, revisions and conflicts                      |
| `PATCH /api/memory/:id`                          | Correct, change approval state or retention          |
| `POST /api/memory/:id/supersede`                 | Replace an outdated memory with a reason             |
| `DELETE /api/memory/:id`                         | Soft-delete a memory                                 |
| `GET /api/documents`                             | Local document records and storage status            |
| `POST /api/documents`                            | Index a small owner-uploaded UTF-8 text document     |
| `DELETE /api/documents/:id`                      | Delete only the local index                          |
| `GET /api/integrations/google-drive/status`      | Honest Drive connection status                       |
| `GET /api/integrations/google-drive/connect`     | Begin OAuth; redirects to Google                     |
| `GET /api/integrations/google-drive/callback`    | Consume state, exchange code, store encrypted tokens |
| `POST /api/integrations/google-drive/verify`     | Live metadata request                                |
| `POST /api/integrations/google-drive/disconnect` | Clear local tokens and attempt revocation            |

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
  tests/unit/documents.test.ts tests/unit/drive-oauth.test.ts tests/unit/chat-memory.test.ts
npx playwright test tests/e2e/memory.spec.ts
```

Unit tests use in-memory SQLite and a fake Drive client. The browser test covers create, search,
correct and delete, plus the unconfigured Drive state and iPhone XR overflow. No test contacts Google.
