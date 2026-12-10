# Environment

Copy `.env.example` to `.env.local` for development. Never commit real values.

| Variable                                | Required             | Default                                      | Notes                                                                                                                                                               |
| --------------------------------------- | -------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                              | No                   | `development`                                | Set by Next.js in `build`/`start`. Production enforces secret requirements.                                                                                         |
| `APP_URL`                               | Recommended          | `http://localhost:3000`                      | Absolute origin for links and callbacks. Must be HTTPS in production.                                                                                               |
| `A_E_TRUST_PROXY`                       | No                   | `false`                                      | Trust `X-Forwarded-For`/`X-Real-IP` for rate limiting. Enable only behind a proxy that overwrites them.                                                             |
| `LOG_LEVEL`                             | No                   | `info`                                       | `debug`, `info`, `warn`, `error`.                                                                                                                                   |
| `SESSION_SECRET`                        | Production           | —                                            | HMAC signing key, at least 32 characters. `openssl rand -base64 48`. Development generates an ephemeral key and warns.                                              |
| `GEMINI_API_KEY`                        | No                   | —                                            | Presence marks Gemini `configured_unverified`. A live verification is still required.                                                                               |
| `GEMINI_MODEL`                          | No                   | `gemini-3.8-flash`                           | Model used for verification and generation.                                                                                                                         |
| `GEMINI_IMAGE_MODEL`                    | No                   | `imagen-4.0-generate-001`                    | Image generation model. Requires the same verified Gemini key.                                                                                                      |
| `GEMINI_IMAGE_EDIT_MODEL`               | No                   | —                                            | Edit-capable image model. Unset means image editing stays unavailable; there is no fallback.                                                                        |
| `GEMINI_IMAGE_TIMEOUT_MS`               | No                   | `120000`                                     | Image generation/edit request budget (10s–300s).                                                                                                                    |
| `GEMINI_IMAGE_MAX_OUTPUTS`              | No                   | `2`                                          | Maximum generated images per request (1–4).                                                                                                                         |
| `GEMINI_TTS_MODEL`                      | No                   | —                                            | Gemini speech model. Unset keeps server narration unavailable; no speech is simulated or silently substituted.                                                      |
| `GEMINI_TTS_TIMEOUT_MS`                 | No                   | `120000`                                     | Speech generation request budget (10s–300s).                                                                                                                        |
| `GEMINI_TTS_MAX_CHARS`                  | No                   | `4000`                                       | Maximum characters sent in one speech request (100–20,000). Longer scripts must be split.                                                                           |
| `GEMINI_API_BASE_URL`                   | No                   | Google endpoint                              | Optional proxy origin for the Gemini SDK.                                                                                                                           |
| `GEMINI_TIMEOUT_MS`                     | No                   | `90000`                                      | Total generation request budget (5s–300s).                                                                                                                          |
| `GEMINI_VERIFY_TIMEOUT_MS`              | No                   | `15000`                                      | Bound on the live verification request.                                                                                                                             |
| `GEMINI_MAX_OUTPUT_TOKENS`              | No                   | `2048`                                       | Generation output cap.                                                                                                                                              |
| `GEMINI_THINKING_LEVEL`                 | No                   | `low`                                        | `minimal`, `low`, `medium`, `high`.                                                                                                                                 |
| `GEMINI_CONTEXT_MESSAGES`               | No                   | `20`                                         | Maximum recent completed turns sent to Gemini.                                                                                                                      |
| `GEMINI_MAX_INPUT_CHARS`                | No                   | `24000`                                      | Context character budget.                                                                                                                                           |
| `GEMINI_MAX_CONCURRENCY`                | No                   | `2`                                          | Global concurrent generation cap.                                                                                                                                   |
| `GEMINI_REQUESTS_PER_MINUTE`            | No                   | `20`                                         | Per-subject chat request limit.                                                                                                                                     |
| `MEMORY_RETRIEVAL_LIMIT`                | No                   | `6`                                          | Maximum approved memories injected per chat request.                                                                                                                |
| `MEMORY_CONTEXT_CHARS`                  | No                   | `6000`                                       | Character budget for retrieved memory context.                                                                                                                      |
| `DOCUMENT_MAX_BYTES`                    | No                   | `5242880`                                    | Maximum document size accepted for local indexing.                                                                                                                  |
| `PLAN_MAX_TASKS`                        | No                   | `12`                                         | Maximum tasks accepted from one plan generation (3–20).                                                                                                             |
| `PLAN_CONTEXT_CHARS`                    | No                   | `12000`                                      | Character budget for retrieved planning context (2,000–40,000).                                                                                                     |
| `PLAN_APPROVAL_TTL_MINUTES`             | No                   | `1440`                                       | Plan and task approval lifetime (15–10,080 minutes).                                                                                                                |
| `PLAN_TASK_INTERRUPTED_MINUTES`         | No                   | `15`                                         | Age before a stale running task is marked interrupted (5–1,440 minutes).                                                                                            |
| `A_E_WORKSPACES_ROOT`                   | No                   | `.data/workspaces`                           | Owner-scoped root for generated project files. Keep it outside the source tree in production.                                                                       |
| `A_E_WORKSPACE_STORAGE_LIMIT_BYTES`     | No                   | `52428800`                                   | Per-workspace storage cap (64 KB–1 GB).                                                                                                                             |
| `A_E_WORKSPACE_FILE_LIMIT`              | No                   | `500`                                        | Maximum files and directories per workspace (10–5,000).                                                                                                             |
| `A_E_WORKSPACE_FILE_SIZE_LIMIT_BYTES`   | No                   | `262144`                                     | Maximum single text-file size (1 KB–5 MB).                                                                                                                          |
| `A_E_DEVELOPMENT_IMAGE`                 | No                   | `node:24-alpine`                             | Docker image for allowlisted commands. Must be pulled before use.                                                                                                   |
| `A_E_DEVELOPMENT_DOCKER_HOST`           | No                   | Docker default                               | Optional Docker socket override, e.g. `unix:///tmp/ae-docker.sock`.                                                                                                 |
| `A_E_DEVELOPMENT_COMMAND_TIMEOUT_MS`    | No                   | `120000`                                     | Wall-clock limit for a command container (5s–300s).                                                                                                                 |
| `A_E_DEVELOPMENT_COMMAND_MEMORY_MB`     | No                   | `512`                                        | Container memory limit (64–4,096 MB).                                                                                                                               |
| `A_E_DEVELOPMENT_COMMAND_CPUS`          | No                   | `1`                                          | Container CPU limit (0.1–4).                                                                                                                                        |
| `A_E_DEVELOPMENT_SERVICE_TIMEOUT_MS`    | No                   | `20000`                                      | Time allowed for a service to create its private socket (1s–120s).                                                                                                  |
| `A_E_DEPENDENCY_NETWORK`                | No                   | `none`                                       | Dependency installation network. Only `host` enables the restricted installer; default `none` blocks installation.                                                  |
| `A_E_DEPENDENCY_REGISTRY`               | No                   | `https://registry.npmjs.org`                 | Allowlisted npm registry. Any other value is rejected.                                                                                                              |
| `A_E_DEPENDENCY_TIMEOUT_MS`             | No                   | `180000`                                     | Dependency installation wall-clock limit (30s–600s).                                                                                                                |
| `A_E_DEPENDENCY_MEMORY_MB`              | No                   | `1024`                                       | Dependency installer memory limit (128–4,096 MB).                                                                                                                   |
| `A_E_DEPENDENCY_CPUS`                   | No                   | `1`                                          | Dependency installer CPU limit (0.1–4).                                                                                                                             |
| `A_E_DEPENDENCY_PIDS_LIMIT`             | No                   | `128`                                        | Dependency installer PID limit (16–512).                                                                                                                            |
| `A_E_DEPENDENCY_DISK_MB`                | No                   | `512`                                        | Dependency installer writable-layer limit (64–2,048 MB).                                                                                                            |
| `A_E_SERVICE_TTL_MINUTES`               | No                   | `120`                                        | Service record lifetime (5–1,440 minutes).                                                                                                                          |
| `A_E_SERVICE_MEMORY_MB`                 | No                   | `512`                                        | Service container memory limit (64–2,048 MB).                                                                                                                       |
| `A_E_SERVICE_CPUS`                      | No                   | `1`                                          | Service container CPU limit (0.1–4).                                                                                                                                |
| `A_E_SERVICE_PIDS_LIMIT`                | No                   | `128`                                        | Service container PID limit (16–512).                                                                                                                               |
| `A_E_PREVIEW_PROVIDER`                  | No                   | `docker`                                     | Preview provider id. Only `docker` is implemented; unsupported ids report honestly.                                                                                 |
| `A_E_PREVIEW_ROOT`                      | No                   | `.data/previews`                             | Owner-scoped root for preview metadata, screenshots and runtime state. Keep outside the source tree in production.                                                  |
| `A_E_PREVIEW_TTL_MINUTES`               | No                   | `60`                                         | Default preview lifetime (5–1,440 minutes).                                                                                                                         |
| `A_E_PREVIEW_MAX_ACTIVE_PER_OWNER`      | No                   | `2`                                          | Maximum concurrent running previews per owner (1–10).                                                                                                               |
| `A_E_PREVIEW_MEMORY_MB`                 | No                   | `256`                                        | Preview container memory limit (64–2,048 MB).                                                                                                                       |
| `A_E_PREVIEW_CPUS`                      | No                   | `0.5`                                        | Preview container CPU limit (0.1–4).                                                                                                                                |
| `A_E_PREVIEW_PIDS_LIMIT`                | No                   | `64`                                         | Preview container PID limit (16–512).                                                                                                                               |
| `A_E_PREVIEW_DISK_MB`                   | No                   | `256`                                        | Preview container writable-layer limit (32–4,096 MB).                                                                                                               |
| `A_E_PREVIEW_STARTUP_TIMEOUT_MS`        | No                   | `20000`                                      | Maximum time to start a preview container (2s–120s).                                                                                                                |
| `A_E_PREVIEW_HEALTH_TIMEOUT_MS`         | No                   | `5000`                                       | Health-check budget after startup (1s–30s).                                                                                                                         |
| `A_E_PREVIEW_VERIFY_TIMEOUT_MS`         | No                   | `30000`                                      | Browser verification navigation timeout (5s–120s).                                                                                                                  |
| `A_E_PREVIEW_GRANT_TTL_SECONDS`         | No                   | `300`                                        | Lifetime of a browser verification grant (60–3,600 seconds).                                                                                                        |
| `A_E_PREVIEW_RATE_LIMIT`                | No                   | `120`                                        | Preview proxy requests per minute per preview (10–1,000).                                                                                                           |
| `A_E_BROWSER_IMAGE`                     | No                   | `mcr.microsoft.com/playwright:v1.65.2-noble` | Playwright image for isolated Chromium. Must be pulled before use.                                                                                                  |
| `A_E_BROWSER_ROOT`                      | No                   | `.data/browser`                              | Owner-scoped root for browser evidence. Keep outside the source tree in production.                                                                                 |
| `A_E_BROWSER_TTL_MINUTES`               | No                   | `30`                                         | Browser session lifetime (1–240 minutes).                                                                                                                           |
| `A_E_BROWSER_MAX_ACTIVE_PER_OWNER`      | No                   | `2`                                          | Maximum concurrent browser sessions per owner (1–10).                                                                                                               |
| `A_E_BROWSER_MEMORY_MB`                 | No                   | `1024`                                       | Browser container memory limit (128–4,096 MB).                                                                                                                      |
| `A_E_BROWSER_CPUS`                      | No                   | `1`                                          | Browser container CPU limit (0.1–4).                                                                                                                                |
| `A_E_BROWSER_PIDS_LIMIT`                | No                   | `128`                                        | Browser container PID limit (32–1,024).                                                                                                                             |
| `A_E_BROWSER_NAVIGATION_TIMEOUT_MS`     | No                   | `15000`                                      | Navigation timeout (2s–60s).                                                                                                                                        |
| `A_E_BROWSER_ACTION_TIMEOUT_MS`         | No                   | `5000`                                       | Per-action timeout (500ms–30s).                                                                                                                                     |
| `A_E_BROWSER_MAX_WORKFLOW_STEPS`        | No                   | `30`                                         | Maximum steps in one workflow (1–30).                                                                                                                               |
| `A_E_BROWSER_MAX_PAGE_ELEMENTS`         | No                   | `200`                                        | Maximum elements captured in one page summary (20–500).                                                                                                             |
| `A_E_BROWSER_MAX_TEXT_CHARS`            | No                   | `20000`                                      | Maximum visible text captured in one page summary (1,000–100,000).                                                                                                  |
| `A_E_BROWSER_ALLOW_EXTERNAL`            | No                   | `false`                                      | Enables explicitly approved external HTTPS browsing. Disabled by default.                                                                                           |
| `A_E_ATTACHMENTS_ROOT`                  | No                   | `.data/attachments`                          | Owner-scoped root for conversation attachment bytes. Keep outside the source tree in production.                                                                    |
| `A_E_ATTACHMENT_MAX_IMAGE_BYTES`        | No                   | `10485760`                                   | Maximum image size per attachment (64 KB–20 MB).                                                                                                                    |
| `A_E_ATTACHMENT_MAX_AUDIO_BYTES`        | No                   | `10485760`                                   | Maximum audio size per attachment (64 KB–25 MB).                                                                                                                    |
| `A_E_ATTACHMENT_MAX_DOCUMENT_BYTES`     | No                   | `20971520`                                   | Maximum document size per attachment (64 KB–30 MB).                                                                                                                 |
| `A_E_ATTACHMENT_MAX_VIDEO_BYTES`        | No                   | `209715200`                                  | Maximum MP4/WebM video size per attachment (1 MB–1 GB).                                                                                                             |
| `A_E_ATTACHMENT_MAX_MODEL_BYTES`        | No                   | `52428800`                                   | Maximum GLB/glTF/OBJ model size per attachment (1 MB–200 MB).                                                                                                       |
| `A_E_ATTACHMENT_MAX_PER_MESSAGE`        | No                   | `4`                                          | Maximum attachments linked to one user message (1–8).                                                                                                               |
| `A_E_ATTACHMENT_MAX_AUDIO_SECONDS`      | No                   | `60`                                         | Maximum recorded audio duration shown by the client (5–300 seconds).                                                                                                |
| `A_E_MULTIMODAL_MAX_IMAGE_PARTS`        | No                   | `2`                                          | Maximum image parts sent to Gemini in one request (0–6). Additional images stay stored but are not sent.                                                            |
| `A_E_MULTIMODAL_RATE_LIMIT`             | No                   | `12`                                         | Per-owner multimodal mutation requests per minute (1–120).                                                                                                          |
| `A_E_MEDIA_PAGE_SIZE`                   | No                   | `24`                                         | Default owner media-library page size (1–100).                                                                                                                      |
| `A_E_STUDIO_RATE_LIMIT`                 | No                   | `60`                                         | Per-owner Creative Studio mutation requests per minute (1–240).                                                                                                     |
| `A_E_STUDIO_PAGE_SIZE`                  | No                   | `24`                                         | Default owner Studio project page size (1–100).                                                                                                                     |
| `A_E_VIDEO_RATE_LIMIT`                  | No                   | `60`                                         | Per-owner Video Studio mutation requests per minute (1–240).                                                                                                        |
| `A_E_VIDEO_PAGE_SIZE`                   | No                   | `24`                                         | Default owner Video Studio project page size (1–100).                                                                                                               |
| `A_E_THREE_RATE_LIMIT`                  | No                   | `60`                                         | Per-owner 3D Studio mutation requests per minute (1–240).                                                                                                           |
| `A_E_THREE_PAGE_SIZE`                   | No                   | `24`                                         | Default owner 3D Studio project page size (1–100).                                                                                                                  |
| `A_E_VIDEO_MAX_PROJECT_SECONDS`         | No                   | `300`                                        | Maximum Video Studio timeline duration (10–900 seconds).                                                                                                            |
| `A_E_VIDEO_MAX_SOURCE_SECONDS`          | No                   | `600`                                        | Maximum source video duration when its header exposes a duration (10–3,600 seconds).                                                                                |
| `A_E_VIDEO_FILMSTRIP_FRAMES`            | No                   | `8`                                          | Maximum browser-extracted filmstrip frames per request (1–16).                                                                                                      |
| `A_E_VIDEO_THUMBNAIL_MAX_WIDTH`         | No                   | `960`                                        | Maximum width of browser-extracted thumbnails and filmstrip frames (128–1,920).                                                                                     |
| `A_E_VIDEO_DERIVED_MAX_PER_PROJECT`     | No                   | `128`                                        | Maximum derived thumbnails and filmstrip frames stored per project (8–512).                                                                                         |
| `A_E_VIDEO_DERIVED_MAX_PER_SOURCE`      | No                   | `32`                                         | Maximum derived images stored per source video (1–128).                                                                                                             |
| `A_E_NARRATION_MAX_SCRIPT_CHARS`        | No                   | `10000`                                      | Maximum narration script body length (500–50,000 characters).                                                                                                       |
| `A_E_AUDIO_MAX_SOURCE_SECONDS`          | No                   | `600`                                        | Maximum accepted source audio duration (5–3,600 seconds).                                                                                                           |
| `A_E_SEARCH_PROVIDER`                   | No                   | `none`                                       | External search provider. `none` keeps web search unavailable; `tavily` requires a key.                                                                             |
| `TAVILY_API_KEY`                        | No                   | —                                            | Tavily credential. Presence marks the provider `configured_unverified` until one bounded live search succeeds.                                                      |
| `A_E_RESEARCH_MAX_QUESTIONS`            | No                   | `10`                                         | Maximum planned research questions (3–20).                                                                                                                          |
| `A_E_RESEARCH_MAX_QUERIES`              | No                   | `8`                                          | Maximum external search queries per run (1–20).                                                                                                                     |
| `A_E_RESEARCH_MAX_SOURCES`              | No                   | `12`                                         | Maximum retrieved or discovered sources per run (1–30).                                                                                                             |
| `A_E_RESEARCH_MAX_RESULTS_PER_QUERY`    | No                   | `6`                                          | Search results requested per query (1–20).                                                                                                                          |
| `A_E_RESEARCH_MAX_PAGE_BYTES`           | No                   | `750000`                                     | Maximum response body read from one source (64 KB–2 MB).                                                                                                            |
| `A_E_RESEARCH_MAX_CONTENT_CHARS`        | No                   | `12000`                                      | Maximum extracted text retained from one source (1,000–50,000 characters).                                                                                          |
| `A_E_RESEARCH_MAX_EVIDENCE_PER_SOURCE`  | No                   | `4`                                          | Maximum evidence excerpts retained per source (1–10).                                                                                                               |
| `A_E_RESEARCH_TIMEOUT_MS`               | No                   | `15000`                                      | Per-search and per-source retrieval timeout (3s–60s).                                                                                                               |
| `A_E_RESEARCH_MAX_REDIRECTS`            | No                   | `5`                                          | Redirect limit. Every redirect target is revalidated against the private-network block (1–10).                                                                      |
| `A_E_RESEARCH_CONCURRENCY`              | No                   | `3`                                          | Reserved retrieval concurrency bound (1–8).                                                                                                                         |
| `A_E_RESEARCH_MAX_RETRIES`              | No                   | `1`                                          | Reserved retrieval retry bound (0–3).                                                                                                                               |
| `A_E_RESEARCH_STALE_DAYS`               | No                   | `365`                                        | Age after which a dated source is marked stale for current research (30–3,650 days).                                                                                |
| `A_E_INVESTIGATION_MAX_STAGES`          | No                   | `8`                                          | Maximum stages a single investigation may start (2–12).                                                                                                             |
| `A_E_INVESTIGATION_MAX_QUERIES`         | No                   | `16`                                         | Maximum external search queries for the whole investigation (1–40).                                                                                                 |
| `A_E_INVESTIGATION_MAX_SOURCES`         | No                   | `24`                                         | Maximum source records for the whole investigation (1–60).                                                                                                          |
| `A_E_INVESTIGATION_MAX_RETRIEVALS`      | No                   | `24`                                         | Maximum page retrievals for the whole investigation (1–60).                                                                                                         |
| `A_E_INVESTIGATION_MAX_EXECUTION_MS`    | No                   | `180000`                                     | Wall-clock budget for one investigation (10,000–900,000 ms).                                                                                                        |
| `A_E_INVESTIGATION_MAX_CONCURRENCY`     | No                   | `1`                                          | Reserved investigation concurrency limit (1–4). Current execution is sequential.                                                                                    |
| `A_E_INVESTIGATION_MAX_FOLLOWUP_ROUNDS` | No                   | `2`                                          | Maximum gap-driven follow-up rounds (0–5).                                                                                                                          |
| `A_E_INVESTIGATION_MAX_CONTENT_CHARS`   | No                   | `200000`                                     | Maximum retrieved content characters retained for one investigation (10,000–1,000,000).                                                                             |
| `A_E_INVESTIGATION_MAX_RETRIES`         | No                   | `1`                                          | Maximum retries for retryable search failures (0–3).                                                                                                                |
| `A_E_RESEARCH_RATE_LIMIT`               | No                   | `10`                                         | Research create/start operations per owner per minute (1–120).                                                                                                      |
| `A_E_RESEARCH_MAX_MONITORS`             | No                   | `20`                                         | Maximum active or paused continuous research monitors per owner (1–100).                                                                                            |
| `A_E_SKILLFORGE_VALIDATION_TTL_DAYS`    | No                   | `90`                                         | Skill validation evidence lifetime in days (1–365). Expired evidence blocks activation, rollback and execution.                                                     |
| `A_E_SKILLFORGE_RATE_LIMIT`             | No                   | `20`                                         | Skillforge write operations per owner per minute (1–120).                                                                                                           |
| `A_E_VIGIL_RATE_LIMIT`                  | No                   | `30`                                         | VIGIL API requests per client address per minute (1–120). Response actions still require exact owner approval.                                                      |
| `GOOGLE_OAUTH_CLIENT_ID`                | No                   | —                                            | Google OAuth client id. Absence keeps Drive `unconfigured`.                                                                                                         |
| `GOOGLE_OAUTH_CLIENT_SECRET`            | No                   | —                                            | Google OAuth client secret. Server-only.                                                                                                                            |
| `GOOGLE_OAUTH_REDIRECT_URI`             | No                   | `APP_URL` + callback                         | Optional callback override; must match the Google console exactly.                                                                                                  |
| `GOOGLE_ADS_DEVELOPER_TOKEN`            | No                   | —                                            | Server-only Google Ads developer token. Optional and ignored after Google's September 2026 sunset.                                                                  |
| `GOOGLE_ADS_LOGIN_CUSTOMER_ID`          | No                   | —                                            | Optional manager account id sent as `login-customer-id`.                                                                                                            |
| `GOOGLE_ADS_API_VERSION`                | For Ads              | —                                            | Explicit Ads API version enabled for the project, for example `v26`.                                                                                                |
| `GOOGLE_MAPS_API_KEY`                   | For Maps             | —                                            | Server-only Maps key. Sent as a header, never in a URL. Restrict it to the three Maps APIs and server egress.                                                       |
| `GOOGLE_MAPS_API_KEY_CIPHERTEXT`        | For Maps             | —                                            | AES-GCM ciphertext for the Maps key, using `A_E_TOKEN_ENCRYPTION_KEY`.                                                                                              |
| `A_E_TOKEN_ENCRYPTION_KEY`              | For Drive/Maps/vault | —                                            | At least 32 characters; encrypts stored Drive tokens, vault credentials and optional Maps key ciphertext with AES-256-GCM. Generate with `openssl rand -base64 48`. |
| `A_E_DEPLOYMENT_SCOPE`                  | No                   | `development`                                | `development`, `staging` or `production`. Selects the vault scope that is resolved.                                                                                 |
| `A_E_CREDENTIAL_IMPORT_MAX_BYTES`       | No                   | `262144`                                     | Maximum accepted `.env`/`.txt` import size (1 KB–1 MB).                                                                                                             |
| `A_E_CREDENTIAL_RATE_LIMIT`             | No                   | `30`                                         | Credential preview/import/revoke/validation requests per owner per minute.                                                                                          |
| `A_E_EMAIL_LOOKBACK_DAYS`               | No                   | `365`                                        | Default accessible Gmail history for a new connection (30–3650 days).                                                                                               |
| `A_E_EMAIL_RETENTION_DAYS`              | No                   | `365`                                        | Default derived email-evidence retention for a new connection (1–3650 days).                                                                                        |
| `A_E_EMAIL_SCAN_MAX_MESSAGES`           | No                   | `300`                                        | Hard cap on Gmail message metadata fetched per scan (1–2000).                                                                                                       |
| `A_E_EMAIL_MAX_ACCOUNTS`                | No                   | `5`                                          | Maximum connected Gmail accounts for this deployment (1–20).                                                                                                        |
| `A_E_EMAIL_RATE_LIMIT`                  | No                   | `12`                                         | Email connect, scan, review and cleanup requests per owner per minute.                                                                                              |
| `CARAVAN_API_BASE_URL`                  | No                   | —                                            | CARAVAN's authorised API origin. Never a database URL.                                                                                                              |
| `CARAVAN_API_TOKEN`                     | No                   | —                                            | Bearer token for that API.                                                                                                                                          |
| `A_E_ALLOW_DEV_SESSION`                 | No                   | `false`                                      | Enables `POST /api/session` outside production only.                                                                                                                |
| `A_E_DEV_SESSION_ADMIN`                 | No                   | `false`                                      | Allows the development session to request the `admin` role.                                                                                                         |
| `A_E_DATABASE_PATH`                     | No                   | `.data/a-e.db`                               | SQLite file for conversations, messages and sessions. `:memory:` is supported for tests.                                                                            |
| `A_E_OWNER_PASSPHRASE_HASH`             | Production*          | —                                            | scrypt hash enabling member sign-in. Generate with `node scripts/hash-passphrase.mjs`.                                                                              |
| `A_E_ADMIN_PASSPHRASE_HASH`             | Production*          | —                                            | scrypt hash enabling administrative sign-in and CARAVAN access.                                                                                                     |
| `A_E_AUTH_OIDC_ISSUER`                  | No                   | —                                            | Reserved OIDC boundary. Presence is reported; no OIDC flow is implemented.                                                                                          |
| `A_E_LOGIN_RATE_LIMIT`                  | No                   | `5`                                          | Attempts per five minutes per address. Test-only override; leave unset in production.                                                                               |
| `A_E_CHAT_RATE_LIMIT`                   | No                   | provider limit                               | Test-only chat requests-per-minute override; leave unset in production.                                                                                             |
| `A_E_PLAN_RATE_LIMIT`                   | No                   | `20`                                         | Test-only planning requests-per-minute override; leave unset in production.                                                                                         |

