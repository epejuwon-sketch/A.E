# A E

A personal AI assistant. A quiet, focused interface in front of substantial capability.

A E is a new application. It is not ULTRON, E.V., JARVIS, OAK, or CARAVAN, and it shares no
application code with them. CARAVAN remains a separate system that A E reaches only through an
authorised API.

## Current status

This repository contains **Prompts 01–40 of 40: the completed A E foundation and the release-candidate feature set**, including durable
conversations, the live Gemini intelligence path, personal memory and Google Drive foundations,
durable planning with approvals, controlled development and execution, isolated previews, browser
automation, multimodal attachments, research and investigations, contextual knowledge
intelligence, the owner account experience, the unified Google ecosystem integration hub, controlled Skillforge capability development, VIGIL security observability, real multimodal image generation, image versioning, browser voice playback, the Creative Studio
visual workspace with versioned compositions and verified exports, Video Studio with versioned
timelines, motion design, audio mixing and browser-verified video exports, and 3D Studio with
procedural scenes, interactive WebGL previews and real GLB/glTF/OBJ/JSON exports, plus advanced
web intelligence, autonomous research, continuous market monitoring, grounded AI synthesis and
research-to-task planning, read-only email intelligence with account discovery, owner-scoped business operations with departments, projects, workflows, CRM, support, people operations, SOPs, KPIs and reports, and enterprise financial operations with double-entry records, invoicing, budgets, forecasts, recurring-cost reminders and revenue intelligence. The interface,
authentication, owner-scoped conversation storage, streaming replies, planning contracts, workspace
files, isolated command runner and test infrastructure are real. No Gemini credential is committed,
and the interface never claims a connection until a live verification succeeds.

| Area                                                                 | State                                                                                                                                                       |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Five-page interface (Chat, Integrations, History, Settings, CARAVAN) | Implemented, responsive, tested across four viewports                                                                                                       |
| Gemini provider                                                      | Only provider; honest status, explicit verification, no silent fallback                                                                                     |
| Chat sending                                                         | Verified Gemini streams Markdown replies; stop, retry and partial recovery                                                                                  |
| Conversation history                                                 | SQLite storage, owner-scoped; create, rename, save, delete, paginate                                                                                        |
| Authentication                                                       | Owner account (email/username + password), owner/admin passphrases, scrypt hashes, revocable signed sessions                                                |
| Owner account                                                        | Profile, avatar, preferences, password change, session revocation and account activity; bootstrap token required                                            |
| Google ecosystem                                                     | One OAuth application, 27 catalogued services, encrypted tokens; Drive, Docs, Sheets, Slides, Forms, personal and Cloud operations                          |
| Capability registry                                                  | Every claimed capability carries status, requirements and test evidence                                                                                     |
| Personal memory                                                      | Durable, owner-scoped, approval workflow, revisions, audit, bounded retrieval                                                                               |
| Planning                                                             | Classification, validated multi-step plans, payload-hash approvals, task lifecycle                                                                          |
| Execution                                                            | Approval-gated adapters for workspace files and isolated commands                                                                                           |
| Development workspaces                                               | Owner-scoped files, hash revisions, path policy, artifact integrity                                                                                         |
| Isolated commands                                                    | Allowlisted Docker runner, no network, read-only root, timeout and resource caps                                                                            |
| Previews                                                             | Tokenized Docker runtimes, proxy routing, five-viewport browser verification                                                                                |
| Research                                                             | Internal/external planning, staged investigations, safe retrieval, cited reports                                                                            |
| Business intelligence                                                | Owner-scoped market research, competitor evidence, customer hypotheses, opportunities, growth plans, reports and monitors                                   |
| Business operations                                                  | Owner-scoped departments, roles, projects, workflows, CRM, budgets, support, people operations, SOPs, KPIs and management reports                           |
| Growth operations                                                    | Campaigns, immutable versions, consent-aware audiences, attributed leads, experiments, metric provenance, analytics and reports                             |
| Growth integrations                                                  | Verified GA4 and Search Console sources, normalised observations, deduplicated sync runs and provider-specific analytics                                    |
| Financial operations                                                 | Owner-scoped ledger, invoices, quotes, credit notes, budgets, forecasts, recurring reminders and revenue intelligence; no bank or payment access            |
| Knowledge intelligence                                               | Owner-scoped contextual retrieval, freshness, conflicts, entities and optional embeddings                                                                   |
| Browser automation                                                   | Owner-scoped Docker Chromium sessions, interactive inspection, approved workflows, evidence                                                                 |
| Google Workspace                                                     | Search, approved create/update, verification and bounded indexing for Drive, Docs, Sheets, Slides and Forms                                                 |
| Google personal workflow                                             | Gmail, Calendar, Tasks and Contacts with verified reads, durable jobs and exact approvals                                                                   |
| Documents                                                            | Local UTF-8 indexing with metadata-only unsupported formats                                                                                                 |
| Multimodal attachments                                               | Owner-scoped image, audio, video and document uploads; validated signatures and bounded provider parts                                                      |
| Image understanding                                                  | Gemini image input through the verified provider; bounded to two image parts per request                                                                    |
| Voice input and transcription                                        | Explicit microphone recording, owner-only audio storage and Gemini transcription; editable transcript before send                                           |
| Browser visual analysis                                              | Screenshot capture, owner-only attachment storage and Gemini observations; no direct file edits                                                             |
| Image generation and editing                                         | Real provider output through durable jobs; provenance, versions and an owner-only media library                                                             |
| Creative Studio                                                      | Owner-only projects, brand kits, layered composition editor, immutable versions and server-verified PNG/JPEG exports                                        |
| Video Studio                                                         | Owner-only video projects, timeline editing, motion/transitions, media import, audio mixing, version restore and browser-recorded WebM/MP4 exports          |
| 3D Studio                                                            | Owner-only procedural scenes, restricted script compilation, WebGL preview, keyframes, interactions, model import and GLB/glTF/OBJ/JSON exports             |
| Voice output                                                         | Browser/OS SpeechSynthesis only; no server speech model or fabricated audio file                                                                            |
| CARAVAN                                                              | Admin-gated route and API client; no database access; live CARAVAN check not performed                                                                      |
| Waterflow                                                            | In-process typed event bus implemented and tested; durable transport is later                                                                               |
| SKILLFORGE                                                           | Owner-only skill manifests, gap discovery, validation, exact approvals, bounded runtime and audit history                                                   |
| VIGIL                                                                | Owner security console: evidence observation, deterministic detections, incidents, permission inventory, dependency audit, governed responses and retention |

