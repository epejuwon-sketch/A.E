# Data, authentication and conversation API

Prompts 02–04 add durable conversations, streamed assistant replies, server-side sessions and the
personal memory / document foundation. Everything here is implemented and covered by unit,
component and browser tests.

## Storage

`node:sqlite` (the built-in SQLite driver in Node.js 22.5+) opens the database named by
`A_E_DATABASE_PATH`. The default is `.data/a-e.db`; `:memory:` is supported for tests. The
directory is created on demand and is ignored by git.

Migrations live in `src/lib/db/migrations.ts`. They are immutable, ordered and checksummed. The
runner records each version in `schema_migrations` and refuses to continue if a previously applied
migration changed. A failed migration rolls back.

### Schema (version 3)

| Table                       | Purpose                                                                 |
| --------------------------- | ----------------------------------------------------------------------- |
| `conversations`             | Owner, title, timestamps, `saved` flag, denormalised message count      |
| `messages`                  | Owner, conversation, role, content, status, sequence, provider metadata |
|                             | plus input/output tokens, finish reason and safe error code             |
| `sessions`                  | Signed session id, subject, role, auth method, expiry and revocation    |
| `memories`                  | Owner, category, content, provenance, approval, retention, supersession |
| `memory_revisions`          | Append-only correction history                                          |
| `memory_audit`              | Create/update/delete/Drive connection audit events                      |
| `documents`                 | Local index metadata for uploads, Drive files and generated documents   |
| `document_chunks`           | Heading-aware chunks with section path, character offsets and metadata  |
| `knowledge_relationships`   | Typed owner-scoped relationships with provenance and evidence           |
| `knowledge_entities`        | Deterministic entities with aliases and linked records                  |
| `knowledge_embeddings`      | Optional verified Gemini vectors with content hashes and status         |
| `knowledge_conflicts`       | Persisted contradictions, changes and competing values                  |
| `knowledge_retrieval_audit` | Query hash, strategy, source counts and context budget metadata         |
| `oauth_states`              | Hashed, single-use, owner-bound OAuth state                             |
| `drive_connections`         | Encrypted Google Drive token set and verification timestamps            |
| `schema_migrations`         | Applied version, name and checksum                                      |

Indexes cover owner recency, saved conversations, message order, session expiry, memory category and
approval state, document recency and chunks. Foreign keys cascade from conversations to messages and
from documents to chunks. Every query filters by `owner_id`; repositories never return another
owner's row.

### Repository contract

`ConversationRepository` exposes `describe`, `list`, `get`, `create`, `appendMessage`,
`updateMessage`, `findMessageByRequestId`, `reconcilePendingMessages`, `rename`, `setSaved` and
`remove`. It is asynchronous so a remote store can replace SQLite without changing callers. SQLite
itself is synchronous; the implementation says so with a file-level lint rationale.

`MemoryRepository` exposes `describe`, `create`, `get`, `list`, `search`, `update`, `supersede`,
`remove`, `retrieve`, `revisions`, `audit` and `findConflicts`. `DocumentRepository` exposes
`ingest`, `registerMetadata`, `get`, `list`, `search`, `removeLocalIndex` and `describe`. The full
memory policy is in [`memory-and-drive.md`](memory-and-drive.md).

Assistant messages move through `pending`, `complete`, `failed`, `cancelled` or `interrupted`. A
partial unique index on `(owner_id, conversation_id, request_id)` for assistant rows makes retries
idempotent. A `pending` turn older than five minutes is marked `interrupted` when the conversation
is next read, so a process restart cannot leave a reply apparently in flight forever.

## Authentication

Two passphrase credentials can exist:

| Variable                    | Role     | Purpose                     |
| --------------------------- | -------- | --------------------------- |
| `A_E_OWNER_PASSPHRASE_HASH` | `member` | Normal owner access         |
| `A_E_ADMIN_PASSPHRASE_HASH` | `admin`  | CARAVAN administrative area |

Generate a hash without writing the passphrase to shell history:

```bash
printf '%s' 'your long passphrase' | node scripts/hash-passphrase.mjs
```

The script prints a `scrypt$1$16384$8$1$salt$key` string. Passphrases must be 12–512 characters.
Both hashes are always compared, so response timing does not reveal which credential exists. The
administrative credential wins if both match.

