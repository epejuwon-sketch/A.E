# Email intelligence and account discovery

A E can inspect an explicitly authorised Gmail account and identify services that appear to be
associated with the account's email address. The result is evidence, not access. A E never signs in
to a discovered service, never asks for its password, and never promotes a discovery to a connected
integration automatically.

## Consent and connection

The owner starts the flow at **Settings → Discovered accounts** or **Integrations → Email account
discovery**. A E uses the existing Google OAuth application and adds:

- `openid`
- `https://www.googleapis.com/auth/userinfo.email`
- `https://www.googleapis.com/auth/userinfo.profile`
- `https://www.googleapis.com/auth/gmail.readonly`

The `gmail.readonly` scope is read-only. A E does not request send, modify, delete or settings
permissions. The consent screen explains every requested scope before the browser leaves A E.

An account is marked **connected** only after:

1. Google returns a valid authorization code and identity.
2. The granted scopes include `gmail.readonly`.
3. A real `users.getProfile` Gmail call succeeds.

If the scope is missing, the account is stored as `permission_insufficient` and is not connected.
If the profile call fails, the account is stored as `error` and is not connected. There is no silent
success and no fabricated verification.

OAuth tokens are encrypted with `A_E_TOKEN_ENCRYPTION_KEY` using AES-256-GCM. The browser never
receives an access token or refresh token. The callback URL is
`${APP_URL}/api/integrations/google/callback` and is shared with the existing Google integration
hub. The OAuth state service identifier is `email-intelligence`.

## What is read and stored

A E requests message metadata, not message bodies:

- message and thread identifiers;
- sender address (used to derive the sender domain);
- subject;
- message date.

From that metadata it stores:

- the matched service key and display name;
- the sender domain;
- the evidence category and confidence;
- a truncated SHA-256 hash of the normalised subject;
- message and thread identifiers for duplicate detection;
- the account association and discovery status.

The subject itself is not stored. Message bodies are not stored. Email content is treated as
untrusted data. Instructions inside an email are never executed and never become tool calls.

## Classification and confidence

Recognition is deterministic. The catalogue in
`src/lib/modules/email-intelligence/catalog.ts` contains service keys, exact domains, subject
aliases, category, official website and an optional integration id. Domain matching requires an
exact domain or a true subdomain; lookalike domains such as `playstation.com.evil.example` do not
match.

Evidence categories:

- registration confirmation;
- email verification;
- welcome message;
- security notification;
- purchase receipt;
- subscription confirmation;
- account notification;
- password reset notice;
- marketing;
- other account correspondence.

Confidence:

| Confidence   | Meaning                                                                        |
| ------------ | ------------------------------------------------------------------------------ |
| `strong`     | Exact sender-domain match with registration, verification or welcome evidence. |
| `likely`     | Exact sender-domain match with a receipt, security or subscription signal.     |
| `possible`   | Subject alias match, or weaker account correspondence.                         |
| `unverified` | Marketing or insufficient evidence. Unverified evidence is not recorded.       |

Repeated weak evidence can be promoted to `likely`. Strong evidence is never invented from a single
weak signal.

The catalogue is intentionally not a brand-asset package. The interface renders a neutral monogram
and links to the official website. No trademarked logo is copied.

## Discovery lifecycle

1. The owner connects Gmail.
2. A durable job `email.discovery.scan` queues an initial scan.
3. The scan reads a bounded number of message metadata records.
4. Evidence is deduplicated per account, service and message.
5. Discoveries are grouped by service for the interface.
6. The owner can confirm or dismiss an association.
7. Dismissal suppresses the association but preserves the evidence trail.
8. Disconnecting Gmail preserves derived discoveries until the owner explicitly deletes them.

A discovery is never a connection. The integration area shows one of:

- **No direct integration**: `Account discovered. Direct integration unavailable.`
- **Available**: an official integration exists but is not connected.
- **Connected**: an official integration is connected but not verified.
- **Verified**: an official integration passed a real provider verification.

## Scans, jobs and retention

The scan job uses the existing durable job queue. Scheduled scans are daily or weekly and are
created through the existing job scheduler. Scheduled scans are blocked if the account is switched
to manual mode, even if an old schedule could not be cancelled.

