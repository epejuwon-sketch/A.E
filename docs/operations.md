# Operations, owner setup and recovery

This guide covers installation, first-owner setup, provider configuration, health checks, backup,
restore, the day-to-day runbook and troubleshooting. It describes the implementation as it exists
at the Prompt 40 release-candidate baseline. It does not claim that an unconfigured provider is connected or that an optional integration has been verified.

## State labels

Every integration and capability uses the same honest vocabulary:

| Label                   | Meaning                                                                     |
| ----------------------- | --------------------------------------------------------------------------- |
| `unconfigured`          | Required credentials or infrastructure are absent. No request is attempted. |
| `configured_unverified` | Credentials or infrastructure exist, but no successful live check has run.  |
| `connected`             | A live check succeeded.                                                     |
| `degraded`              | The provider responded, but its output failed validation.                   |
| `blocked`               | Policy or infrastructure prevents the action; A E does not fall back.       |
| `unavailable`           | The dependency cannot currently serve the request.                          |

`connected` is never inferred from a key, a database row or a successful build. The only path is a
live provider check, and only the process that performed the check treats it as connected.

## Requirements

- Node.js 24 (`.node-version`). Node 22.5+ is required for `node:sqlite`.
- npm 10+.
- Docker only for command execution, previews, browser automation and dependency installation.
  The application, chat, memory, knowledge, research planning and CARAVAN client run without it.
- A persistent writable directory for `.data` (database, attachments, workspaces, previews and
  browser evidence).

## Install

```bash
git clone https://github.com/epejuwon-sketch/A.E.git
cd A.E
npm ci
cp .env.example .env.local
npm run check:env
npm run dev
```

`npm ci` uses the committed lockfile. Do not install with a different package manager; the lockfile
and audit evidence assume npm.

## First owner setup

Generate a passphrase hash without putting the passphrase in shell history:

```bash
node scripts/hash-passphrase.mjs
```

The script reads from a terminal or stdin, requires at least ten characters and prints one scrypt
hash. Put the output in `.env.local` as `A_E_OWNER_PASSPHRASE_HASH`. Optionally generate a separate
administrative passphrase for `A_E_ADMIN_PASSPHRASE_HASH`; only that role can open CARAVAN.

Generate the session signing key and token encryption key:

```bash
openssl rand -base64 48   # SESSION_SECRET
openssl rand -base64 48   # A_E_TOKEN_ENCRYPTION_KEY, only needed for Google Drive
```

Start A E, open `/settings`, sign in with the owner passphrase and verify that the session reports
the `member` role. Sign in with the administrative passphrase only when CARAVAN access is required.

## Production environment

Minimum production configuration:

```bash
NODE_ENV=production
APP_URL=https://your.host
SESSION_SECRET=<48-byte random value>
A_E_OWNER_PASSPHRASE_HASH=<scrypt hash>
A_E_DATABASE_PATH=/var/lib/a-e/a-e.db
# Only when a reverse proxy overwrites X-Forwarded-For/X-Real-IP:
A_E_TRUST_PROXY=true
```

If the app is directly reachable, leave `A_E_TRUST_PROXY=false`. Otherwise clients can spoof the
forwarded address and evade login rate limits. If it is behind a proxy and the flag stays false,
all clients share one rate-limit bucket.

`npm run check:env` exits non-zero when production has no session secret, no owner/admin hash, a
secret-looking `NEXT_PUBLIC_*` variable or development sessions enabled. Serve over HTTPS so the
session cookie is `Secure`, HSTS applies and OAuth callbacks match `APP_URL`.

The application does not run database migrations during `next build`; migrations run on the first
request that opens the database. Keep the process user as the owner of the data directory and do not
run it as root.

## Provider setup

### Gemini text, multimodal and embeddings

1. Set `GEMINI_API_KEY` in the server environment. Never use a `NEXT_PUBLIC_*` variable.
2. Set `GEMINI_MODEL` if the default is not available to the account.
3. Start A E, sign in, open Settings → Intelligence and use **Verify connection**.
4. Until verification succeeds, status stays `configured_unverified` and chat is disabled. A key
   alone is not a connection.
5. Embeddings use `GEMINI_EMBEDDING_MODEL` and remain unconfigured until verified separately in
   Settings → Knowledge.

There is no fallback provider. A failed Gemini check is reported as a failure.

### Tavily external research

1. Set `A_E_SEARCH_PROVIDER=tavily` and `TAVILY_API_KEY`.
2. Open Research, run **Verify search provider**, then run an external search.
3. Without both values, research is internal-only and reports the external provider as unavailable.
4. Every retrieved page is fetched by A E's pinned, private-address-blocking fetcher. Search-provider
   snippets are not treated as evidence without a retrieved source.

### Google Drive

1. Create a Google OAuth client with the `drive.file` scope.
2. Set `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`,
   `GOOGLE_OAUTH_REDIRECT_URI` and `A_E_TOKEN_ENCRYPTION_KEY`.