Sessions are HMAC-SHA256 signed cookies (`ae_session`): HttpOnly, SameSite=Lax, Secure in
production, seven-day expiry. The signed token is also recorded in the `sessions` table. Every
request verifies both the signature and the registry row, so logout and revocation take effect
immediately instead of waiting for expiry.

Login is rate limited to five attempts per five minutes per address. `A_E_LOGIN_RATE_LIMIT` exists
only to keep isolated test environments from throttling themselves; production leaves it unset.

## HTTP API

| Method and path                                  | Behaviour                                                     |
| ------------------------------------------------ | ------------------------------------------------------------- |
| `POST /api/auth/login`                           | Passphrase → session cookie                                   |
| `POST /api/auth/logout`                          | Revoke this session, clear the cookie                         |
| `POST /api/auth/revoke-all`                      | Revoke every live session for the subject                     |
| `GET /api/auth/status`                           | Authenticated flag, role, expiry, provider states             |
| `GET /api/conversations?limit=&cursor=`          | Owner-scoped page of conversation summaries                   |
| `POST /api/conversations`                        | Create an empty conversation                                  |
| `GET /api/conversations/:id`                     | Conversation with ordered messages                            |
| `PATCH /api/conversations/:id`                   | Rename and/or set the saved flag                              |
| `DELETE /api/conversations/:id`                  | Delete the conversation and its messages                      |
| `POST /api/conversations/:id/messages`           | Stream a Gemini reply as SSE; body `{content}` or `{retryOf}` |
| `GET /api/conversations/:id/messages?after=`     | Messages after a sequence, for reconnect reconciliation       |
| `GET /api/intelligence/status`                   | Current honest provider status                                |
| `POST /api/intelligence/verify`                  | Bounded live verification; rate limited                       |
| `GET /api/capabilities`                          | Capability registry with requirements and evidence            |
| `GET /api/memory`                                | Owner-scoped memory list or search                            |
| `POST /api/memory`                               | Create an approved manual memory                              |
| `GET/PATCH/DELETE /api/memory/:id`               | Read, correct/approve or soft-delete a memory                 |
| `POST /api/memory/:id/supersede`                 | Replace an outdated memory with a reason                      |
| `GET/POST /api/documents`                        | List records or index small UTF-8 text                        |
| `DELETE /api/documents/:id`                      | Delete the local index only                                   |
| `GET /api/integrations/google-drive/status`      | Honest Drive state                                            |
| `GET /api/integrations/google-drive/connect`     | Start OAuth                                                   |
| `GET /api/integrations/google-drive/callback`    | Finish OAuth and store encrypted tokens                       |
| `POST /api/integrations/google-drive/verify`     | Live metadata verification                                    |
| `POST /api/integrations/google-drive/disconnect` | Clear local tokens and attempt revocation                     |

All state-changing routes reject cross-origin requests and validate JSON with Zod. Responses are
`no-store`. Anonymous requests receive `401`; unknown or foreign conversation ids receive `404`, so
existence is not disclosed. The message route returns `409` JSON before opening a stream when Gemini
is unconfigured or unverified, so an unanswered prompt is never stored.

The SSE contract uses named events: `start`, `delta`, `done`, `cancelled` and `error`. Every
terminal event carries the persisted assistant message and updated conversation summary. A 15-second
comment heartbeat keeps intermediaries from closing an idle stream.

## Browser client

`src/lib/client/api.ts` is a small typed wrapper over `fetch` with same-origin credentials and a
consistent `ApiError`. `src/lib/client/chat-stream.ts` parses SSE incrementally, including events
split across transport chunks, and rejects malformed JSON rather than inventing output.
`src/lib/client/pending-message.ts` hands the first message from `/chat` to `/chat/[id]` without
putting content in the URL.

## Operational notes

- Back up `.data/a-e.db` together with its `-wal` and `-shm` siblings, or use SQLite's online backup.
- Deleting the database file resets conversations, sessions, memory, documents and Drive connections;
  passphrase hashes and OAuth credentials are environment configuration and survive.
- Drive tokens are encrypted with `A_E_TOKEN_ENCRYPTION_KEY`. Changing that key makes stored tokens
  undecryptable; disconnect and reconnect instead of trying to recover them.
- The schema is single-owner by design. Multi-user isolation would need an ownership model, not
  just an owner column.
