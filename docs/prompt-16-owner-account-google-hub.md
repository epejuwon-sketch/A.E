# Prompt 16 — Owner account and unified Google ecosystem

## Scope

Prompt 16 extends the existing A E foundation; it does not rebuild earlier modules.

Delivered:

- A first-owner account with an email/username + password sign-in path.
- Owner profile, avatar, locale, date/time and notification/security preferences.
- Password change, owner-session listing/revocation and account activity.
- One-time owner bootstrap token. No default password exists.
- A unified Google ecosystem catalogue and OAuth application configuration.
- Per-service consent, encrypted token storage, refresh, verification and disconnect.
- Google Drive remains the only Google API operation implemented in this milestone.

Not delivered:

- Gmail, Calendar, Docs, Sheets, YouTube, Analytics, Ads, Cloud and Firebase API
  operations. Their catalogue entries are contracts, not working integrations.
- Google Maps API-key storage.
- Account recovery email delivery.
- Autonomous external actions or background synchronisation.

## Owner account model

The owner profile is stored in `owner_profiles` with `owner_id = 'owner'`. It has:

- display name, preferred name, username, login email, avatar data URL;
- IANA time zone, language, date/time format;
- notification and security preferences;
- scrypt password hash, status (`pending_enrollment`, `active`, `suspended`);
- last login and password-change timestamps.

Security events are stored in `account_events` with safe metadata. Passwords and
tokens are never written to this table.

### Bootstrap

Set these server variables before first use:

```dotenv
A_E_OWNER_USERNAME=...
A_E_OWNER_EMAIL=...
A_E_OWNER_DISPLAY_NAME=...
A_E_OWNER_TIME_ZONE=Africa/Lagos
A_E_OWNER_LANGUAGE=en
A_E_OWNER_BOOTSTRAP_TOKEN=<at least 32 random characters>
```

Open `/setup`, enter the bootstrap token, and choose a password. Successful
enrollment creates an active owner account and a member session. Remove
`A_E_OWNER_BOOTSTRAP_TOKEN` after enrollment. Existing owner/admin passphrase
hashes remain available for recovery and administrative access.

The public setup status endpoint does not return the owner email or username.

### Sign-in

`POST /api/auth/login` accepts either:

```json
{ "identifier": "owner@example.test", "password": "..." }
```

or the existing recovery/administrative form:

```json
{ "passphrase": "..." }
```

Both paths use the same signed, server-registry-backed session cookie. Owner
account sessions use the `owner_account` authentication method. A missing owner
profile does not fall back to another provider.

## Google ecosystem model

### One OAuth application

`google_oauth_config` stores one Web-application OAuth client. The Client Secret
is encrypted with AES-256-GCM using `A_E_TOKEN_ENCRYPTION_KEY`. It is never
returned to the browser; the UI receives a masked value only.

Environment fallback is supported for deployment-managed credentials:

```dotenv
GOOGLE_OAUTH_CLIENT_ID=
GOOGLE_OAUTH_CLIENT_SECRET=
GOOGLE_OAUTH_REDIRECT_URI=
A_E_TOKEN_ENCRYPTION_KEY=
```

The default redirect URI is:

```text
${APP_URL}/api/integrations/google/callback
```

The Drive memory foundation keeps its own callback at
`/api/integrations/google-drive/callback`, but reuses the same stored or
environment client credentials.

### Verification

`POST /api/integrations/google/config/verify` sends an OAuth code exchange with a
deliberately invalid code. Google's response distinguishes:

- `invalid_client` → credentials are invalid;
- `redirect_uri_mismatch` → client accepted, redirect URI not registered;
- `invalid_grant` → client credentials accepted, user consent still required;
- network failure → remains unverified, never reported as connected.

No verification result is invented.

### Service catalogue

The catalogue covers Google Workspace, media, measurement and development
services. Every entry declares:

- required APIs and OAuth scopes;
- why each permission is requested;
- connection method (`oauth2`, `api_key`, `service_account`, `cloud_project`);
- implementation state (`implemented`, `contract_only`, `not_implemented`);
- verification method, limitations and documentation URL.