3. Set the redirect URI to `${APP_URL}/api/integrations/google-drive/callback`.
4. Connect in Settings, then use **Verify**. Tokens are encrypted with AES-256-GCM at rest.
5. Disconnect revokes the remote token where possible and deletes the local Drive index and chunks.
   A remote revocation failure is reported; it is not hidden.

### Docker execution, previews and browser automation

1. Install Docker and pull the configured images:
   `docker pull node:24-alpine` and `docker pull mcr.microsoft.com/playwright:v1.65.2-noble`.
2. In production, set `A_E_DEVELOPMENT_DOCKER_HOST=unix:///path/to/restricted.sock`. A E refuses to
   use the default unrestricted socket in production.
3. The socket must not be world-writable. A E checks this and reports `blocked` rather than running
   commands on the host.
4. Commands run with no network, a read-only root, dropped capabilities, no-new-privileges,
   memory/CPU/PID limits and only the owner workspace mounted. Previews run with no network and a
   read-only workspace. Browser sessions use an isolated Chromium container.
5. If Docker is absent, every dependent capability reports `blocked`; there is no host fallback.

### CARAVAN

CARAVAN remains a separate repository, database, runtime and deployment. Set
`CARAVAN_API_BASE_URL` and `CARAVAN_API_TOKEN` only when a scoped API credential exists. A E uses
HTTP with a bearer token and has no CARAVAN database driver. The admin page and status API require
the `admin` role. Until a live check exists, the state is `configured_unverified`; Prompt 15 does
not claim a live CARAVAN connection.

## Start and health

```bash
npm run build
NODE_ENV=production \
APP_URL=https://your.host \
SESSION_SECRET=... \
A_E_OWNER_PASSPHRASE_HASH=... \
npm run start
```

- `GET /api/health` returns `200` only when the environment is valid and conversation storage is
  ready. It returns `503` with `status: degraded` otherwise.
- Health includes provider, CARAVAN and storage states. It never includes secret values.
- `/api/session` is cache-free and reports whether the caller has a session.
- Logs are JSON lines on stdout. `LOG_LEVEL` controls verbosity. The logger redacts sensitive keys
  and common provider-key/bearer patterns.

## Backup and restore

The durable state is the SQLite database plus the attachment/workspace/preview/browser directories
under `.data` (or the configured roots). Do not copy a live WAL database with a plain file copy while
writes are in progress.

Preferred online backup when `sqlite3` is available:

```bash
mkdir -p backups
sqlite3 "$A_E_DATABASE_PATH" ".backup 'backups/a-e-$(date +%Y%m%dT%H%M%S).db'"
```

Then copy the matching data directories:

```bash
tar -C /var/lib/a-e -czf "backups/a-e-data-$(date +%Y%m%dT%H%M%S).tar.gz" attachments workspaces previews browser
```

Restore procedure:

1. Stop the A E process.
2. Restore the database file and data directories to the configured paths.
3. Set directory mode `0700` and database file mode `0600`; A E also applies these on open.
4. Start A E and check `/api/health`, conversation history, memory, research and knowledge search.
5. Do not restore a database from a newer schema into older code. Migrations are forward-only and
   checksummed; a changed applied migration fails loudly.

Test a restore into a separate directory before relying on it. The unit suite includes a
close-and-reopen persistence test; production restore should be rehearsed with real data.

## Financial operations

Finance lives inside `/business-operations` and uses the same owner session, organisation
membership and `finance.read` / `finance.write` permissions as the rest of business operations.

- Ledger entries are balanced double-entry records. An entry may be recorded without bank
  verification, but it remains explicitly marked as owner-recorded management data.
- Invoices and quotes are versioned. Requesting dispatch or applying a credit note creates an
  execution that waits for owner approval. A E does not send the invoice or move money.
- Budget revisions are proposed, hash-bound and applied only through an approved execution.
- Recurring costs create reminder schedules. Delivery advances the next due date; it never initiates
  a payment.
- Reports and CSV exports summarise owner-recorded data. Spreadsheet formulas are neutralised before
  export.
- Finance tables live in the main SQLite database, so the normal backup and restore procedures cover
  them. There is no separate finance database.
- If a date is rejected, use a real `YYYY-MM-DD` calendar date. Impossible dates such as
  `2026-02-30` fail validation before anything is stored.

## Runbook

