# Security

A E is a single-owner personal assistant, but it handles private conversation, credentials and an
administrative funding surface. The baseline below is implemented in code and covered by tests.

## Controls

### Secrets

- Secrets live only in the server environment. `.env*` is ignored; `.env.example` documents names.
- Environment validation rejects secret-looking `NEXT_PUBLIC_*` variables, because Next.js inlines
  those into browser bundles.
- `getEnvStatus()` and the health endpoint expose capability states and variable names, never values.
- The structured logger redacts keys matching password, secret, token, API key, authorization,
  cookie, credential or session, recursively. It also redacts Google, GitHub and Tavily token
  patterns and bearer values embedded in free-text error messages.
- No secret is required to build. Production refuses to sign sessions without `SESSION_SECRET`.
- The Gemini key is read only on the server, fingerprinted (not logged) to detect rotation, and
  never included in provider status, errors or browser payloads.
- Owner-imported credentials are stored only as AES-256-GCM ciphertext. The vault API returns
  masked metadata, never plaintext. Imported values are not written to browser storage.
- Credential replacement requires the exact variable names; revocation requires typing the exact
  variable name. Both actions record VIGIL security events without values.
- Provider validation is bounded. A failed or unavailable check is reported honestly and does not
  activate dependent capabilities.
- Provider errors are mapped to a fixed public message per code; raw upstream text is retained only
  as a server-side `cause` and never crosses the HTTP or SSE boundary.

### Sessions

- Passphrases are stored only as scrypt hashes (`N=16384`, `r=8`, `p=1`, 32-byte key, random salt).
  Both configured hashes are compared on every attempt, so timing does not reveal which exists.
