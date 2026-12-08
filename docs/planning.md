# Planning, reasoning and approvals

Prompt 05 adds a durable planning layer between conversation and execution. A plan is a reviewed
proposal, not an action. Prompt 06 installs development execution adapters behind the same gate;
a plan approval still never executes a task by itself.

## Pipeline

1. **Understand.** `classifyRequest()` applies deterministic heuristics to decide whether the request
   is a simple question, a research or coding task, or a multi-step/external action that needs a plan.
   It extracts requirements, constraints, expected deliverables, suggested capabilities, missing
   information, risks and approval requirements. Short requests with unresolved pronouns or a missing
   message recipient ask a clarification question before planning.
2. **Retrieve bounded context.** Conversation turns, approved memory and local document excerpts are
   retrieved through their existing module contracts. Conflicting memory blocks planning and asks the
   owner to choose; the planner never silently picks one record. Context is character-bounded by
   `PLAN_CONTEXT_CHARS`.
3. **Check the provider honestly.** Planning needs verified Gemini. Unconfigured, unverified,
   degraded or unavailable providers return `provider_unconfigured`, `provider_unverified` or
   `provider_unavailable`. There is no fallback provider and no fabricated plan.
4. **Generate and validate.** Gemini receives a strict JSON-only instruction with the capability
   catalogue. `validateGeneratedPlan()` parses, bounds and schema-validates the response: known
   capability IDs, no duplicate keys, no cycles, no unknown dependencies, bounded task count, and no
   optional-only plan. Invalid output becomes `invalid_plan`; nothing is persisted.
5. **Persist atomically.** A plan, its tasks, dependencies and approvals are written in one SQLite
   transaction. Tasks whose capabilities are not runnable are marked `blocked` with an explanation.
6. **Request approval when needed.** High/critical risk, external actions, or explicit
   `approvalRequired` tasks create a plan approval and task-level approvals. Approvals are bound to a
   SHA-256 hash of the exact payload and expire after `PLAN_APPROVAL_TTL_MINUTES`.
7. **Gate execution.** `createExecutionGateway()` is a separate boundary. It requires an approved or
   ready plan, a ready task, a registered runnable capability, an installed adapter and, for
   approval-gated tasks, a fresh unconsumed approval whose payload hash still matches. Approval is
   consumed before the adapter runs. Completion is recorded only when the adapter reports
   `completed` and any configured verification passes.

## Status model

Plan statuses: `draft`, `validating`, `awaiting_approval`, `approved`, `ready`, `running`, `blocked`,
`completed`, `failed`, `cancelled`, `rejected`, `expired`.

Task statuses: `pending`, `ready`, `awaiting_approval`, `running`, `blocked`, `completed`, `failed`,
`cancelled`, `skipped`.

Transitions are explicit in `lifecycle.ts`. Illegal transitions return `409`. A completed, cancelled,
rejected or expired plan is terminal. A stale `running` task older than
`PLAN_TASK_INTERRUPTED_MINUTES` is reconciled to `failed` with `interrupted` on the next plan read.

## Approval rules

- A **plan approval** authorises the plan payload only. It does not execute any task.
- A **task approval** authorises one task action. Editing the task description invalidates its
  pending or approved task approval and any pending plan approval.
- Plan and task approvals are single-use. Execution consumes a task approval before calling an
  adapter, preventing replay.
- Rejection blocks the task. Rejecting or cancelling a plan invalidates all pending approvals and
  cancels tasks that have not started.
- The owner sees the approval state in the chat plan panel and in Settings → Planning and
  orchestration.

## API

All routes require an owner session, reject cross-site state changes, validate input with Zod and
return `no-store` JSON. Planning creation is rate limited.

| Method  | Route                                       | Purpose                                   |
| ------- | ------------------------------------------- | ----------------------------------------- |
| `GET`   | `/api/plans?conversationId=&status=&limit=` | List owner-scoped plan summaries          |
| `POST`  | `/api/plans`                                | Classify a request and create a plan      |
| `GET`   | `/api/plans/:id`                            | Read a plan with tasks, approvals, events |
| `POST`  | `/api/plans/:id/approve`                    | Approve the exact plan payload            |
| `POST`  | `/api/plans/:id/reject`                     | Reject a plan and invalidate approvals    |
| `POST`  | `/api/plans/:id/cancel`                     | Cancel a plan                             |
| `PATCH` | `/api/plans/:id/steps/:stepId`              | Edit or remove an optional task           |
| `POST`  | `/api/plans/:id/approvals/:approvalId`      | Approve or reject one task action         |

`POST /api/plans` returns `requiresPlan: false` for a simple request, a `clarification` when the
request is underspecified, or `planningBlocked` with an honest code when Gemini or storage cannot
support planning. A created plan returns `201`; a classification-only response returns `200`.

## Persistence

Migration version 4 adds `task_plans`, `task_steps`, `task_dependencies`, `task_approvals` and
`task_events`. Every table carries `owner_id`; repository reads filter by it. Foreign keys cascade
from a plan, and idempotency keys are unique per owner. Deleting a conversation sets a plan's
`conversation_id` to `NULL` rather than deleting the plan.

## Waterflow

Planning publishes `planning.request_received`, `planning.context_retrieved`, `planning.started`,
`planning.completed`, `planning.failed`, `plan.created`, `plan.validated`,
`plan.approval_requested`, `plan.approved`, `plan.rejected`, `plan.cancelled`, `task.created`,
`task.ready`, `task.blocked`, `task.cancelled`, `task.progress`, `task.started`, `task.completed` and
`task.failed`. The bus remains in-process; a durable transport is future work.

## Configuration

| Variable                        | Default | Meaning                                           |
| ------------------------------- | ------- | ------------------------------------------------- |
| `PLAN_MAX_TASKS`                | `12`    | Maximum tasks accepted from one generation (3–20) |
| `PLAN_CONTEXT_CHARS`            | `12000` | Character budget for retrieved planning context   |
| `PLAN_APPROVAL_TTL_MINUTES`     | `1440`  | Approval lifetime (15–10080 minutes)              |
| `PLAN_TASK_INTERRUPTED_MINUTES` | `15`    | Age before a stale running task is interrupted    |
| `A_E_PLAN_RATE_LIMIT`           | `12`    | Test-only planning requests per minute override   |

## Deliberately not implemented

No adapter is installed, so the production execution gateway always reports `NotImplemented` rather
than pretending a task ran. There is no autonomous scheduling, no background plan runner, no
SKILLFORGE capability authoring and no VIGIL enforcement in this prompt. Those build on this layer.