The current release candidate is **`1.0.0-rc.1`**. Prompt 40 is the system-wide release gate: it
does not add a new feature surface, it audits boundaries, permissions, approvals, migrations,
responsive behaviour, provider truthfulness and the verification pipeline end to end.

The gate evidence, scorecard and production checklist are in
[`docs/release-readiness.md`](docs/release-readiness.md).

Nothing in the interface claims a capability that is not present. Where something is not connected,
the interface says so. Without `GEMINI_API_KEY`, chat explains the missing configuration and refuses
to store an unanswered prompt; it does not fabricate a reply or a connection.

## Requirements

- Node.js 24 (see `.node-version`). Node 24 is required by the `isolated-vm` 3D script sandbox;
  `node:sqlite` requires 22.5 or newer.
- npm 10 or newer.

## Quick start

```bash
npm install
cp .env.example .env.local   # optional for local work
npm run dev                  # http://localhost:3000 → redirects to /chat
```

Production-style run:

```bash
SESSION_SECRET="$(openssl rand -base64 48)" APP_URL="https://your.host" npm run build
SESSION_SECRET="…" APP_URL="https://your.host" \
A_E_OWNER_PASSPHRASE_HASH="…" npm run start
```

Generate the passphrase hash with `node scripts/hash-passphrase.mjs`. Production refuses to sign
sessions without `SESSION_SECRET`, and `npm run check:env` reports missing owner/admin credentials.

## Commands

| Command                           | Purpose                                                    |
| --------------------------------- | ---------------------------------------------------------- |
| `npm run dev`                     | Development server with hot reload                         |
| `npm run build`                   | Production build                                           |
| `npm run start`                   | Serve the production build                                 |
| `npm run lint`                    | ESLint 9 flat config with type-aware rules                 |
| `npm run typecheck`               | `tsc --noEmit` in strict mode                              |
| `npm run test`                    | Vitest unit and component tests                            |
| `npm run test:e2e`                | Playwright across iPhone XR, Android, iPad and desktop     |
| `npm run format` / `format:check` | Prettier                                                   |
| `npm run check:env`               | Configuration preflight; prints names, never values        |
| `npm run verify`                  | Lint, types, unit tests and production build in sequence   |
| `npm run verify:release`          | Full release gate: verify, Playwright and dependency audit |