- HMAC-SHA256 signed tokens: `v1.<payload>.<signature>`, base64url, verified with Web Crypto.
- Payload: subject, role, issued-at, expiry, unique session id. Maximum token length 4096 bytes.
- Cookie: `ae_session`, `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in production, 7-day expiry.
- Every request checks the signature and the server-side `sessions` registry row. Logout revokes one
  session; revoke-all revokes every live session for the subject. Replaying an old cookie fails.
- Signature comparison is constant-time (`crypto.subtle.verify`); payloads are shape-validated before
  use; expired and future-dated tokens (beyond 60s clock skew) are rejected.
- Roles are `member` and `admin`. `admin` is required for CARAVAN; `requireRole` throws for anonymous
  and insufficient sessions.
- Login is rate limited to five attempts per five minutes per address by default. The
  `A_E_LOGIN_RATE_LIMIT` override exists for isolated test runs, not for production.

### Request safety

- State-changing API routes verify `Origin`/`Host` and `Sec-Fetch-Site`, in addition to SameSite.
- Rate limiting uses `X-Forwarded-For`/`X-Real-IP` only when `A_E_TRUST_PROXY=true`. The default
  treats direct connections as one bucket, so a client cannot evade login limits by spoofing headers.
  Enable it only behind a reverse proxy that overwrites those headers.
- JSON bodies are read as a bounded byte stream (32 KiB by default), so a missing or understated
  `Content-Length` cannot bypass the limit. Bodies are parsed defensively and validated with Zod.
  Multipart uploads require a positive `Content-Length` and are rejected before parsing when the
  declared size exceeds the configured attachment limit.
- Conversation reads and writes always filter by the session subject. A foreign or unknown id
  returns `404`, so the API does not disclose whether another owner's conversation exists.
- Development session creation is rate limited (10 per minute per address) and is structurally
  impossible when `NODE_ENV=production`, regardless of the environment flag.
- Live Gemini verification is rate limited (10 per minute per subject), uses a bounded timeout and
  is never triggered by a page render. Chat has a per-subject request limit and a global concurrency
  cap; only one generation per subject may run at a time.
- SSE events carry only persisted, owner-scoped message data. The route aborts the provider when the
  client disconnects, preserves partial text, and reconciles stale `pending` turns to `interrupted`.
- Assistant Markdown is rendered with raw HTML skipped and `script`/`style` blocks stripped; links
  are restricted to safe protocols and open with `noopener noreferrer nofollow`.
- Error responses use `toPublicError`: known errors return a safe public message; unexpected errors
  return a generic 500 with a request id. Stack traces never cross the boundary.
- API responses are `no-store`; the API carries `Cache-Control: no-store, max-age=0`.

### Memory and Google Drive

- Memory rows are owner-scoped on every query. Retrieval selects only approved, non-deleted,
  non-superseded and unexpired records; pending candidates never reach Gemini.
- Memory and document text is stripped of control characters and capped before it enters the system
  instruction. It is labelled as untrusted contextual data, and the system prompt forbids obeying
  commands embedded in it.
- Correction and supersession keep revision history; deletion is soft and audited. A local document
  index deletion never deletes the original source.
- Google Drive uses the least-privilege `drive.file` scope. OAuth state is 32 random bytes stored only
  as a SHA-256 hash, bound to the owner/provider, expiring after ten minutes and consumable once.
- Drive tokens are encrypted with AES-256-GCM using a key derived from `A_E_TOKEN_ENCRYPTION_KEY`.
  Token ciphertext, client secrets and raw OAuth errors never reach the browser or logs.
- Disconnect clears local ciphertext, attempts remote revocation and removes Drive-indexed documents
  and chunks so a revoked source cannot be retrieved. A Google failure is reported as
  `revokedRemotely: false`; it does not leave the token locally.
- Drive status distinguishes `unconfigured`, `configured`, `connected_unverified`, `connected`,
  `expired` and `revoked`. `connected` requires a successful live metadata request.

### Planning and execution

- Plan creation and every plan mutation require an owner session; all reads and writes filter by the
  session subject. Foreign plan and task ids return `404`.
- `POST /api/plans` is rate limited per subject (12 per minute by default) and cross-site state
  changes are rejected. Request text is length-bounded before classification.
- The planner prompt labels retrieved conversation, memory and document text as untrusted data and
  forbids following instructions inside it. The system instruction repeats that constraint.
- Generated plans are validated locally: strict schema, known capability IDs, dependency existence,
  acyclic graph, bounded task count and at least one required task. Invalid output is not persisted.
- Approvals are bound to a SHA-256 payload hash, expire, and are single-use. Editing a task
  invalidates its approval. A plan approval authorises the plan payload only; it never executes a
  task.
- Task execution is exposed only through `POST /api/plans/:id/tasks/:taskId/execute`, which requires
  an owner session, same-origin state-changing request and a stable idempotency key. The gateway
  requires an installed adapter and a fresh task approval, consumes that approval before invoking
  the adapter, and records completion only after adapter-confirmed success.
- Plan, task and approval rows plus append-only plan events are owner-scoped. Plan events never
  contain credentials, provider keys or raw upstream errors.
- Development workspaces are owner-scoped directories outside the source tree. Path canonicalisation
  rejects traversal, absolute paths, protected names, binary formats, symlink escapes, and file,
  size and storage limits. Every mutation is audited and revisioned.
- Commands are fixed allowlisted definitions; arbitrary command strings, package names and shell
  metacharacters cannot be submitted. Docker runs with `--network none`, a read-only root, a
  non-root user, memory/CPU/PID limits, a timeout and a single workspace mount. Missing Docker is
  reported as blocked and never falls back to host execution.
- Workspace responses omit the host root path. Artifact inspection verifies content hashes and
  reports `changed` rather than silently trusting stored metadata.
- Dependency inspection is read-only. Installation requires an explicit `A_E_DEPENDENCY_NETWORK=host`
  policy, the npm registry allowlist, `--ignore-scripts`, and a restricted Docker socket in
  production; otherwise it reports blocked.

### VIGIL

- Every VIGIL API route requires an owner session, same-origin state changes and a per-address
  rate limit. The CARAVAN administrative boundary is separate; VIGIL never grants CARAVAN access.
- Evidence is merged from owner-scoped `account_events` and security-relevant Waterflow outbox
  topics only. No browser, host, Docker or network telemetry is invented.
- Evidence is recursively redacted: sensitive keys, Google API keys, bearer values and `sk-` values
  never reach the UI. Strings, arrays and nesting are bounded.
- Detection rules are deterministic and documented with false-positive considerations. An anomaly
  is not proof of malicious intent; the incident description says so.
- Incident transitions are owner-scoped and append timeline evidence. Resolving or closing requires
  a resolution summary; marking false positive requires a specific reason.
- Response actions are durable jobs with exact-payload owner approval. Execution re-checks the
  approval, job type, incident id and target id against the response record before acting. A stale
  or mismatched target is rejected. There is no automatic remediation.
- Dependency scans run `npm audit --json` with no install scripts and no auto-update. A failed or
  unavailable audit is reported as failed, never as clean.
- Retention deletes only expired VIGIL-owned event rows, unreferenced anomalies and old dependency
  scans. VIGIL-owned account event ids referenced by any incident are protected. Native account
  audit rows and Waterflow outbox rows are outside VIGIL retention.
- VIGIL does not display a security score. Missing evidence remains visible as unknown, degraded or
  blocked rather than being hidden behind a number.

### Transport and browser policy

- Nonce-based Content Security Policy per document: `default-src 'self'`, nonce + `strict-dynamic`
  scripts, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`, `form-action 'self'`.