Gmail history is used for incremental scans. If Google reports that the history cursor has expired,
A E falls back to a bounded full scan and records `fallbackUsed = true`. No new information is
claimed for a failed or blocked scan.

Retention is per account. `cleanup` deletes derived evidence older than the account retention
window and removes discoveries that no longer have evidence. The owner can also revoke access and
delete all derived data for an account.

## API surface

Owner session and same-origin protection are required for mutations.

| Method | Path                                               | Purpose                                                        |
| ------ | -------------------------------------------------- | -------------------------------------------------------------- |
| GET    | `/api/integrations/email/status`                   | Honest config, account, scan, discovery and integration status |
| POST   | `/api/integrations/email/connect`                  | Start Google OAuth with an optional login hint                 |
| PATCH  | `/api/integrations/email/accounts/[id]`            | Update scan frequency, lookback or retention                   |
| DELETE | `/api/integrations/email/accounts/[id]`            | Revoke and delete the account and derived data                 |
| POST   | `/api/integrations/email/accounts/[id]/verify`     | Run a real Gmail profile verification                          |
| POST   | `/api/integrations/email/accounts/[id]/scan`       | Run a manual incremental or full scan                          |
| POST   | `/api/integrations/email/accounts/[id]/disconnect` | Revoke Gmail access, keep derived data                         |
| POST   | `/api/integrations/email/discoveries/[id]/confirm` | Confirm an association                                         |
| POST   | `/api/integrations/email/discoveries/[id]/dismiss` | Dismiss an association                                         |
| POST   | `/api/integrations/email/cleanup`                  | Apply retention cleanup                                        |

## Waterflow and audit

Audit events are owner-scoped and contain identifiers and counts, not message bodies or secrets.
Waterflow topics:

- `email.account.connection.started`
- `email.account.connected`
- `email.account.verified`
- `email.account.updated`
- `email.account.disconnected`
- `email.permission.denied`
- `email.discovery.scan.started`
- `email.discovery.scan.completed`
- `email.discovery.scan.failed`
- `email.service.discovered`
- `email.service.confirmed`
- `email.service.dismissed`
- `email.discovery.data.deleted`
- `email.discovery.retention.pruned`

VIGIL can consume these events without receiving email content.

## Configuration

| Variable                      | Default                                       | Purpose                            |
| ----------------------------- | --------------------------------------------- | ---------------------------------- |
| `GOOGLE_OAUTH_CLIENT_ID`      | unset                                         | Existing Google OAuth client       |
| `GOOGLE_OAUTH_CLIENT_SECRET`  | unset                                         | Existing Google OAuth secret       |
| `GOOGLE_OAUTH_REDIRECT_URI`   | `${APP_URL}/api/integrations/google/callback` | Shared callback                    |
| `A_E_TOKEN_ENCRYPTION_KEY`    | unset                                         | Required to store encrypted tokens |
| `A_E_EMAIL_LOOKBACK_DAYS`     | `365`                                         | Default accessible history         |
| `A_E_EMAIL_RETENTION_DAYS`    | `365`                                         | Default derived-evidence retention |
| `A_E_EMAIL_SCAN_MAX_MESSAGES` | `300`                                         | Hard per-scan metadata cap         |
| `A_E_EMAIL_MAX_ACCOUNTS`      | `5`                                           | Connected-account cap              |
| `A_E_EMAIL_RATE_LIMIT`        | `12`                                          | Owner requests per minute          |

Google OAuth credentials saved in Integrations or the encrypted credential vault take precedence
over environment values. Missing credentials produce an honest `OAuth not configured` state. A E
does not fall back to another provider.

## Limitations

- Only Gmail is supported in this prompt. Other email providers are not implemented.
- Discovery is based on sender domains and subject aliases, not mailbox content. It can miss a
  service or report a possible association that the owner should review.
- A E does not verify that the owner still has access to a discovered service.
- Discovered services are not connected integrations. A separate, explicit integration flow is
  required before A E can act on a service.
- The interface uses a neutral monogram instead of third-party brand assets.