Playwright needs Chromium and a build first: `npx playwright install chromium && npm run build &&
npm run test:e2e`. The browser suite signs in with the test-only passphrases declared in
`playwright.config.ts`, uses an in-memory database and raises the login rate limit so parallel
projects do not throttle each other.

## Stack

Next.js 15 (App Router) with React 19 and TypeScript in strict mode; Tailwind CSS v4 for its reset
around a hand-written token system; Zod for environment and input validation; `node:sqlite` for
durable storage; Vitest and Testing Library for unit and component tests; Playwright for viewport,
authentication and API tests. No third-party database driver, no state management library, no
component kit. 3D Studio adds Three.js for browser WebGL and `isolated-vm` for procedural script
isolation.

Rationale is recorded in [`docs/adr/0001-technology-stack.md`](docs/adr/0001-technology-stack.md).

## Structure

```
src/
├─ app/                    Routes, layouts, API handlers, global styles
│  ├─ (app)/               Shell: chat, chat/[id], integrations, history, settings, caravan,
│  │                       media and owner consoles
│  └─ api/                 health, session, auth/*, conversations/*, intelligence/*,
│                          memory/*, documents/*, plans/*, development/*, google-drive/*,
│                          multimodal/*, media/*, capabilities, caravan/status
├─ components/             Shell navigation, chat surface, settings controls, UI primitives,
│                          Creative/Video/3D studios
├─ design/                 Design tokens and component styles
├─ lib/
│  ├─ db/                  SQLite connection, immutable migrations, checksums
│  ├─ identity/            Passphrase credentials, session registry, cookies, page auth
│  ├─ client/              Typed API client, SSE consumer, pending-message handoff
│  ├─ modules/             Capability modules with explicit contracts
│  │  ├─ intelligence/     Provider contract, Gemini adapter, chat orchestration,
│  │  │                     context builder, concurrency and rate limits
│  │  ├─ capabilities/     Honest capability registry with test evidence
│  │  ├─ conversation/     Repository contract plus SQLite implementation
│  │  ├─ memory/           Durable memory, extraction, retrieval and revisions
│  │  ├─ planning/         Request understanding, plan validation, approvals, execution gate
│  │  ├─ development/      Workspaces, files, revisions, commands, adapters, isolated previews
│  │  ├─ documents/        Local text extraction, chunking and document index
│  │  ├─ google-drive/     OAuth, encrypted tokens, verification and metadata
│  │  ├─ knowledge/        Unified owner-scoped knowledge search and source registry
│  │  ├─ multimodal/       Image generation/editing orchestration, versions and media queries
│  │  ├─ email-intelligence/ Read-only Gmail discovery, evidence, confidence and integration mapping
│  │  ├─ research/         Research planning, discovery, safe retrieval, evidence, monitors, reports
│  │  ├─ business-execution/ Approval-gated action plans, durable runs, verification and compensation
│  │  ├─ business-intelligence/ Owner-scoped markets, competitors, opportunities, growth and reports
│  │  ├─ studio/           Creative Studio projects, compositions, versions and exports
│  │  ├─ video/            Video Studio timelines, narration, derived media and exports
│  │  ├─ three/            Procedural DSL, isolated-vm compiler, scene schema, versions and exports
│  │  ├─ tools/            Tool contract, registry, system.status tool
│  │  ├─ integrations/     Integration catalog
│  │  ├─ caravan/          CARAVAN HTTP client (the only channel)
│  │  └─ waterflow/        Typed inter-module event bus
│  └─ platform/            Environment, logging, errors, results, HTTP, SSE,
│                          rate limiting
└─ middleware.ts           Nonce-based CSP and request correlation
```

Architecture and boundaries: [`docs/architecture.md`](docs/architecture.md).
Data, authentication and the conversation API: [`docs/data-and-auth.md`](docs/data-and-auth.md).
Memory, knowledge search and the Google Drive foundation: [`docs/memory-and-drive.md`](docs/memory-and-drive.md).
Operational Drive, Docs, Sheets, Slides and Forms integration: [`docs/google-workspace.md`](docs/google-workspace.md).
Gmail, Calendar, Tasks, Contacts, approvals and briefings: [`docs/google-personal.md`](docs/google-personal.md).
Google Cloud, Firebase, IAM/billing reads and approved Cloud mutations: [`docs/google-cloud.md`](docs/google-cloud.md).
YouTube, GA4, Search Console, Ads, Maps, reports and approved digital mutations: [`docs/google-digital.md`](docs/google-digital.md).
Skill manifests, gap discovery, controlled creation, validation, approvals and bounded execution: [`docs/skillforge.md`](docs/skillforge.md).
Security evidence, detections, incidents, permission inventory, dependency audit, governed responses and retention: [`docs/vigil.md`](docs/vigil.md).
Image generation, versions, media library, voice playback and multimodal privacy: [`docs/multimodal.md`](docs/multimodal.md).
Procedural 3D scenes, WebGL rendering, animation, interactions, imports and exports: [`docs/three-studio.md`](docs/three-studio.md).