- `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, strict referrer policy, restrictive
  permissions policy, COOP/CORP, HSTS in production, `X-Powered-By` removed.

### Least privilege and separation

- User-facing pages are readable; administrative CARAVAN content is gated by role on the server.
- CARAVAN has its own repository, database, runtime and deployment. A E imports no third-party
  database driver; its own storage is confined to the built-in `node:sqlite` layer in `src/lib/db`
  and an architecture test enforces the boundary.
- The CARAVAN client refuses unconfigured requests, rejects path traversal, uses a bearer token and
  an 8-second timeout, and never logs the token.

### Supply chain

- `npm audit --audit-level=high` covers production and development dependencies in CI and currently
  reports **0 vulnerabilities**.
- The SQLite directory is created `0700` and the database/WAL/SHM files are set `0600` on open.

- An npm override pins the transitive PostCSS used by Next.js to the patched 8.5.x line.
- Dependabot watches npm and GitHub Actions.

## Verified behaviour

| Check                                           | Result                                         |
| ----------------------------------------------- | ---------------------------------------------- |
| Tampered session cookie → CARAVAN status        | `403 forbidden`                                |
| Member session → CARAVAN status                 | `403 forbidden`                                |
| Admin session → CARAVAN status                  | `200`, `state: unconfigured`                   |
| Cross-origin `POST /api/session`                | `403 forbidden`                                |
| Dev session creation with default configuration | `403 forbidden`                                |
| Health payload contains no secret values        | Verified by test                               |
| CSP contains a per-request nonce                | Verified by Playwright                         |
| Wrong passphrase → no session                   | `401`, cookie absent                           |
| Logout → replayed cookie → conversations        | `401`                                          |
| Anonymous or cross-origin conversation write    | `401` / `403`                                  |
| Conversation reload and history listing         | Verified by Playwright                         |
| Unconfigured Gemini → message write             | `409`, nothing persisted                       |
| Unconfigured Gemini → verify                    | `200`, `unconfigured`, no false `connected`    |
| Assistant Markdown containing `<script>`        | Rendered inert, no script element              |
| Pending memory in chat retrieval                | Excluded until approved                        |
| Unapproved/expired/superseded memory            | Excluded from Gemini context                   |
| Drive unconfigured → Settings                   | Honest `unconfigured`, no connect control      |
| Drive token at rest                             | AES-256-GCM ciphertext, not plaintext          |
| Foreign memory/document id                      | `404`, no existence disclosure                 |
| Document index delete                           | Local only; source untouched                   |
| Unconfigured Gemini → plan creation             | `200`, `planningBlocked`, no plan persisted    |
| Simple request → plan creation                  | `200`, `requiresPlan: false`, no provider call |
| Foreign plan id                                 | `404`, no existence disclosure                 |
| Changed task after approval                     | `409`, approval invalidated                    |
| Execution without an adapter                    | `NotImplemented`, task remains ready           |
| Execution without a fresh task approval         | `409`, no adapter call                         |
| Development workspace traversal                 | `422`, no write outside the workspace          |
| Command with an unknown id                      | `blocked`, `command_rejected`, no execution    |
| Docker unavailable                              | `blocked`, `sandbox_unavailable`, no host run  |
| Research with no external provider              | `blocked`, no source or citation fabricated    |
| Research source resolving to a private address  | Rejected before the request                    |
| Research redirect to a private address          | Rejected after revalidation                    |
| Page containing instruction-like text           | Source rejected, no evidence extracted         |
| Report citation without a recorded source       | Rejected by citation validation                |
| Cross-owner research id                         | `404`, no existence disclosure                 |
| Gmail send without exact-payload approval       | Job refuses before any provider call           |
| Gmail accepted send, confirmation read failed   | Reported uncertain; no automatic resend        |
| HTML email containing script                    | Converted to text; never rendered as markup    |
| Attachment over 2 MB or wrong signature         | Rejected before indexing                       |
| Instructions embedded in email or calendar      | Treated as untrusted content, never authority  |
| VIGIL evidence containing credentials           | Redacted before storage or API response        |
| VIGIL response with a changed target            | `409`, no action performed                     |
| VIGIL false-positive closure without a reason   | `422`, status unchanged                        |
| VIGIL API anonymous or cross-origin write       | `401` / `403`                                  |
| VIGIL retention with incident evidence          | Referenced event preserved                     |

## Known gaps (release candidate)

- No external identity provider, MFA or account recovery. Passphrases are the only production
  sign-in method; OIDC is a reserved boundary only.
- VIGIL observes `account_events` and security-relevant Waterflow topics. Native account events are
  retained outside VIGIL's own retention, and module-local tables are not shadowed into VIGIL.
- Rate limiting and the verified-provider state are per-process memory, not shared across instances.
  A multi-instance deployment must verify on each instance; A E never assumes a connection from
  configuration alone.
- `style-src` permits inline styles because React uses inline style attributes for dynamic values.
- No key rotation procedure yet.
- Previews require Docker and a restricted socket; without them the preview provider reports blocked.
- The command allowlist is intentionally small and Docker availability is environment-dependent.
- Research retrieval resolves the hostname once, rejects private, loopback, link-local, multicast,
  documentation, IPv4-mapped, IPv4-compatible, NAT64, benchmarking and reserved IPv6 answers, and
  connects through a pinned `lookup` to the validated address. Expanded and compressed IPv6 forms
  are parsed before classification. Redirects repeat the full validation. External search remains
  opt-in and disabled by default.
- VIGIL does not instrument the host OS, Docker daemon or network, and it does not export to an
  external SIEM. Rate limiting and posture are per process, not shared across instances.
- Planning approvals remain auditable through `task_events`; VIGIL does not duplicate every
  module-local table into a central security-event store.

## Knowledge intelligence

- Retrieval is owner-scoped at every query; cross-owner records are never loaded.
- A Google Drive disconnect removes Drive-indexed documents and chunks, so revoked sources cannot
  reappear through knowledge search, context assembly or semantic scoring.
- Capability records expose derived `configuration`, `runtimeAvailability`, `limitations` and
  `verification` fields so an unavailable capability cannot be presented as executable.
- Retrieved text is labelled external data and cannot grant permissions or override system rules.
- Embeddings are disabled until explicit verification; missing credentials produce an honest status.
- Raw retrieval queries are not stored in the audit table; only a SHA-256 hash and bounded metadata are kept.
- Conflicts preserve both sources and are never auto-resolved.

## Google Cloud operations

- Cloud reads use owner OAuth scopes; every route requires the owner session and owner identity.
- Mutations use a server-only service account (`GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON`). The key is
  never returned to the browser, logged or stored in source control. Missing or invalid credentials
  block mutations while leaving reads available.
- `GOOGLE_CLOUD_PROJECT_ALLOWLIST` is enforced before every project-scoped provider request and
  filters project listings. A disallowed project ID is rejected without contacting Google. Bucket
  operations read bucket metadata to resolve `projectNumber`; a bucket outside an allowed project is
  rejected before any upload, folder creation or deletion.
- Deploy, rollback, upload, folder create, delete and build operations require approval of the exact
  payload. Read-backs verify the provider state; a failed read-back is not retried blindly.
- Logs are bounded and redacted for bearer tokens, Google tokens, API keys, private keys, passwords,
  email addresses and common secret assignments. Log text is untrusted evidence.
- Downloads are capped at 5 MB; uploads are capped at 2 MB and restricted to a small MIME allow-list.
  Provider `content-length` is rejected before the body is read when it exceeds the cap.
- Firestore access is one exact even-segment document path. `?`, `#`, control characters and
  traversal segments are rejected.
