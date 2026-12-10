# Architecture

A E is a single deployable Next.js application with strict internal boundaries. It is deliberately
not a microservice estate: one process, one build, clear modules, and a documented path to extract
work later when load or isolation actually demands it.

## Principles

1. **Honest state.** Every boundary reports `unconfigured`, `configured_unverified`, `connected`,
   `degraded`, `authentication_failed`, `unavailable`, `rate_limited` or `blocked`. `connected`
   requires a successful live verification; no key or fixture produces it in production.
2. **Contracts before implementations.** Storage, providers, tools and integrations are interfaces.
   Placeholders implement the interface and return empty results with an explanatory status.
3. **One channel per external system.** CARAVAN is reachable only through its HTTP client. A E owns
   its own SQLite database through the built-in `node:sqlite` driver; it imports no third-party
   database driver and never opens CARAVAN's database.
4. **No silent fallback.** A provider that cannot serve a request produces an error, not a different
   provider.
5. **Server owns secrets.** The browser receives rendered HTML and public assets only.

## Boundaries

| Boundary                | Responsibility                                                                                                                 | Location                                                                                      | State                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Frontend                | Rendering, navigation, input capture, local preferences                                                                        | `src/app/(app)`, `src/components`, `src/design`                                               | Implemented                                                   |
| Backend / API           | Request handling, validation, authn/authz checks, JSON contracts                                                               | `src/app/api`, `src/middleware.ts`                                                            | Implemented                                                   |
| Intelligence provider   | Model access, verification, streaming, context, concurrency                                                                    | `src/lib/modules/intelligence`                                                                | Implemented; honest when unconfigured                         |
| Memory and persistence  | Conversations, messages, sessions, personal memory, revisions, project status, document index                                  | `src/lib/db`, `src/lib/modules/conversation`, `memory`, `documents`                           | Implemented; cleanup is owner/request-triggered               |
| Knowledge intelligence  | Owner-scoped contextual retrieval, temporal reasoning, conflicts, entities, relationships and optional semantic vectors        | `src/lib/modules/knowledge/intelligence`                                                      | Implemented; semantic embeddings require verification         |
| Attachments             | Owner-scoped image, audio, video and document bytes, signatures, metadata, provider parts and cleanup                          | `src/lib/modules/attachments`                                                                 | Implemented; provider verification required                   |
| Execution services      | Planning, task state, approval gating, workspace files, isolated commands                                                      | `src/lib/modules/planning`, `src/lib/modules/development`                                     | Implemented; previews via Docker                              |
| Integrations            | Google Drive OAuth and metadata, APIs, research, image, voice                                                                  | `src/lib/modules/google-drive`, `integrations` catalog                                        | Drive foundation implemented; others catalogued               |
| Research                | Planning, staged investigation, safe pinned retrieval, gaps, independence, confidence and cited reports                        | `src/lib/modules/research`                                                                    | Implemented; external search requires a verified provider     |
| Email intelligence      | Read-only Gmail consent, metadata-only scans, deterministic service recognition, evidence and discovery review                 | `src/lib/modules/email-intelligence`, `src/components/email-intelligence`                     | Implemented; Gmail OAuth and a connected account are required |
| Security and governance | Sessions, roles, headers, audit-friendly logging, VIGIL evidence, detections, incidents and governed responses                 | `src/lib/identity`, `src/lib/platform`, `src/middleware.ts`, `src/lib/modules/vigil`          | Implemented; external SIEM and host telemetry are not         |
| Background jobs         | Durable jobs, schedule interpretation, notifications and Waterflow outbox delivery                                             | `src/lib/modules/jobs`, `src/lib/modules/waterflow`                                           | Implemented; worker can be disabled for manual ticks          |
| Preview infrastructure  | Tokenized Docker previews, proxy routing and browser verification                                                              | `src/lib/modules/development/preview`                                                         | Implemented; Docker required                                  |
| Browser automation      | Isolated Chromium sessions, page inspection, workflows, approvals and evidence                                                 | `src/lib/modules/browser`                                                                     | Implemented; Docker required                                  |
| Multimodal reasoning    | Bounded image/audio/document parts, screenshot analysis and provenance                                                         | `src/lib/modules/intelligence`, `attachments`                                                 | Implemented; no speech output                                 |
| Creative Studio         | Owner projects, brand kits, layered compositions, immutable versions, media reuse and verified export records                  | `src/lib/modules/studio`, `src/components/studio`, `src/app/api/studio`                       | Implemented; browser render required                          |
| Video Studio            | Owner video timelines, motion/transitions, media import, audio mixing, immutable versions and browser-recorded exports         | `src/lib/modules/video`, `src/components/video`, `src/app/api/video-studio`                   | Implemented; browser recording required                       |
| 3D Studio               | Procedural scene scripts, isolated compilation, browser WebGL preview, animations, interactions, model import and exports      | `src/lib/modules/three`, `src/components/three`, `src/app/api/3d-studio`                      | Implemented; WebGL browser required                           |
| Credential vault        | Owner-scoped encrypted provider credentials, import provenance, environment precedence, provider health and bounded validation | `src/lib/modules/vault`, `src/components/settings/CredentialManager.tsx`, `src/app/api/vault` | Implemented; live provider validation required                |
| Business operations     | Organisations, departments, projects, workflows, CRM, people, support, SOPs, KPIs and reports                                  | `src/lib/modules/business-operations`, `src/components/business-operations`                   | Implemented; owner-recorded data                              |
| Financial operations    | Balanced ledger, invoices, quotes, credit notes, budgets, forecasts, recurring reminders and revenue intelligence              | `src/lib/modules/business-operations/finance.ts`, `src/app/api/business-operations`           | Implemented; no bank, payment or audit claim                  |
| Growth operations       | Campaigns, consent-aware audiences, attribution, experiments, analytics and reports                                            | `src/lib/modules/growth-operations`, `src/lib/modules/growth`                                 | Implemented; external channels require a verified provider    |
| Business execution      | Durable approval-gated action plans, verification, retries, compensation and audit evidence                                    | `src/lib/modules/business-execution`                                                          | Implemented; only registered adapters                         |

