# Architecture

A E is a single deployable Next.js application with strict internal boundaries. It is deliberately
not a microservice estate: one process, one build, clear modules, and a documented path to extract
work later when load or isolation actually demands it.

## Principles

1. **Honest state.** Every boundary reports `unconfigured`, `configured_unverified`, `connected` or
   `error`. `connected` requires a live verification; Prompt 01 ships none.
2. **Contracts before implementations.** Storage, providers, tools and integrations are interfaces.
   Placeholders implement the interface and return empty results with an explanatory status.
3. **One channel per external system.** CARAVAN is reachable only through its HTTP client. A E owns
   its own SQLite database through the built-in `node:sqlite` driver; it imports no third-party
   database driver and never opens CARAVAN's database.
4. **No silent fallback.** A provider that cannot serve a request produces an error, not a different
   provider.
5. **Server owns secrets.** The browser receives rendered HTML and public assets only.

## Boundaries

| Boundary                | Responsibility                                                   | Location                                                    | State                                       |
| ----------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------- |
| Frontend                | Rendering, navigation, input capture, local preferences          | `src/app/(app)`, `src/components`, `src/design`             | Implemented                                 |
| Backend / API           | Request handling, validation, authn/authz checks, JSON contracts | `src/app/api`, `src/middleware.ts`                          | Implemented                                 |
| Intelligence provider   | Model access behind a single interface                           | `src/lib/modules/intelligence`                              | Adapter only; unverified                    |
| Memory and persistence  | Conversations, messages, sessions, retention                     | `src/lib/db`, `src/lib/modules/conversation`, `memory`      | Conversations durable; memory contract only |
| Execution services      | Code execution, testing, previews                                | Planned modules                                             | Not implemented                             |
| Integrations            | Google Drive, OAuth, APIs, research, image, voice                | `src/lib/modules/integrations` catalog                      | Catalogued                                  |
| Security and governance | Sessions, roles, headers, audit-friendly logging                 | `src/lib/identity`, `src/lib/platform`, `src/middleware.ts` | Baseline implemented                        |
| Background jobs         | Scheduled work, notifications                                    | Waterflow events now; worker process later                  | Not implemented                             |
| Preview infrastructure  | Interactive previews of generated work                           | Future isolated runtime                                     | Not implemented                             |

The frontend never imports a module that holds credentials. Provider status is resolved on the
server and passed down as plain data (`ProviderStatus`).

## Module contracts

```
intelligence/  IntelligenceProvider { id, displayName, status(), generate() }
conversation/  ConversationRepository { describe(), list(), get(), create(), appendMessage(), rename(), setSaved(), remove() }
memory/        MemoryStore { describe(), recall(), remember() }
tools/         ToolDefinition<I,O> { name, risk, input, availability(), execute() } + ToolRegistry
caravan/       CaravanApiClient { status(), get(path, schema) }
waterflow/     WaterflowBus { publish(envelope), subscribe(topic, handler) }
```

`ToolRegistry.execute` validates input with the tool's Zod schema before execution and returns a
`Result`, never a thrown error. Tools declare `risk` (`read`, `write`, `external`) and
`requiresConfirmation` so a later execution engine can gate side effects without changing contracts.

### Intelligence resolution

`getDefaultProvider()` returns the single configured provider (`gemini`). There is no list of
fallbacks to walk. When `GEMINI_API_KEY` is absent the adapter reports `unconfigured`; when it is
present it reports `configured_unverified`. `generate()` rejects until Prompt 03 proves a live
round-trip. The composer lets the owner save a message, then states that no assistant reply is
generated until the connection is verified.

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
verification (signature plus registry) → Zod validation → owner-scoped append in a transaction →
`no-store` JSON with the stored message and updated summary. Assistant generation is absent by
design.

**Conversation read.** `GET /api/conversations/:id` → session → repository lookup scoped to the
session subject → `404` when absent or foreign.

**CARAVAN status.** `GET /api/caravan/status` → session read → `requireRole(admin)` → configuration
status from the HTTP client → `no-store` JSON. No database is contacted; none exists.

## CARAVAN separation

CARAVAN owns its repository, database, runtime and deployment. A E holds a base URL and a token and
speaks HTTP. The architecture test (`tests/unit/architecture.test.ts`) fails if a third-party
database driver is imported anywhere in `src/`, and A E's own storage layer is confined to
`src/lib/db` and the conversation repository. That keeps the separation structural rather than
aspirational.

## Deliberate non-goals for Prompts 01–02

Live Gemini calls, durable memory, OAuth flows, execution, previews, SKILLFORGE, VIGIL monitoring,
a durable Waterflow transport, CARAVAN funding data, payments and deployment automation. Their
boundaries exist; their implementations do not.