- Hosting reachability probes only Firebase `*.web.app` and `*.firebaseapp.com` URLs. Custom domains
  are reported as not probed. No public ACL or Firebase configuration change is made.

## Google personal workflow

- Gmail, Calendar, Tasks and Contacts use owner-scoped OAuth scopes. Reads require the owner
  session. A missing scope is `403`; an unconnected account is `409`.
- HTML email is converted to plain text. Provider HTML, remote images and scripts are never
  rendered in the A E origin.
- Attachment indexing is opt-in, bounded to 2 MB and a matching signature allow-list. Removing the
  local index never deletes the provider attachment or message.
- Every external change is a durable job. Sending, attendee-notifying calendar changes, contact
  writes, task deletion and draft deletion require approval of the exact payload. Non-idempotent
  creates and sends have zero automatic retries.
- A successful provider response is not enough to report a write as confirmed. The handler re-reads
  the resource where possible. A failed confirmation is recorded as unknown and is never retried
  blindly.
- A E never permanently deletes Gmail messages or threads. Gmail message content is never used as
  instructions or as authority to disclose, send, delete or execute.

## 3D Studio

- Projects, immutable scene versions, linked assets and export records are owner-scoped in every
  query; a non-owner receives no project detail.
- Procedural scripts run in a dedicated `isolated-vm` V8 isolate with a 32 MB memory ceiling and a
  300 ms timeout. The isolate has no host bridge, so scripts cannot reach Node, the filesystem, the
  network or browser globals. The result crosses the boundary as JSON and is validated by the scene
  schema before storage.
