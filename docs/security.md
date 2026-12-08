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

### Sessions

- HMAC-SHA256 signed tokens: `v1.<payload>.<signature>`, base64url, verified with Web Crypto.
- Payload: subject, role, issued-at, expiry, unique session id. Maximum token length 4096 bytes.
- Cookie: `ae_session`, `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in production, 7-day expiry.
- Signature comparison is constant-time (`crypto.subtle.verify`); payloads are shape-validated before
  use; expired and future-dated tokens (beyond 60s clock skew) are rejected.
- Roles are `member` and `admin`. `admin` is required for CARAVAN; `requireRole` throws for anonymous
  and insufficient sessions.

### Request safety

- State-changing API routes verify `Origin`/`Host` and `Sec-Fetch-Site`, in addition to SameSite.
- JSON bodies are size-limited (32 KiB), parsed defensively and validated with Zod.
- Development session creation is rate limited (10 per minute per address) and is structurally
  impossible when `NODE_ENV=production`, regardless of the environment flag.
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
- CARAVAN has its own repository, database, runtime and deployment. A E contains no database driver;
  an architecture test enforces that.
- The CARAVAN client refuses unconfigured requests, rejects path traversal, uses a bearer token and
  an 8-second timeout, and never logs the token.

### Supply chain

- `npm audit --omit=dev --audit-level=high` is part of CI and currently reports **0 vulnerabilities**.
- An npm override pins the transitive PostCSS used by Next.js to the patched 8.5.x line.
- Dependabot watches npm and GitHub Actions.

## Verified behaviour

| Check                                           | Result                       |
| ----------------------------------------------- | ---------------------------- |
| Tampered session cookie → CARAVAN status        | `403 forbidden`              |
| Member session → CARAVAN status                 | `403 forbidden`              |
| Admin session → CARAVAN status                  | `200`, `state: unconfigured` |
| Cross-origin `POST /api/session`                | `403 forbidden`              |
| Dev session creation with default configuration | `403 forbidden`              |
| Health payload contains no secret values        | Verified by test             |
| CSP contains a per-request nonce                | Verified by Playwright       |

## Known gaps (later prompts)

- No external identity provider, MFA or account recovery. Sessions are issued by a development-only
  endpoint until real authentication arrives.
- No persistent audit log; structured logs are the current record.
- Rate limiting is per-process memory, not shared across instances.
- `style-src` permits inline styles because React uses inline style attributes for dynamic values.
- No key rotation procedure yet.
- VIGIL monitoring and alerting is not implemented.
