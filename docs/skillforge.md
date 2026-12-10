# SKILLFORGE

SKILLFORGE is A E's controlled capability-development boundary. It turns a verified gap in the
capability registry into a versioned skill manifest, then requires validation, exact owner approval
and a bounded runtime before the skill can execute. A manifest is a proposal. It is never evidence
that a capability exists.

## What a skill is

A skill is an owner-scoped, versioned manifest with:

- a stable id (`skill.*`) and a human name;
- a category and one of nine declared types;
- explicit permissions and required capabilities or integrations;
- a bounded JSON input schema and output schema;
- instructions or deterministic workflow steps;
- provenance: owner-authored, generated, or researched;
- an execution contract: timeout, retries, input/output character caps and hourly run cap.

Every edit to an active or awaiting-approval skill creates a new draft version. Validation and
approval never carry across versions. The previous active version stays active until a new version
is explicitly activated.

## Lifecycle

```
draft -> researching -> draft
draft -> validating -> failed | draft_only | awaiting_approval
awaiting_approval -> active
active -> suspended
active -> deprecated (when another version activates)
```

- `draft_only` means the manifest is structurally valid, but its type or permissions cannot be
  enforced by the current bounded runtime. It can never activate.
- `failed` means structural, capability, dependency or static-analysis errors were found.
- `awaiting_approval` means validation passed and the version is executable, but no owner approval
  exists yet.
- `active` means a passed validation and an exact-payload activation approval were consumed.
- Validation expires after `A_E_SKILLFORGE_VALIDATION_TTL_DAYS`. Expired evidence blocks activation,
  rollback and execution. Revalidation is explicit.
- Activation is accepted only from `awaiting_approval`. A suspended, deprecated or otherwise
  superseded version must be validated again before a fresh activation approval.
- Rollback is accepted only for a version that was previously active and still has current,
  executable validation.
- A permission or manifest change creates a new version or resets the draft validation. An old
  approval cannot activate a superseded version.

## Controlled types

Executable through the bounded runtime:

- `instruction` — provider-generated text under a fixed system boundary.
- `document` — provider-generated Markdown text.
- `research` — creates and runs a Research project, then returns its cited report.
- `data_transform` — deterministic input selection or templating.
- `workflow` — deterministic template, static and select steps.

Draft-only:

- `api_adapter`, `integration`, `development_workflow`, `code`.

Draft-only skills can be designed and versioned but cannot activate. A E does not execute generated
code inside the application process. There is no isolated runtime for generated code; draft-only
skills stay inert and cannot be activated.

## Runtime boundary

`executeSkillManifest` is the only execution path. It:

- rejects draft-only types;
- gives deterministic types no provider or network access;
- gives provider-backed types a fixed system instruction that treats input as untrusted data;
- gives research types only the existing Research service;
- truncates output and validates it against the declared output schema;
- records the run, evidence and failure code.

Skills never receive provider credentials, environment variables, filesystem handles or direct
network access. The planning execution gateway can route a task whose capability id starts with
`skill.` to the active skill runtime, but only after the normal task approval gate.

## Permissions

Only `read_only_research` is executable today because it maps to an existing enforced boundary.
Every other declared permission makes a version draft-only. This is deliberate: declaring a
permission does not grant it.

## Research gate

A draft can start a Research project. The project is created in `researching` state; this does not
mean research completed. Importing a completed report attaches its sources, report Markdown,
limitations and assumptions to the draft and records the evidence. Research is optional: a skill can
be authored and validated without it. It is required only when the design depends on current
external documentation.

## Gap detection

`POST /api/skillforge/gaps` compares the request with the live capability registry. The result
distinguishes:

- `runnable` — a registered capability is operational;
- `configured_unverified` — configured but not proven by a live check;
- `unconfigured` — no credentials or configuration;
- `blocked` — registered but currently unavailable;
- `partial` — several required capabilities, at least one missing;
- `missing` — no matching registered capability.

`canBridgeWithSkill` is true only when the remaining gap is logic that a bounded skill could encode
and no provider/configuration blocker remains. Gap detection is deterministic keyword matching. It
is not proof that a capability is impossible.

## API

All routes require the owner session. Writes require same-origin requests and are rate limited.

| Method | Route                                 | Purpose                                     |
| ------ | ------------------------------------- | ------------------------------------------- |
| GET    | `/api/skillforge/status`              | Storage, provider, counts and limitations   |
| GET    | `/api/skillforge/skills`              | List/search/filter skills                   |
| POST   | `/api/skillforge/skills`              | Install a draft manifest                    |
| GET    | `/api/skillforge/skills/:id`          | Detail, versions, runs, events, research    |
| PATCH  | `/api/skillforge/skills/:id`          | Save a new draft revision                   |
| POST   | `/api/skillforge/skills/:id/validate` | Run structural/static/contract validation   |
| POST   | `/api/skillforge/skills/:id/research` | Start or import research evidence           |
| POST   | `/api/skillforge/skills/:id/jobs`     | Queue activation, rollback, run or suspend  |
| GET    | `/api/skillforge/gaps`                | Recent gap reports                          |
| POST   | `/api/skillforge/gaps`                | Analyse a request against the live registry |
| POST   | `/api/skillforge/draft`               | Generate an untrusted manifest proposal     |

## Jobs and approvals

- `skillforge.skill.activate` requires exact approval for `{skillId, version, validationHash}`.
- `skillforge.skill.rollback` requires exact approval for `{skillId, version, reason}`.
- `skillforge.skill.run` requires exact approval for `{skillId, version?, input}`.
- `skillforge.skill.suspend` is immediate owner action, not a job.

Activation and rollback jobs have zero retries. A run job has zero retries because provider output
cannot be assumed idempotent. The handler rechecks the validation hash immediately before activation,
and the service rechecks lifecycle state, activation eligibility and validation expiry.

## Honest readiness

The status surface distinguishes storage readiness, provider readiness and skill counts. A skill can
be `active` while Gemini is unconfigured; it is then not runnable for provider-backed types. The UI
does not claim the skill executed or the provider connected. Active skills appear in the capability
registry with `configured_unverified` or `unavailable` status when their health is degraded.