| Situation                      | Action                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Health returns `503`           | Read `checks.environment.issues`, `conversationStorage` and `intelligence`. Fix configuration, not the check. |
| Gemini unverified              | Verify in Settings. Do not add a fallback key or another provider.                                            |
| Login fails                    | Confirm the hash was generated by `scripts/hash-passphrase.mjs`; check `auth.login_rejected` logs.            |
| Sessions invalid after restart | Set a stable `SESSION_SECRET`. Development without one uses an ephemeral key by design.                       |
| Chat says provider unavailable | Check provider state, rate limit and concurrency; retry after the reported delay.                             |
| Docker capabilities blocked    | Start Docker or set a restricted socket; pull the required images. Never chmod 666 the socket.                |
| Preview token expired          | Create a new preview access token; tokens and previews expire.                                                |
| Browser session stuck          | Use Stop/Revoke in the UI or let the sweep expire it; evidence remains owner-scoped.                          |
| Attachment cleanup pending     | Retry cleanup; failed removals stay queued with attempts and errors.                                          |
| Research blocked               | Configure and verify Tavily, or use internal-only research.                                                   |
| Migration checksum error       | Do not edit applied migrations. Restore the matching database or add a new migration.                         |
| Disk usage grows               | Check `.data`; stop expired previews/browser sessions and run attachment cleanup.                             |

## Known limitations at the release candidate

- A E is a single-owner, single-node application. SQLite storage is durable but not replicated;
  multi-instance deployments need a shared database and shared session/rate-limit stores.
- Sign-in supports owner/admin passphrases and revocable sessions. MFA is not implemented, and
  session signing, token encryption and provider keys are not hot-rotated.
- Provider verification, request limits and some diagnostics are per-process memory. A restart
  clears verification state until Settings verifies the provider again.
- Gemini, Tavily, Google OAuth, Google Cloud and CARAVAN are unconfigured unless the operator
  supplies credentials. Their statuses remain `unconfigured` or `configured_unverified`; CI does
  not invent live connections.
- Docker-dependent command execution, previews and browser automation report `blocked` when Docker
  is unavailable. They were not claimed as verified without a working restricted Docker runtime.
- Google Drive indexing is owner-selected and bounded. There is no background Drive synchroniser.
- OIDC is a reserved boundary, not an implemented sign-in method.
- CARAVAN remains a separate repository, database, runtime and deployment. A E uses an authorised
  HTTP client only; no live CARAVAN call is performed by this release gate.
- Financial operations are management records entered by the owner. A E does not read bank
  balances, initiate payments, reconcile with a bank feed or provide audited financial statements.
- Background reminders and scheduled jobs require a running jobs worker and its scheduler. Expired
  previews, attachments and browser sessions also have request-triggered or owner-triggered sweeps.
- Migrations are forward-only and checksummed. Rollback means restoring a matching database backup,
  not editing an applied migration.
- Playwright emulates the iPhone XR, Android, iPad and desktop viewports. Safe-area insets and
  on-screen keyboard behaviour should also be confirmed once on physical hardware.

## Measured baseline (a prior release gate)

These numbers come from the production build on the development container, with a fresh SQLite
database seeded by the check itself. They are a regression baseline, not a production SLA.

| Operation                       | Samples |     Mean |      p50 |      p95 |      Max |
| ------------------------------- | ------: | -------: | -------: | -------: | -------: |
| Create conversation             |      50 |   5.6 ms |   5.1 ms |   8.7 ms |  14.1 ms |
| List 20 conversations           |       1 |   3.9 ms |   3.9 ms |   3.9 ms |   3.9 ms |
| Load one conversation           |       1 |   5.5 ms |   5.5 ms |   5.5 ms |   5.5 ms |
| Ingest 10 KB text document      |      20 |   7.2 ms |   6.5 ms |  17.5 ms |  17.5 ms |
| List documents                  |       1 |   3.7 ms |   3.7 ms |   3.7 ms |   3.7 ms |
| Knowledge search (20 documents) |       1 |  63.5 ms |  63.5 ms |  63.5 ms |  63.5 ms |
| Create memory                   |      30 |   5.5 ms |   5.2 ms |   7.8 ms |  11.0 ms |
| List 50 memories                |       1 |   4.0 ms |   4.0 ms |   4.0 ms |   4.0 ms |
| Knowledge search (30 memories)  |       1 |  51.5 ms |  51.5 ms |  51.5 ms |  51.5 ms |
| Create internal research        |       1 |  13.4 ms |  13.4 ms |  13.4 ms |  13.4 ms |
| Start internal research         |       1 |  19.1 ms |  19.1 ms |  19.1 ms |  19.1 ms |
| Read research after run         |       1 | 226.7 ms | 226.7 ms | 226.7 ms | 226.7 ms |
| Create workspace                |       1 |   9.7 ms |   9.7 ms |   9.7 ms |   9.7 ms |
| Write workspace file            |       1 |  15.4 ms |  15.4 ms |  15.4 ms |  15.4 ms |
| List workspace files            |       1 |   3.4 ms |   3.4 ms |   3.4 ms |   3.4 ms |

`EXPLAIN QUERY PLAN` shows index searches for conversation, message, memory, document and research
lists. The document-chunk join uses the owner index and a bounded temporary sort for the newest
chunks. Chat context assembly is covered by unit tests but is not measurable end-to-end without a
verified Gemini key. Preview startup and browser verification require Docker and were skipped in
this environment.
