# Credential vault and provider activation

A E can import provider credentials without putting secrets in source control or browser storage.
The credential vault is the owner-facing configuration surface for Gemini, Google OAuth, Tavily,
Google Maps, GitHub OAuth App verification, Cloudflare token verification and the CARAVAN API.

## What is real

- `.env` and `.txt` assignments are parsed on the server, never executed.
- A preview lists detected variables, provider ownership, masked values, issues, duplicates and
  replacements. A secret value is not returned to the browser.
- Selected values are encrypted with AES-256-GCM using `A_E_TOKEN_ENCRYPTION_KEY`.
- Each write records an import batch, a credential event and a VIGIL security event. Event details
  contain names, counts and outcomes, never values.
- Provider health distinguishes `NOT_CONFIGURED`, `CONFIGURED`, `VALIDATING`, `AUTH_FAILED`,
  `PROVIDER_UNAVAILABLE`, `VERIFIED` and `DEGRADED`.
- A live validation is the only path to `VERIFIED`. Stored credentials alone produce `CONFIGURED`.
- Replacement and revocation require explicit confirmation. Replacement requires the exact variable
  names; revocation requires typing the exact variable name.

## What is not real

- A configured credential is not a connected account.
- Google OAuth client credentials do not grant Google account access. The owner must still consent
  per Google service.
- GitHub and Cloudflare have credential verification only. No GitHub repository, issue, pull-request,
  DNS, Workers or account-management adapter is installed.
- Google Maps verification proves the key works for the adapter's probe. It does not prove quota,
  billing or every Maps API is enabled.
- CARAVAN credentials are stored for the authorised API boundary. A E never reads CARAVAN's database.
- Email-linked account discovery is not enabled. The UI documents `DISCOVERED`, `CONNECTED` and
  `VERIFIED` without collecting data or linking accounts.

## Storage model

| Table                        | Purpose                                                          |
| ---------------------------- | ---------------------------------------------------------------- |
| `vault_credentials`          | Encrypted values, provider, scope, revision, provenance, status. |
| `vault_import_batches`       | One row per import with counts and source file metadata.         |
| `vault_credential_events`    | Append-only import, replace, revoke and validation events.       |
| `vault_provider_validations` | Last bounded validation per owner and provider.                  |

Ciphertext uses the existing `v1` AES-256-GCM format from `google-drive/crypto.ts`. The encryption
key is derived from `A_E_TOKEN_ENCRYPTION_KEY`. A key fingerprint is stored so an unreadable record
can be reported honestly. There is no plaintext fallback and no key export endpoint.

The vault is owner-scoped. `owner_id` is part of every query, and API routes require an owner
session. Non-owner access is rejected before the service is called.

## Resolution order

1. Process environment. Deployment-managed values win and are reported as `environment`.
2. Encrypted vault for the active deployment scope.
3. Nothing. The provider remains `NOT_CONFIGURED`.

A stored value never silently overrides a deployment secret. Changing an environment-managed value
requires a process restart; changing a vault value takes effect at request time.

## Import rules

- Maximum 1,000 lines, 200 assignments, 4,096 characters per line and 256 KB by default.
- Supported file names: `.env` and `.txt`. Other extensions are rejected.
- `export KEY=value`, comments, blank lines and single/double quoted values are accepted.
- Duplicate variable names are rejected.
- Shell and template constructs such as `$(...)`, `${...}` and backticks are rejected.
- Unsupported names are shown as warnings and are never stored.
- Duplicate values across different names are reported as warnings. The owner still chooses what to
  import.
- `A_E_CREDENTIAL_IMPORT_MAX_BYTES` and `A_E_CREDENTIAL_RATE_LIMIT` bound the endpoint.

## Provider activation

