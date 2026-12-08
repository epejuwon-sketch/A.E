# Environment

Copy `.env.example` to `.env.local` for development. Never commit real values.

| Variable                    | Required    | Default                 | Notes                                                                                                                  |
| --------------------------- | ----------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                  | No          | `development`           | Set by Next.js in `build`/`start`. Production enforces secret requirements.                                            |
| `APP_URL`                   | Recommended | `http://localhost:3000` | Absolute origin for links and callbacks. Must be HTTPS in production.                                                  |
| `LOG_LEVEL`                 | No          | `info`                  | `debug`, `info`, `warn`, `error`.                                                                                      |
| `SESSION_SECRET`            | Production  | —                       | HMAC signing key, at least 32 characters. `openssl rand -base64 48`. Development generates an ephemeral key and warns. |
| `GEMINI_API_KEY`            | No          | —                       | Presence marks Gemini `configured_unverified`. Does not prove a connection.                                            |
| `GEMINI_MODEL`              | No          | `gemini-2.5-flash`      | Reported in status; not called until Prompt 03.                                                                        |
| `CARAVAN_API_BASE_URL`      | No          | —                       | CARAVAN's authorised API origin. Never a database URL.                                                                 |
| `CARAVAN_API_TOKEN`         | No          | —                       | Bearer token for that API.                                                                                             |
| `A_E_ALLOW_DEV_SESSION`     | No          | `false`                 | Enables `POST /api/session` outside production only.                                                                   |
| `A_E_DEV_SESSION_ADMIN`     | No          | `false`                 | Allows the development session to request the `admin` role.                                                            |
| `A_E_DATABASE_PATH`         | No          | `.data/a-e.db`          | SQLite file for conversations, messages and sessions. `:memory:` is supported for tests.                               |
| `A_E_OWNER_PASSPHRASE_HASH` | No          | —                       | scrypt hash enabling member sign-in. Generate with `node scripts/hash-passphrase.mjs`.                                 |
| `A_E_ADMIN_PASSPHRASE_HASH` | No          | —                       | scrypt hash enabling administrative sign-in and CARAVAN access.                                                        |
| `A_E_AUTH_OIDC_ISSUER`      | No          | —                       | Reserved OIDC boundary. Presence is reported; no OIDC flow is implemented.                                             |
| `A_E_LOGIN_RATE_LIMIT`      | No          | `5`                     | Attempts per five minutes per address. Test-only override; leave unset in production.                                  |

## Rules

- A missing Gemini key produces `unconfigured`, not an error and not a fallback provider.
- A present Gemini key produces `configured_unverified`; `connected` is only possible after a live
  verification succeeds.
- Empty strings are treated as unset.
- Secret-looking `NEXT_PUBLIC_*` variables are reported as configuration issues.

## Passphrases

```bash
printf '%s' 'a long owner passphrase' | node scripts/hash-passphrase.mjs
```

Copy the printed hash into `.env.local` as `A_E_OWNER_PASSPHRASE_HASH`. The passphrase itself never
belongs in a file, a shell history entry or the repository. The administrative hash works the same
way and unlocks CARAVAN.

## Development sessions

```bash
A_E_ALLOW_DEV_SESSION=true A_E_DEV_SESSION_ADMIN=true npm run dev
```

Then use Settings → Session and access, or:

```bash
curl -i -X POST http://localhost:3000/api/session \
  -H 'content-type: application/json' \
  -H 'origin: http://localhost:3000' \
  --data '{"role":"admin"}'
```

Development sessions are impossible under `NODE_ENV=production`; the flag is ignored there.

## Production checklist

```bash
SESSION_SECRET="$(openssl rand -base64 48)" \
APP_URL="https://your.host" \
NODE_ENV=production \
npm run check:env

npm run build
SESSION_SECRET="…" APP_URL="https://your.host" npm run start
```

- Serve over HTTPS so the session cookie is `Secure` and HSTS applies.
- `GET /api/health` should return `200` with `"status":"ok"`.
- `SESSION_SECRET` absence makes health `degraded` and session signing refuse to start.