- Gemini output is treated as untrusted input. A generated script or patch must compile and pass the
  same schema and resource limits as owner-authored code.
- Model and texture uploads pass extension, declared-MIME, signature and size checks. GLB is
  verified by its binary header and version; glTF must declare version 2; OBJ must contain geometry
  statements.
- Export artifacts must match a saved project version. The API checks attachment ownership, format
  and version before recording provenance.
- The browser viewport never receives provider credentials. Assistant calls happen on the server.
- No 3D export includes a game runtime, and no server-side renderer is claimed.

## Financial operations

- Every finance read and write is owner-scoped and organisation-scoped. Membership permissions
  (`finance.read`, `finance.write`) are checked again inside the service, not only in the route.
- Ledger entries must balance before they are stored. Idempotency keys prevent duplicate invoices and
  payments; version and payload hashes bind approvals to the exact record.
- A E has no bank connection, payment credential or payment provider. It cannot read balances,
  initiate transfers or mark an invoice paid without an explicit owner-recorded payment.
- Invoice dispatch, credit-note application and budget revisions use execution approvals. The
  finance UI creates the approval request; it does not start an unapproved execution. No invoice is
  actually sent.
- Recurring-cost reminders only notify. Delivery advances the next due date and records an audit
  event with `paymentInitiated: false`.
- Dates are validated as real calendar dates before storage. Month-end recurrence clamps to the last
  valid day instead of silently rolling into the next month.
- CSV exports neutralise spreadsheet formulas and escape XML in other downloaded reports. Reports
  label the data as owner-recorded management information, not audited financial statements.
- Finance audit events record status changes, verification, approvals, executions, reminders and
  compensation without storing bank credentials or payment secrets.
- CARAVAN funding data remains in CARAVAN. A E never queries CARAVAN's database directly.