| Provider     | Required credentials                                   | Validation                       | Capability state                                                 |
| ------------ | ------------------------------------------------------ | -------------------------------- | ---------------------------------------------------------------- |
| Gemini       | `GEMINI_API_KEY`                                       | Bounded Gemini request           | Text and existing Gemini capabilities become usable on VERIFIED. |
| Google OAuth | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | Google token endpoint with probe | Consent is still required per service.                           |
| Tavily       | `TAVILY_API_KEY`                                       | Tavily search verification       | External search also requires `A_E_SEARCH_PROVIDER=tavily`.      |
| Google Maps  | `GOOGLE_MAPS_API_KEY`                                  | Maps adapter probe               | Key validity only; quota and billing are separate.               |
| GitHub OAuth | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`             | GitHub token endpoint with probe | Credential-only. No GitHub data adapter.                         |
| Cloudflare   | `CLOUDFLARE_API_TOKEN`                                 | Cloudflare token verify endpoint | Credential-only. No Cloudflare adapter.                          |
| CARAVAN      | `CARAVAN_API_BASE_URL`, `CARAVAN_API_TOKEN`            | Configuration only               | Remains CONFIGURED; no fake live verification.                   |

Validation is bounded and returns a public result. Raw upstream response text is not returned to the
browser. A failed validation is recorded as a real failure and deactivates the provider for
capability purposes.

## API surface

All routes are owner-only and `Cache-Control: no-store`. Write routes also enforce same-origin and
owner-scoped rate limiting.

| Method | Route                                         | Purpose                               |
| ------ | --------------------------------------------- | ------------------------------------- |
| GET    | `/api/vault/credentials`                      | Status, metadata, health, environment |
| POST   | `/api/vault/credentials/preview`              | Parse and preview without storing     |
| POST   | `/api/vault/credentials/import`               | Store selected credentials            |
| POST   | `/api/vault/credentials/:variableName/revoke` | Revoke with exact-name confirmation   |
| GET    | `/api/vault/providers`                        | Provider health                       |
| POST   | `/api/vault/providers/:providerId/validate`   | Run a bounded live validation         |
| GET    | `/api/vault/environment`                      | Environment and vault presence        |

No route accepts or returns a plaintext credential after import. The browser sends values only in
the import request body; the response contains names and metadata.

Imports, replacements, revocations, previews and validations are audited. Individual runtime reads
of a vault value by Gemini, Tavily, Google or Maps are not written as per-request events; that would
create a high-volume secret-usage trail without adding useful security signal. Provider use remains
visible through the existing conversation, job and VIGIL records.

## UI

The credential centre is at `/settings/integrations/credentials`. It contains:

- an import panel with file upload and paste modes;
- a preview with masked values, warnings and replacement confirmation;
- provider health cards with validate actions and honest state labels;
- stored credential metadata with exact-name revocation;
- environment reference and deployment warnings;
- the account discovery foundation.

The page is responsive at the iPhone XR baseline and larger mobile, tablet and desktop viewports.
No horizontal overflow is expected; internal lists wrap instead of widening the page.

## AEGIS and ARGON boundaries

A E does not have separate AEGIS or ARGON services. The existing boundaries are reused:

- **AEGIS** is the identity and approval boundary: owner session checks, same-origin enforcement,
  rate limiting, exact-name confirmation, VIGIL audit events and existing job approval policies.
- **ARGON** is the dependency boundary: provider health computes required credential presence,
  validation state and `usable` only when the adapter exists. Dependent capabilities remain blocked
  until the provider is actually verified.

Creating parallel approval or orchestration engines would duplicate working infrastructure and is
explicitly avoided.

## Production notes

- Set `A_E_TOKEN_ENCRYPTION_KEY` through the deployment secret manager. Do not commit it.
- Use persistent storage for the SQLite database. Serverless ephemeral filesystems lose vault rows.
- `A_E_DEPLOYMENT_SCOPE` selects `development`, `staging` or `production`; only the active scope is
  resolved.
- A E does not inject vault values into Vercel, Cloud Run, Lambda or another platform. Those
  platforms require their own secret configuration for values that must exist at process start.
- Back up the database and the encryption key separately. Losing either makes stored values
  unrecoverable. That is intentional.