## Rules

- A missing Gemini key produces `unconfigured`, not an error and not a fallback provider.
- A present Gemini key produces `configured_unverified`; `connected` is only possible after a live
  verification succeeds. There is no other provider to fall back to.
- Verification is a bounded live request from Settings or `POST /api/intelligence/verify`. It is
  rate limited and never runs automatically on a page render.
- Google Drive remains `unconfigured` unless the OAuth client id, client secret and token encryption
  key are all present. A configured but unconnected Drive is not reported as connected.
- Gmail, Calendar, Tasks and Contacts use the same Google OAuth client. Enable the Gmail, Calendar,
  Tasks and People APIs in the Google Cloud project and grant `gmail.modify`, `gmail.send`,
  `calendar.calendarlist.readonly`, `calendar.events`, `calendar.events.freebusy`, `tasks` and
  `contacts`. A missing API or scope keeps the service blocked; OAuth consent alone is not
  verification. See [`google-personal.md`](google-personal.md).
- Google Cloud reads use the same OAuth client with `cloud-platform.read-only`,
  `run.readonly`, `devstorage.read_only`, `monitoring.read`, `logging.read`,
  `firebase.readonly` and `cloud-billing.readonly`. Enable the APIs you intend to inspect. Mutations require
  `GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON`; a missing or invalid key blocks mutations,
  not reads. `GOOGLE_CLOUD_PROJECT_ALLOWLIST` is optional and, when set, is enforced before any
  provider call. See [`google-cloud.md`](google-cloud.md).