The frontend never imports a module that holds credentials. Provider status is resolved on the
server and passed down as plain data (`ProviderStatus`).

## Module contracts

```
intelligence/  IntelligenceProvider { id, displayName, status(), verify(), stream(), generate() }
conversation/  ConversationRepository { describe(), list(), get(), create(), appendMessage(),
                 updateMessage(), findMessageByRequestId(), reconcilePendingMessages(),
                 rename(), setSaved(), remove() }
capabilities/  listCapabilities({ provider, storageReady, memoryReady, documentsReady,
                 driveConfigured, driveState, development }) → status, runnable, evidence
memory/        MemoryRepository { create(), update(), supersede(), remove(), list(), search(),
                 retrieve(), revisions(), audit(), findConflicts(), expireDue(), projects(), describe() }
documents/     DocumentRepository { ingest(), registerMetadata(), list(), search(),
                 removeLocalIndex(), describe() }
attachments/   AttachmentRepository { create(), list(), get(), read(), providerParts(), link(),
                 remove(), removeForConversation(), cleanup(), recordAnalysis(), markProcessed() }
google-drive/  DriveClient + DriveService { status(), authorizationUrl(), completeConnection(),
                 verify(), disconnect(), syncMetadata(), indexFile() }
knowledge/     KnowledgeService { search(), status() }
  intelligence/ KnowledgeIntelligenceService { search(), context(), explain(), relationships(), entities(), conflicts(), embeddings() }
research/      ResearchService { create(), update(), start(), run(), cancel(), archive(), refresh(),
                 continue(), providerStatus(), verifySearchProvider(), exportMarkdown(), status() }
               ResearchRepository, SearchProvider, ResearchPageFetcher
planning/      PlanningService { createPlan(), getPlan(), listPlans(), approvePlan(), rejectPlan(),
                 cancelPlan(), updateTask(), decideTaskApproval(), status() }
               PlanRepository + createExecutionGateway() adapter boundary
development/   DevelopmentService { status(), createWorkspace(), listWorkspaces(), getWorkspace(),
                 closeWorkspace(), createFile(), readFile(), replaceFile(), editFile(), renameFile(),
                 copyFile(), restoreRevision(), runCommand(), cancelProcess(), listArtifacts(),
                 registerArtifact(), inspectDependencies() }
               DevelopmentRepository, DevelopmentEnvironment, CommandRunner, PreviewProvider
tools/         ToolDefinition<I,O> { name, risk, input, availability(), execute() } + ToolRegistry
browser/       BrowserService { status(), createSession(), inspect(), navigate(), act(), screenshot(),
                 createWorkflow(), approveWorkflow(), executeWorkflow(), stop(), revoke(), sweep() }
               BrowserRepository, BrowserRuntimeSession, BrowserEvidenceStore
studio/        StudioService { status(), listProjects(), createProject(), projectDetail(), updateProject(),
                 createBrandKit(), createComposition(), saveComposition(), restoreComposition(),
                 linkProjectAsset(), recordExport() }
               StudioRepository + Zod canvas document schema
caravan/       CaravanApiClient { status(), get(path, schema) }
waterflow/     WaterflowBus { publish(envelope), subscribe(topic, handler) }
```