Contextual retrieval, temporal reasoning, conflict detection, entities, relationships and optional Gemini embeddings: [`docs/knowledge-intelligence.md`](docs/knowledge-intelligence.md).
Research planning, evidence and reports: [`docs/research.md`](docs/research.md).
Business intelligence, evidence rules, growth plans and reports: [`docs/business-intelligence.md`](docs/business-intelligence.md).

Business operations, departments, workflows, KPIs and approval boundaries: [`docs/business-operations.md`](docs/business-operations.md).
Enterprise finance, ledger integrity, invoicing, budgets, forecasts, recurring costs and revenue intelligence: [`docs/financial-operations.md`](docs/financial-operations.md).

Approval-gated business execution, verified outcomes, retries, compensation and audit evidence: [`docs/business-execution.md`](docs/business-execution.md).

Growth campaigns, audiences, consent, attribution, experiments and measured outcomes: [`docs/growth-operations.md`](docs/growth-operations.md).
Verified GA4 and Search Console ingestion, source verification, deduplication and provider analytics: [`docs/growth-integrations.md`](docs/growth-integrations.md).
Email intelligence, account discovery, consent and retention: [`docs/email-intelligence.md`](docs/email-intelligence.md).
Planning, approvals and the execution boundary: [`docs/planning.md`](docs/planning.md).
Development workspaces, file policy, commands and adapters: [`docs/development.md`](docs/development.md).
Security posture: [`docs/security.md`](docs/security.md).
Configuration: [`docs/environment.md`](docs/environment.md).
Operations, owner setup, backup/restore, runbook and troubleshooting: [`docs/operations.md`](docs/operations.md).
Provider setup and honest integration states: [`docs/providers.md`](docs/providers.md).
Encrypted credential import, provider activation and environment precedence: [`docs/credentials.md`](docs/credentials.md).
Responsive behaviour and tested viewports: [`docs/responsive.md`](docs/responsive.md).

## Configuration

Copy `.env.example` to `.env.local`. Only server-side variables hold secrets. `SESSION_SECRET` is
required in production; development falls back to an ephemeral key and logs a warning. Set
`A_E_OWNER_PASSPHRASE_HASH` (and optionally `A_E_ADMIN_PASSPHRASE_HASH`) to enable sign-in; hashes
are generated with `node scripts/hash-passphrase.mjs`. `A_E_DATABASE_PATH` defaults to
`.data/a-e.db`. Gemini is the only configured provider and no fallback provider exists by design.
Set `GEMINI_API_KEY`, then use Settings → Intelligence → Verify connection. The verification is a
bounded live request; until it succeeds, status stays `configured_unverified` and chat is disabled.
Model, timeouts, context budget, concurrency and request rate are configurable in `.env.example`.
Memory retrieval, document limits, attachment retention and planning bounds are configurable there too. Planning requires
verified Gemini; without it the API reports a blocked planning state instead of inventing a plan.
Google Drive is optional and remains honestly `unconfigured` until OAuth credentials and an
encryption key are supplied. Gmail, Calendar, Tasks and Contacts use the same Google OAuth
connection but request their own scopes; enable the Gmail, Calendar, Tasks and People APIs in the
Google Cloud project. A service is not verified until a real provider call succeeds. Research is internal-only by default. External web research requires
`A_E_SEARCH_PROVIDER=tavily` and `TAVILY_API_KEY`; until a live provider verification succeeds the
status stays `configured_unverified` and hybrid runs are blocked rather than silently degraded.

## Design

Deep black and charcoal surfaces, restrained silver light, hairline borders, generous space and
motion that respects `prefers-reduced-motion`. Tokens live in `src/design/tokens.css`; component
styles in `src/design/components.css`. Orbitron carries the wordmark, Oxanium the interface voice
and Inter the message text; all three are self-hosted with OFL licences in `src/assets/fonts`.
`/settings/typography` is a live specimen. The iPhone XR viewport (414 × 896) is the primary design
baseline, with tablet and desktop layouts derived from the same tokens.
