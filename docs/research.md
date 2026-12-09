# Research and evidence

A E turns a research objective into bounded questions, searches approved internal knowledge,
retrieves external sources only through a configured and verified provider, extracts short evidence
excerpts, compares claims, records conflicts and writes a cited report. The report is generated from
recorded evidence; the model does not write the report from memory.

## Honest state

External search is disabled by default. `A_E_SEARCH_PROVIDER=none` reports `unconfigured`; it never
substitutes another provider, invents results or marks itself connected. Setting
`A_E_SEARCH_PROVIDER=tavily` and `TAVILY_API_KEY` reports `configured_unverified` until one bounded
live search succeeds. A failure moves the provider to `degraded` and stops external retrieval for
that run.

Internal knowledge research works without any external credential. It searches owner-scoped
memory, projects, indexed documents, Drive text and earlier conversations through the existing
knowledge service. Internal material is labelled as internal; it is not independent external
evidence.

A run with no evidence completes as `needs_review` when internal mode was requested, or `blocked`
when external-only evidence was required and no provider was available. In both cases the report
states that no evidence was retrieved. No citation is fabricated.

## Lifecycle

1. `create` validates the objective, classifies the research type, detects geography and time scope,
   chooses `internal` or `hybrid` mode and records a plan with questions. Creating a plan does not
   start research.
2. `update` lets the owner edit the objective, title, scope and questions while the run is still a
   draft or plan.
3. `start` or `run` moves the plan to `running` and records every stage in `research_events`.
4. Internal search queries the knowledge service for each question. External search, when enabled,
   performs bounded queries, validates every result URL and retrieves readable pages through a
   private-address-blocking fetcher.
5. Extraction retains short exact sentences with provenance. Pages containing instruction-like text
   are rejected and are not used as evidence.
6. Comparison marks findings `corroborated`, `single_source`, `conflicting` or `insufficient`.
   Independent sources require different registrable domains; repeated claims on one domain are not
   corroboration. Conflicting figures or polarity are preserved on both sides.
7. Report generation orders sources, assigns `[S1]`-style citations from evidence, includes
   limitations and writes an evidence appendix. Citation validation rejects references that do not
   map to a recorded source.
8. `refresh` and `continue` create a linked child investigation. The parent report and citations are
   never overwritten.
9. `cancel`, `archive` and soft `delete` are explicit owner actions. Running work can be cancelled;
   completed reports remain readable.

## Boundaries

| Boundary            | Location                              | Responsibility                                                       |
| ------------------- | ------------------------------------- | -------------------------------------------------------------------- |
| API                 | `src/app/api/research`                | Session, same-origin checks, Zod input validation, JSON contracts    |
| Service             | `src/lib/modules/research/service.ts` | Lifecycle orchestration, progress, owner isolation, report assembly  |
| Planning            | `classification.ts`                   | Type, scope, mode, question decomposition and clarification          |
| Search provider     | `providers/`                          | `SearchProvider` contract, `none` and Tavily adapters, honest status |
| Safe retrieval      | `fetch.ts`                            | URL validation, DNS/IP checks, redirect revalidation, size bounds    |
| Extraction          | `extract.ts`                          | Readable text, metadata, source assessment, evidence, comparison     |
| Report              | `report.ts`                           | Deterministic Markdown, citations, conflicts, limitations            |
| Storage             | `sqlite-repository.ts`                | Owner-scoped SQLite records and progress summaries                   |
| Internal knowledge  | `knowledge/`                          | Approved memory, projects, documents, Drive text and conversations   |
| Inter-module events | `waterflow/events.ts`                 | Research lifecycle topics and progress payloads                      |

The frontend imports only plain data and the typed API client. It never imports the repository or a
provider credential.

## API

All endpoints require an owner session. Mutating requests also require a same-origin request.

| Method | Path                                        | Purpose                                      |
| ------ | ------------------------------------------- | -------------------------------------------- |
| GET    | `/api/research`                             | List owner investigations                    |
| POST   | `/api/research`                             | Create a plan                                |
| GET    | `/api/research/[id]`                        | Full detail: plan, sources, evidence, report |
| PATCH  | `/api/research/[id]`                        | Edit plan or questions                       |
| DELETE | `/api/research/[id]`                        | Soft-delete                                  |
| POST   | `/api/research/[id]/start`                  | Start in the background (202)                |
| POST   | `/api/research/[id]/cancel`                 | Request cancellation                         |
| POST   | `/api/research/[id]/refresh`                | Create and start a linked refresh            |
| POST   | `/api/research/[id]/continue`               | Create a linked continuation                 |
| POST   | `/api/research/[id]/archive`                | Archive                                      |
| GET    | `/api/research/[id]/sources`                | Source records                               |
| GET    | `/api/research/[id]/sources/[sourceId]`     | One source                                   |
| GET    | `/api/research/[id]/evidence`               | Evidence, findings and citations             |
| GET    | `/api/research/[id]/report`                 | Latest or selected report version            |
| GET    | `/api/research/[id]/events`                 | Progress and recorded events                 |
| GET    | `/api/research/[id]/export?format=markdown` | Markdown download                            |
| GET    | `/api/research/providers`                   | Provider status                              |
| POST   | `/api/research/providers/verify`            | One bounded live provider verification       |

Only Markdown export is implemented. PDF and DOCX return an honest `not_implemented` response.

## Security

- Provider keys are server-only and never returned by status endpoints.
- External URLs must be HTTP(S), use standard ports, contain no credentials and resolve only to
  public addresses. Every redirect target is revalidated.
- Retrieval uses manual redirects, bounded response bodies, bounded content and a fixed user agent.
- Page text is untrusted. Instruction-like content is rejected before extraction; retrieved pages
  cannot change A E's instructions or trigger actions.
- Research records are owner-scoped at the repository layer. Cross-owner reads return `null`.
- Waterflow progress payloads carry identifiers, counts and URLs, not full page text or excerpts.
- The report is deterministic and citation-checked; the model is not asked to invent quotes,
  statistics or sources.

Known limitation: DNS is checked before the request, but the fetch is not pinned to the resolved
address, so a hostile DNS server could rebind between the check and the request. A later hardening
pass should connect to the validated address while preserving TLS SNI. This is documented rather
than hidden.

## Configuration

See `docs/environment.md`. The minimum external-search configuration is:

```dotenv
A_E_SEARCH_PROVIDER=tavily
TAVILY_API_KEY=...
```

Leave both unset for internal-only research. Retrieval bounds, question limits, source limits,
stale-source age and the per-owner rate limit are configurable.

## Tests

```bash
npx vitest run tests/unit/research-planning.test.ts \
  tests/unit/research-source.test.ts \
  tests/unit/research-fetch.test.ts \
  tests/unit/research-report.test.ts \
  tests/unit/research-provider.test.ts \
  tests/unit/research-service.test.ts
npx playwright test tests/e2e/research.spec.ts
```
