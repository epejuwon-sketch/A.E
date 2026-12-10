# Provider and integration states

This is the provider setup and verification reference. The application must never display a
provider as connected unless a live check succeeded in the running process.

## Gemini

- **Purpose:** text reasoning, planning, research synthesis, multimodal image/document/audio input,
  image understanding and optional embeddings.
- **Configuration:** `GEMINI_API_KEY` or the encrypted credential vault, `GEMINI_MODEL`, optional
  timeout/context/concurrency values. Environment values win over vault values.
- **Verification:** Settings → Intelligence → Verify connection, or Settings → Integrations →
  Credential vault → Validate provider. A bounded live request is made. The credential vault is the
  supported path for importing the key without editing `.env`.
- **Unconfigured:** chat and planning are blocked; no reply or plan is fabricated.
- **Configured but unverified:** status is `configured_unverified`; chat is disabled until verify.
- **Connected:** only after a successful verification round-trip.
- **No fallback:** there is no second provider and no silent substitution.

## Gemini embeddings

- **Configuration:** `GEMINI_EMBEDDING_MODEL`, `GEMINI_EMBEDDING_DIMENSIONS`, same API key.
- **Verification:** Settings → Knowledge → verify embeddings.
- **Without verification:** lexical and conceptual knowledge retrieval still work; semantic status is
  `unconfigured` and no vectors are requested.

## Google Drive

- **Configuration:** OAuth client ID/secret, redirect URI and `A_E_TOKEN_ENCRYPTION_KEY`.
- **Verification:** Settings → Integrations → Google Drive → Verify. This performs a live metadata
  request.
- **Tokens:** encrypted at rest with AES-256-GCM; the `drive.file` scope is the minimum used.
- **Disconnect:** clears local ciphertext, attempts remote revocation and removes Drive-indexed
  documents/chunks so revoked sources cannot be retrieved.
- **Without configuration:** the UI shows unconfigured and no connect control is presented.

## Tavily

- **Configuration:** `A_E_SEARCH_PROVIDER=tavily` and `TAVILY_API_KEY`.
- **Verification:** Research → verify search provider.
- **Without configuration:** research can use internal knowledge only; it does not invent external
  sources or citations.
- **Retrieval:** search results are leads. A E fetches readable pages through its own pinned fetcher,
  rejects private/reserved addresses and validates every redirect.

## Docker

- **Used by:** command runner, dependency installer, isolated previews and browser automation.
- **Configuration:** Docker daemon or a restricted `A_E_DEVELOPMENT_DOCKER_HOST`; images
  `A_E_DEVELOPMENT_IMAGE` and `A_E_BROWSER_IMAGE`.
- **Production rule:** the default unrestricted socket is refused. A world-writable socket is
  refused. There is no host execution fallback.
- **Without Docker:** all dependent capabilities report `blocked`.

## CARAVAN

- **Configuration:** `CARAVAN_API_BASE_URL` and `CARAVAN_API_TOKEN`.
- **Authorization:** only an `admin` session can read the CARAVAN page or `/api/caravan/status`.
- **Transport:** HTTP bearer-token API only. No database driver or direct database access exists.
- **Current state:** connector is configuration-only; a live CARAVAN check is not part of the core
  baseline. Do not claim connected without evidence.

## Credential vault activation

The credential centre at `/settings/integrations/credentials` imports provider credentials into an
AES-256-GCM vault. It covers Gemini, Google OAuth, Tavily, Google Maps, GitHub OAuth App
verification, Cloudflare token verification and CARAVAN API configuration.

A saved credential is reported as `CONFIGURED`, not `CONNECTED` or `VERIFIED`. Only a bounded live
validation can produce `VERIFIED`. Credential-only providers (GitHub and Cloudflare) never claim a
capability they do not have. CARAVAN has no live validation endpoint in this prompt and therefore
remains `CONFIGURED`.

See `docs/credentials.md` for the storage model, API, import rules, confirmation requirements and
production warnings.