`ToolRegistry.execute` validates input with the tool's Zod schema before execution and returns a
`Result`, never a thrown error. Tools declare `risk` (`read`, `write`, `external`) and
`requiresConfirmation` so a later execution engine can gate side effects without changing contracts.

### Intelligence resolution

`getDefaultProvider()` returns the single configured provider (`gemini`). There is no list of
fallbacks to walk. When `GEMINI_API_KEY` is absent the adapter reports `unconfigured`; when it is
present it reports `configured_unverified`. Only a successful `verify()` round-trip moves it to
`connected`. `stream()` and `generate()` reject before verification, and the message route refuses
to persist an unanswered prompt. `stream()` yields text deltas, usage and a terminal reason; the
chat service owns persistence, cancellation and partial-reply recovery.

### Memory and retrieval flow

Before a Gemini request, the chat service applies any explicit memory command in the user turn, stores
heuristic candidates as `pending`, retrieves only approved/unarchived/unexpired/unsuperseded memory,
and adds bounded document and earlier-conversation excerpts. Every block is appended to the system
instruction as labelled untrusted context; assistant conversation excerpts are marked unverified. A
retrieval failure is reported in the `start` event and does not block the reply. Knowledge search
uses the same owner-scoped eligibility rules and reports competing records rather than choosing one.
The complete policy, deletion semantics and Drive state machine are in
[`memory-and-drive.md`](memory-and-drive.md).

### Streaming conversation flow

`POST /api/conversations/:id/messages` validates the body, checks the session and provider, then
returns `text/event-stream`. The service appends the user turn, creates an empty `pending` assistant
turn, builds bounded context, and forwards Gemini deltas as `delta` events. A successful terminal
state becomes `complete`; a stop becomes `cancelled`; provider or validation failure becomes `failed`
with a safe `error_code`; a stale `pending` turn older than five minutes is reconciled to
`interrupted` on the next read. The client renders Markdown with raw HTML disabled, exposes Stop and
Retry, and reconciles from the server after a dropped connection. Idempotency keys prevent a retry
from duplicating the assistant turn.

### Planning and execution boundary

`POST /api/plans` classifies a request before asking Gemini for a plan. The classifier handles simple
questions locally; only multi-step or consequential work reaches the planner. Generated JSON is
validated against the capability catalogue, dependency graph and task limit before persistence.
Approvals are payload-hash bound, expiring and single-use. A plan approval never executes a task.

`src/lib/modules/planning/execution.ts` is the only execution path. It requires an approved/ready
plan, a ready task, a runnable registered capability, an installed adapter and a fresh task approval
for consequential work. The development module installs adapters for workspace inspection, file
creation/update, commands, tests, dependency inspection, artifacts and preview preparation. If a
capability or adapter is unavailable, the gateway returns a blocked or not-implemented result rather
than claiming a task ran. Full policy: [`planning.md`](planning.md) and
[`development.md`](development.md).

### Controlled development environment

Workspaces are owner-scoped directories outside the application source. Paths are canonicalised and
rejected on traversal, protected names, unsupported binary formats, symlink escapes, file-count and
size limits. Every write creates a hash-addressed revision; edits use optimistic `expectedHash`
checks. Commands are fixed allowlisted definitions, never arbitrary shell strings. The Docker runner
uses `--network none`, a read-only root, a non-root user, memory/CPU/PID limits, a wall-clock timeout
and a single read-write workspace mount. If Docker is unavailable the command is recorded as blocked
and is not executed. Previews are built from the workspace into a private tokenized runtime,
served through the app proxy and verified in Playwright at five viewports. The preview document
runs in a sandboxed opaque origin; previews have no outbound network and expire.

### Waterflow