- YouTube, GA4, Search Console, Ads and Maps are verified by a real provider call, never by OAuth
  consent alone. Ads requires an explicit API version and OAuth project access; developer tokens are
  optional after Google's 2026 sunset. Maps requires a server-only key with billing and the relevant
  APIs enabled. See [`google-digital.md`](google-digital.md).
- Planning requires verified Gemini. A missing or unverified key produces an honest blocked response,
  not a fabricated plan or a fallback provider.
- Development file operations require the workspace storage tables to be migrated and the workspace
  root to be writable. Command execution additionally requires a reachable Docker daemon and the
  configured image. Missing Docker produces a blocked process; it never falls back to host execution.
- Browser automation requires a reachable Docker daemon, the configured Playwright image and a
  group-restricted socket. Missing Docker produces `blocked`; it never launches a host browser or
  falls back to a less isolated runtime.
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
A_E_OWNER_PASSPHRASE_HASH="…" \
NODE_ENV=production \
npm run check:env

npm run build
SESSION_SECRET="…" APP_URL="https://your.host" A_E_OWNER_PASSPHRASE_HASH="…" npm run start
```

- Serve over HTTPS so the session cookie is `Secure` and HSTS applies.
- `GET /api/health` should return `200` with `"status":"ok"`.
- `SESSION_SECRET` absence makes health `degraded` and session signing refuse to start.
- Production also requires at least one owner or admin passphrase hash; otherwise health is
  `degraded` because no one could sign in.
- *One of the two passphrase hashes is required in production.

## Credential vault

Provider credentials can be imported at `/settings/integrations/credentials` instead of being set
in `.env`. The vault requires `A_E_TOKEN_ENCRYPTION_KEY`; import is blocked without it and there is
no plaintext fallback. Resolution order is environment first, then the active vault scope.

Deployment-managed values take precedence over vault values. A E does not inject vault values into
Vercel, Cloud Run, Lambda or another platform. Use the platform's secret manager for values that
must exist before the application starts, and use the vault for owner-managed provider credentials.
See `docs/credentials.md` for the full model, API and provider states.
