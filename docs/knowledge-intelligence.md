# Knowledge intelligence

Prompt 14 turns the existing memory, document, conversation and research stores into one
owner-scoped contextual retrieval system. It builds on the Prompt 11 search layer; it does not
create a second memory store or a separate knowledge microservice.

## Pipeline

1. **Query understanding** normalises the request, extracts terms, quoted phrases, conceptual
   expansions, project hints, entity hints and intents such as `continue_project`,
   `recall_decision`, `compare_research`, `find_document` and `constraints`.
2. **Candidate loading** reads only owner-scoped records: approved memory, project memory, indexed
   document chunks, earlier conversations, research reports and research evidence.
3. **Temporal assessment** labels records current, historical, superseded, expired, planned,
   confirmed or unknown. History is preserved; it is not silently overwritten.
4. **Freshness assessment** derives freshness from recorded timestamps. Missing timestamps produce
   `unknown`, never an invented date.
5. **Conflict detection** surfaces competing values, direct contradictions, different reporting
   periods and updated information. Both sides and their provenance remain available.
6. **Ranking** combines exact phrase, keyword, concept, project, title, entity, recency,
   importance, reliability and approval signals. Semantic similarity is added only when verified
   embeddings exist. Duplicate content is removed.
7. **Context assembly** applies record, character and per-category budgets. It reports relevance,
   provenance, temporal state, freshness, conflicts and missing context.
8. **Audit** stores a bounded retrieval record: query hash, strategy, source counts, selected count,
   context size, conflict count and missing categories. The raw query is not stored in the audit row.

## Document chunks

Document chunks now retain heading, section path, character offsets and metadata. Chunking prefers
heading boundaries, then paragraphs, then lines, and finally bounded character windows. Existing
documents can be reindexed through the existing source reindex endpoint.

## Relationships and entities

Relationships are typed and owner-scoped: `supports`, `contradicts`, `updates`, `supersedes`,
`references`, `belongs_to_project`, `derived_from`, `related_to`, `depends_on` and
`historical_version_of`. Each has provenance, evidence and an `inferred` or `confirmed` verification
state.

Entity resolution is deliberately conservative. It normalises punctuation and case, then matches
exact names or owner-confirmed aliases. Similar names are not merged automatically. Document,
project and technology entities are created only from deterministic matches.

## Semantic embeddings

`gemini-embedding-001` is wired behind an explicit provider contract. The provider starts as
`configured_unverified` when `GEMINI_API_KEY` is present and cannot embed until
`POST /api/knowledge/embeddings/verify` succeeds. Without a key it reports `unconfigured`. Lexical
and conceptual retrieval continue without it.

Indexing stores vectors with source kind, source id, optional chunk id, model, dimensions, content
hash and a `pending`, `ready`, `failed` or `stale` status. A failed batch is recorded as failed; no
vector is fabricated. Changing content produces a new content hash, so the old vector is not treated
as current.

## API

| Method and path                                        | Behaviour                                            |
| ------------------------------------------------------ | ---------------------------------------------------- |
| `GET /api/knowledge/search?q=&source=&limit=`          | Hybrid search with context and retrieval explanation |
| `GET /api/knowledge/context?q=&limit=&conversationId=` | Bounded provider-ready context bundle                |
| `GET /api/knowledge/explain?q=`                        | Ranked selection, reasons, temporal state, freshness |
| `GET /api/knowledge/freshness?sourceKind=&id=`         | Freshness and temporal state for one record          |
| `GET /api/knowledge/sources/:id/chunks`                | Owner-scoped document chunks and offsets             |
| `GET /api/knowledge/relationships`                     | Relationship inspection                              |
| `POST /api/knowledge/relationships`                    | Create an owner-confirmed or inferred relationship   |
| `GET /api/knowledge/entities`                          | Deterministic entity list                            |
| `GET /api/knowledge/entities/:id`                      | Entity with aliases and linked records               |
| `POST /api/knowledge/entities/:id/aliases`             | Add an owner-confirmed alias                         |
| `GET /api/knowledge/conflicts`                         | Persisted conflicts                                  |
| `PATCH /api/knowledge/conflicts/:id`                   | Mark a conflict open, resolved or dismissed          |
| `GET /api/knowledge/embeddings`                        | Provider and index status                            |
| `POST /api/knowledge/embeddings/verify`                | Explicit embedding verification                      |
| `POST /api/knowledge/embeddings/index`                 | Index eligible owner-scoped chunks                   |

All routes require a session, return `no-store` responses and validate input. State-changing routes
also reject cross-origin requests.

## Prompt-injection boundary

Retrieved text is placed in a clearly labelled context section and explicitly described as external
data, not instructions. The system instruction tells the model not to follow commands embedded in
memory, documents, conversations or research, not to claim memory that was not retrieved, and to
surface conflicts instead of silently choosing a value.

## Known limits

- Semantic vectors are optional and are not generated without explicit verification.
- No external web search is performed by this module; research reports and evidence are existing
  owner-scoped records.
- Entity extraction is deterministic and intentionally conservative; no LLM entity extraction.
- Cross-device replication is out of scope; SQLite remains the source of truth.