Modules publish typed envelopes (`{ id, topic, version, occurredAt, source, payload }`) on an
in-process bus. Handlers are isolated: one failing subscriber cannot break delivery to others. The
transport is replaceable without changing module contracts, which is the intended path to a durable
queue when background jobs arrive.

## Request flows

**Page render.** Request → middleware adds nonce CSP and request id → app shell resolves provider
status and session (server) → page renders honest state → client components hydrate navigation and
local preferences.

**Sign-in.** `POST /api/auth/login` → same-origin check → rate limit → Zod body validation →
scrypt verification of both configured hashes → session row in the registry → HMAC-signed HttpOnly
cookie. Logout and revoke-all delete or mark registry rows, so the next request fails even if the
cookie is replayed.

**Conversation write.** `POST /api/conversations/:id/messages` → same-origin check → session
verification (signature plus registry) → Zod validation → provider usability check → rate limit →
owner-scoped append and pending assistant turn → SSE stream from Gemini → persisted terminal state.
If Gemini is unconfigured or unverified the route returns `409` JSON and stores nothing.

**Conversation read.** `GET /api/conversations/:id` → session → repository lookup scoped to the
session subject → `404` when absent or foreign.

**Planning.** `POST /api/plans` → same-origin check → session → rate limit → Zod validation →
request classification → bounded memory/document/conversation context → verified-provider check →
Gemini JSON plan → schema/dependency/capability validation → transactional persistence → approval
rows → Waterflow events. A missing provider returns `planningBlocked`, never a fabricated plan.

**Google personal operations.** Personal reads call `/api/personal/*` with the owner session; the
owner-only Google repository supplies the encrypted token. Every external change goes through
`POST /api/personal/jobs` → capability/approval check → durable job → exact-payload approval →
handler → provider API → confirmation read. The `google-personal` module owns provider adapters,
operation contracts and verification; the jobs module only owns scheduling and approval state.

**CARAVAN status.** `GET /api/caravan/status` → session read → `requireRole(admin)` → configuration
status from the HTTP client → `no-store` JSON. No database is contacted; none exists.

**SKILLFORGE.** `POST /api/skillforge/skills` → owner session → same-origin → rate limit → manifest
validation → draft version. Validation is explicit. Activation, rollback and execution create
durable jobs with exact-payload approval; the handler rechecks the validation hash before activation.
Execution routes through `executeSkillManifest`, never through generated code.

## Growth operations boundary

Growth operations is an owner-scoped business module, not a general marketing automation service. It stores objectives, audience definitions, campaign drafts, immutable campaign versions, content drafts, leads, experiments, metric observations and reports. It never owns a channel account, a mailbox, an advertising budget or a payment credential.

Campaign activation is approval-gated through the existing Business Execution boundary. The approval plan binds a campaign version id and content hash. A later version invalidates the earlier approval. Internal status changes use the durable execution engine; external publishing, sending and spend remain unavailable until a connected, verified provider is configured and approved.

Audience membership is computed from stored CRM records. Consent is explicit and unknown or withdrawn consent is never treated as granted. Lead creation never contacts the person. Conversions are recorded against CRM opportunities, not invented revenue.

Metric observations carry source, period, attribution method and verification status. Analytics return null when a metric is missing and never coerce missing data to zero. Reports state their limitations and do not claim causation.

Growth operations reads CRM contacts through Business Operations and emits Waterflow events. It does not access CARAVAN or any external database directly.

Verified growth integrations are a read-only adapter over the existing Google connection. The module requests only GA4 and Search Console read scopes, validates a property or site before creating a connection, stores normalised provider observations with provenance and deduplicates repeated syncs. It never stores Google credentials, never publishes or spends, and never combines provider definitions with CRM conversions into a single unqualified number. The adapter is documented in [`docs/growth-integrations.md`](growth-integrations.md).

## CARAVAN separation

CARAVAN owns its repository, database, runtime and deployment. A E holds a base URL and a token and
speaks HTTP. The architecture test (`tests/unit/architecture.test.ts`) fails if a third-party
database driver is imported anywhere in `src/`, and A E's own storage layer is confined to
`src/lib/db` and the conversation repository. That keeps the separation structural rather than
aspirational.

## Deliberate non-goals at the release candidate

