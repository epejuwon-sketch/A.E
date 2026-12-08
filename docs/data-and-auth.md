# Data, authentication and conversation API

Prompt 02 adds the first durable application data: conversations, messages and server-side
sessions. Everything here is implemented and covered by unit, component and browser tests.

## Storage

`node:sqlite` (the built-in SQLite driver in Node.js 22.5+) opens the database named by
`A_E_DATABASE_PATH`. The default is `.data/a-e.db`; `:memory:` is supported for tests. The
directory is created on demand and is ignored by git.

Migrations live in `src/lib/db/migrations.ts`. They are immutable, ordered and checksummed. The
runner records each version in `schema_migrations` and refuses to continue if a previously applied
migration changed. A failed migration rolls back.

### Schema (version 1)

| Table               | Purpose                                                                 |
| ------------------- | ----------------------------------------------------------------------- |
| `conversations`     | Owner, title, timestamps, `saved` flag, denormalised message count      |
| `messages`          | Owner, conversation, role, content, status, sequence, provider metadata |
| `sessions`          | Signed session id, subject, role, auth method, expiry and revocation    |
| `schema_migrations` | Applied version, name and checksum                                      |

Indexes cover owner recency, saved conversations, message order and session expiry. Foreign keys
cascade from conversations to messages. Every query filters by `owner_id`; the repository never
returns another owner's row.

### Repository contract

`ConversationRepository` exposes `describe`, `list`, `get`, `create`, `appendMessage`, `rename`,
`setSaved` and `remove`. It is asynchronous so a remote store can replace SQLite without changing
callers. SQLite itself is synchronous; the implementation says so with a file-level lint rationale.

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

| Method and path                         | Behaviour                                         |
| --------------------------------------- | ------------------------------------------------- |
| `POST /api/auth/login`                  | Passphrase → session cookie                       |
| `POST /api/auth/logout`                 | Revoke this session, clear the cookie             |
| `POST /api/auth/revoke-all`             | Revoke every live session for the subject         |
| `GET /api/auth/status`                  | Authenticated flag, role, expiry, provider states |
| `GET /api/conversations?limit=&cursor=` | Owner-scoped page of conversation summaries       |
| `POST /api/conversations`               | Create an empty conversation                      |
| `GET /api/conversations/:id`            | Conversation with ordered messages                |
| `PATCH /api/conversations/:id`          | Rename and/or set the saved flag                  |
| `DELETE /api/conversations/:id`         | Delete the conversation and its messages          |
| `POST /api/conversations/:id/messages`  | Append a user message                             |

All state-changing routes reject cross-origin requests and validate JSON with Zod. Responses are
`no-store`. Anonymous requests receive `401`; unknown or foreign conversation ids receive `404`, so
existence is not disclosed.

Assistant replies are not generated yet. `POST /api/conversations/:id/messages` stores the user
message and returns `assistant: null`; the UI states this plainly.

## Browser client

`src/lib/client/api.ts` is a small typed wrapper over `fetch` with same-origin credentials and a
consistent `ApiError`. It is the only path client components use to reach the API.

## Operational notes

- Back up `.data/a-e.db` together with its `-wal` and `-shm` siblings, or use SQLite's online backup.
- Deleting the database file resets conversations and sessions; passphrase hashes are environment
  configuration and survive.
- The schema is single-owner by design. Multi-user isolation would need an ownership model, not
  just an owner column.
