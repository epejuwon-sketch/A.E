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
  cookie, credential or session, recursively.
- No secret is required to build. Production refuses to sign sessions without `SESSION_SECRET`.
- The Gemini key is read only on the server, fingerprinted (not logged) to detect rotation, and
  never included in provider status, errors or browser payloads.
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
- JSON bodies are size-limited (32 KiB), parsed defensively and validated with Zod.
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
- An npm override pins the transitive PostCSS used by Next.js to the patched 8.5.x line.
- Dependabot watches npm and GitHub Actions.

## Verified behaviour

| Check                                           | Result                                      |
| ----------------------------------------------- | ------------------------------------------- |
| Tampered session cookie → CARAVAN status        | `403 forbidden`                             |
| Member session → CARAVAN status                 | `403 forbidden`                             |
| Admin session → CARAVAN status                  | `200`, `state: unconfigured`                |
| Cross-origin `POST /api/session`                | `403 forbidden`                             |
| Dev session creation with default configuration | `403 forbidden`                             |
| Health payload contains no secret values        | Verified by test                            |
| CSP contains a per-request nonce                | Verified by Playwright                      |
| Wrong passphrase → no session                   | `401`, cookie absent                        |
| Logout → replayed cookie → conversations        | `401`                                       |
| Anonymous or cross-origin conversation write    | `401` / `403`                               |
| Conversation reload and history listing         | Verified by Playwright                      |
| Unconfigured Gemini → message write             | `409`, nothing persisted                    |
| Unconfigured Gemini → verify                    | `200`, `unconfigured`, no false `connected` |
| Assistant Markdown containing `<script>`        | Rendered inert, no script element           |

## Known gaps (later prompts)

- No external identity provider, MFA or account recovery. Passphrases are the only production
  sign-in method; OIDC is a reserved boundary only.
- No persistent audit log; structured logs are the current record.
- Rate limiting and the verified-provider state are per-process memory, not shared across instances.
  A multi-instance deployment must verify on each instance (or a later prompt must persist the
  verification result); A E never assumes a connection from configuration alone.
- `style-src` permits inline styles because React uses inline style attributes for dynamic values.
- No key rotation procedure yet.
- VIGIL monitoring and alerting is not implemented.