The boundaries above are stable through Prompt 40. Deliberately absent are autonomous external
actions without approval, payment initiation or bank connectivity, CARAVAN funding data stored
inside A E, full framework development servers, unrestricted browser or command access, autonomous
plan runners that bypass approval, and production deployment automation. Scheduled jobs, durable
Waterflow outbox delivery, image generation, browser voice playback and governed SKILLFORGE/VIGIL
implementations are present; they do not remove the approval boundary.

## Google personal boundary

`src/lib/modules/google-personal` is separate from `google-workspace` because their risks and
permissions differ. Workspace works on documents; personal works on mail, calendars, tasks and
contacts. Both reuse the Google OAuth connection but request their own scopes and keep their own
provider adapters. The service exposes reads directly and routes all external changes through the
job registry and execution gateway. Calendar and task IDs are provider-owned; A E stores no shadow
calendar or task database.

## Google Cloud boundary

`src/lib/modules/google-cloud` owns project discovery, resource inspection, Cloud Run, Cloud
Storage, Cloud Build, Cloud Monitoring, Cloud Logging, IAM, billing, Firebase, Firestore, Hosting and
bounded deployment investigations. Reads use the owner OAuth connection. Mutations use a separate
server-only service account and are durable jobs with exact-payload approval. The module never
changes IAM, billing, public access or security rules. Status is scope-based; `verified` requires a
real provider call. A project allowlist, when configured, is checked before any project-scoped
provider request, filters the project list, and verifies bucket-to-project membership. Provider evidence is separated from inference in incident investigations.
See [`google-cloud.md`](google-cloud.md).

## Google digital boundary

`src/lib/modules/google-digital` owns YouTube, Google Analytics 4, Search Console, Google Ads and
Google Maps Platform. Reads and reports use provider evidence; mutating operations are durable jobs
with exact-payload approval. Ads requires OAuth project access and an explicit API version;
developer tokens are optional after Google's 2026 sunset. Maps uses a server-only key header.
See [`google-digital.md`](google-digital.md).

## SKILLFORGE boundary

`src/lib/modules/skillforge` owns skill manifests, versioning, gap analysis, validation evidence,
research evidence, activation state and the bounded runtime. The capability registry exposes only
active skills, and the planning execution gateway routes `skill.*` capabilities through the same
approval gate as any other task. Generated code and direct API adapters stay draft-only. A manifest
is never treated as proof that a provider is configured or an external action occurred.
See [`skillforge.md`](skillforge.md).

## VIGIL boundary

`src/lib/modules/vigil` owns security-event normalisation, deterministic detection rules, anomaly
and incident state, permission inventory, integration posture, dependency audit evidence, governed
response requests and retention. It reads owner-scoped `account_events` and security-relevant
Waterflow topics; it does not own native account audit retention or module-local tables. Response
actions are durable jobs with exact-payload approval and target revalidation. VIGIL never displays a
security score, never auto-remediates and never instruments the host, Docker daemon or network.
See [`vigil.md`](vigil.md).

## Credential vault boundary

`src/lib/modules/vault` owns credential parsing, encryption, owner-scoped persistence, import
provenance, environment resolution and provider health. It reuses the existing AES-256-GCM helper,
Waterflow envelope, VIGIL audit path and job system. It does not create a second runtime
intelligence registry: the runtime provider registry remains `intelligence/registry.ts`, and the
vault catalogue describes credential requirements only.

Resolution order is deployment environment, then the active encrypted vault scope, then nothing.
Provider health reports `CONFIGURED` until a bounded live validation succeeds. AEGIS remains the
existing identity and approval boundary; ARGON remains the dependency check that blocks capabilities
whose required provider is not verified. See [`credentials.md`](credentials.md).

## Business, finance and growth boundary

`src/lib/modules/business-operations` owns organisations, membership permissions, CRM, projects,
workflows, support, people operations, SOPs, KPIs, budgets, the finance ledger, invoices, forecasts,
recurring costs and reports. Finance uses dedicated tables and audit records but remains inside the
same SQLite database and backup path. A E never reads a bank balance or initiates a payment.

`src/lib/modules/business-execution` owns the durable action plan used when a business action needs
approval. It executes only registered adapters, verifies outcomes, supports bounded retries and
compensation, and records evidence. The finance UI submits exact versions and payload hashes; it
does not start an unapproved execution.

`src/lib/modules/growth-operations` and `src/lib/modules/growth` own campaigns, versions, consent,
audiences, leads, attribution, experiments, analytics ingestion and reports. Provider reads require
verification, and external publishing or spend remains unavailable without a connected provider.
