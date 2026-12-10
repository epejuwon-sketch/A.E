# Business execution

A.E. can turn an authorised business objective into a bounded execution plan, run enabled
actions through the durable job queue, and verify the persisted outcome. The design treats
four states as different facts:

1. A plan is not an approval.
2. An approval is not an execution.
3. A queued or running job is not a completed outcome.
4. A provider or adapter response is not proof unless a read-back verifies it.

## Action catalog

Every action declares a capability id, required permission, risk, approval requirement,
whether it changes external state, whether retry is safe, whether compensation exists, its
input and output schemas, and a verification strategy. The catalog is in
`src/lib/modules/business-execution/catalog.ts`.

Initial actions include project creation, project task updates, CRM contact updates, SOP
creation, workflow creation, support ticket creation, report generation, research creation,
and business monitor creation. An action is only runnable when its capability is enabled for
the organisation and the owner still has its permission.

## Lifecycle

```
draft -> awaiting_approval -> approved -> queued -> running
                                                    |
                          +-------------------------+----------------------+
                          |                         |                      |
                     completed             verification_required   failed / partially_completed
                                                                           |
                                                                       cancelled
```

- `awaiting_approval` means at least one step needs an exact owner approval.
- `approved` means the plan may start; it does not mean anything ran.
- `queued` means a durable job was accepted. It may still fail or be cancelled.
- `running` means a worker claimed the execution.
- `completed` requires every step to complete and verify (or be explicitly not applicable).
- `verification_required` means the action may have changed state but the read-back failed.
- `partially_completed` means some steps completed and at least one failed.
- `failed` means no step completed and at least one failed.

## Approval binding

Approval-required steps create a planning plan and one task approval per step. The approval
hash binds the task title, description, capabilities, exact inputs, expected outputs and risk.
Changing any of those fields invalidates the approval. Approvals expire after 24 hours and
are consumed immediately before the action starts to prevent replay. The planning service
still owns the approval record; the execution service does not create a parallel approval
store.

## Verification

Each adapter runs an `execute` path and a separate `verify` path. Verification reads the
persisted result back through the owning service:

- Projects: the project and its planning tasks must exist.
- Project tasks: the planning task status must match the requested update.
- CRM contacts and interactions: the stored contact or interaction must match.
- SOPs, workflows, tickets and reports: the stored record must exist and match.
- Research: the research project must exist with the expected objective.
- Business monitors: the monitor must exist in the business-intelligence workspace.

If verification fails, the step becomes `verification_required` and the execution stops
short of `completed`. The UI shows the failed verification, not a success claim.

## Retry and recovery

- A step is retried only when the adapter marks the failure retryable, the action is declared
  retry-safe, and the attempt count is below the bounded maximum.
- A worker interruption while a step is `running` marks the step failed with
  `worker_interrupted`. It is not repeated automatically because the action may already have
  happened.
- A `verification_required` step can be re-verified without re-executing the action.
- Compensation is offered only when the adapter returns a verified compensation path. Otherwise
  the step is marked `manual_recovery` or `not_supported`.

## Durable jobs

`business.execution.run` is registered in the job registry and handled in
`src/lib/modules/jobs/handlers.ts`. The job payload contains only the execution id. The worker
reloads the owner-scoped execution, re-checks capability enablement and permission, validates
and consumes approvals, executes steps, verifies outcomes, and records attempts and events.
Job idempotency keys prevent duplicate queue entries.

## API

All routes require an owner session. Write routes also require same-origin requests and are
rate limited per owner.

| Method    | Route                                                     | Purpose                                                |
| --------- | --------------------------------------------------------- | ------------------------------------------------------ |
| GET       | `/api/business-execution/overview`                        | Organisations, executions, action availability, status |
| GET       | `/api/business-execution/capabilities`                    | Action catalog and per-organisation enablement         |
| GET/PATCH | `/api/business-execution/settings`                        | Read or change enabled actions                         |
| GET/POST  | `/api/business-execution/executions`                      | List or create an execution plan                       |
| GET       | `/api/business-execution/executions/[id]`                 | Execution detail with steps and approval plan          |
| POST      | `/api/business-execution/executions/[id]/start`           | Queue an approved execution                            |
| POST      | `/api/business-execution/executions/[id]/cancel`          | Cancel before or during execution                      |
| POST      | `/api/business-execution/executions/[id]/retry`           | Retry one safe failed step                             |
| POST      | `/api/business-execution/executions/[id]/compensate`      | Run a verified compensation path                       |
| GET       | `/api/business-execution/executions/[id]/evidence`        | Attempts, verifications and events                     |
| POST      | `/api/business-execution/approvals/[planId]/[approvalId]` | Approve or reject the exact action                     |

## Security and audit

- Execution records are scoped by owner and organisation; another owner receives not found.
- The execution service re-checks permissions at start and again before each step.
- A disabled capability cannot start, even if the plan was created earlier.
- Approval payloads are hashed and validated against the current planning task.
- Secrets and bearer tokens are redacted from stored failure details.
- Every significant transition is appended to the execution event log and published on
  Waterflow. VIGIL receives audit events for decisions, denials, failures and completions.
- CARAVAN is not accessed directly. Business execution uses A.E.'s own business services.

## Configuration

- `A_E_EXECUTION_RATE_LIMIT` optionally overrides the write-route rate limit (default 60 per
  minute per owner).
- `A_E_JOBS_WORKER=off` disables the durable job worker. The capability registry reports the
  execution capability as `configured_unverified` rather than operational when the worker is
  not running.

## UI

The Business Operations page includes a Business Execution workspace. It creates plans,
enables or disables actions, shows execution status, exposes approval decisions, starts and
cancels executions, displays step and verification evidence, and offers retry or compensation
only when the backend declares those paths available.

## Tests

`tests/unit/business-execution-service.test.ts` covers project execution with real
operations and planning records, disabled capabilities, approval gating and consumption,
approval invalidation, permission revocation, owner isolation, cancellation, verification
failure, bounded retry, compensation, and the refusal to compensate an unsupported step.