Google Drive is `implemented`. The remaining OAuth services are `contract_only`:
consent and token storage are real, but the service API operation does not exist
yet and the UI says so.

### OAuth flow

1. `POST /api/integrations/google/connect` validates the service, builds PKCE
   (`S256`), stores a hashed, single-use state with a 10-minute expiry, and returns
   Google's consent URL.
2. Google redirects to `/api/integrations/google/callback` with `code` and
   `state`. The service identifier is carried inside the single-use state
   prefix, so the registered redirect URI stays exact.
3. The callback requires an authenticated owner session, consumes the state
   atomically, exchanges the code, reads the account identity, and refuses to
   replace a different connected Google account silently.
4. Tokens are encrypted and stored in `google_connections`; per-service consent is
   recorded in `google_service_connections`.
5. Google Drive consent is verified immediately with a bounded `files.list`
   metadata request. Other services remain `connected_unverified`.

### Refresh, expiry and disconnect

- `accessToken()` refreshes within 60 seconds of expiry using the stored refresh
  token. A missing refresh token produces an honest reconnect requirement.
- Verification failures mark the connection error state; they do not claim success.
- Disconnecting one service deletes only that service record. The shared Google
  account token is revoked only when the last service is removed.
- Disconnecting the Google account revokes the token locally, attempts remote
  revocation, deletes service records,
  revokes the Drive mirror connection and removes Drive-indexed documents.

### Permission-denied handling

Google may grant fewer scopes than requested. A E computes the missing scopes,
records `google.permission.denied`, sets `permission_insufficient`, and refuses to
mark the service connected.

## API surface

| Method         | Route                                               | Purpose                                   |
| -------------- | --------------------------------------------------- | ----------------------------------------- |
| GET            | `/api/account/profile`                              | Owner profile and bootstrap status        |
| PATCH          | `/api/account/profile`                              | Update profile and preferences            |
| POST           | `/api/account/password`                             | Change password and revoke other sessions |
| GET            | `/api/account/sessions`                             | List owner sessions                       |
| POST           | `/api/account/sessions/revoke`                      | Revoke a non-current owner session        |
| GET            | `/api/account/activity`                             | Owner security activity                   |
| GET            | `/api/setup/status`                                 | Public, non-sensitive enrollment status   |
| POST           | `/api/setup/owner`                                  | One-time owner enrollment                 |
| GET/PUT/DELETE | `/api/integrations/google/config`                   | Read/save/delete OAuth application        |
| POST           | `/api/integrations/google/config/verify`            | Probe Google client credentials           |
| GET            | `/api/integrations/google/status`                   | Account and per-service status            |
| POST           | `/api/integrations/google/connect`                  | Start consent for one service             |
| GET            | `/api/integrations/google/callback`                 | OAuth callback                            |
| POST           | `/api/integrations/google/services/[id]/verify`     | Verify one service                        |
| POST           | `/api/integrations/google/services/[id]/disconnect` | Disconnect one service                    |
| POST           | `/api/integrations/google/disconnect`               | Disconnect the Google account             |

All owner mutation routes require same-origin requests and an authenticated
owner session. First-owner enrollment requires the one-time bootstrap token
instead of a session. The public setup status route is read-only and exposes no
owner identity.

## Security controls

- Bootstrap token compared in constant time; minimum 32 characters.
- Passwords hashed with the existing scrypt credential module.
- Session records are server-side and revocable; password changes revoke other
  owner sessions.
- Identity changes require the current password.
- Google OAuth uses PKCE, a single-use hashed state and exact redirect matching.
- OAuth tokens and the Client Secret are encrypted at rest.
- Logs redact secrets and tokens through the existing logger.
- No Google or owner secret is committed. `.env.example` contains blank values.
- Owner routes reject non-owner sessions; CARAVAN remains admin-only and separate.

## Known limitations

- No account recovery email delivery; recovery uses server passphrases/bootstrap.
- Contract-only Google services cannot execute API operations.
- Google Maps uses an API key, which is not stored in this prompt.
- No background Google synchronisation or scheduled refresh.
- Live Google verification was not performed in this environment because no real
  Google OAuth client credentials are available. Unit tests use deterministic
  fake HTTP responses and prove the code path, not a live Google account.
