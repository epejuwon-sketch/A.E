# Durable jobs, scheduling and notifications

Prompt 17 adds a durable, owner-scoped background-job system. It is deliberately
not a separate service: jobs, schedules, notifications and the Waterflow outbox
use A E's existing SQLite store (`src/lib/db`) and the existing Waterflow bus.

## Boundaries

| Boundary                    | Location                                                                 | Responsibility                                                                       |
| --------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Job contracts and lifecycle | `src/lib/modules/jobs/types.ts`                                          | Statuses, priorities, records, handler and repository interfaces.                    |
| Job persistence             | `src/lib/modules/jobs/repository.ts`                                     | Atomic claims, leases, dependencies, runs, events, idempotency and owner filters.    |
| Job execution               | `src/lib/modules/jobs/service.ts`                                        | Validation, approval, retries, timeout, dead-lettering, schedules and notifications. |
| Job registry                | `src/lib/modules/jobs/registry.ts`                                       | Executable job types and explicitly contract-only types.                             |
| Handlers                    | `src/lib/modules/jobs/handlers.ts`                                       | Reminder delivery, daily briefing placeholder, retention and health checks.          |
| Schedule maths              | `src/lib/modules/jobs/schedule.ts`                                       | IANA time zones, DST gaps/overlaps, missed-run policies.                             |
| Natural-language schedules  | `src/lib/modules/jobs/intent.ts`                                         | Rules-based interpretation; always requires explicit confirmation.                   |
| Notifications               | `src/lib/modules/notifications/`                                         | Durable inbox, preferences, browser/email delivery contracts and retention.          |
| Durable Waterflow           | `src/lib/modules/waterflow/outbox.ts`                                    | Outbox persistence, redaction, retry and dead-lettering.                             |
| Runtime                     | `src/lib/modules/jobs/runtime.ts`                                        | Serial worker loop and truthful runtime status.                                      |
| API                         | `src/app/api/jobs`, `src/app/api/schedules`, `src/app/api/notifications` | Owner-session routes, origin checks and manual ticks.                                |
| UI                          | `src/app/(app)/jobs`, `src/components/jobs`                              | Job Centre, schedule manager, notification centre and settings.                      |

## Lifecycle

```
queued → running → completed
   │        │
   │        ├→ retry_waiting → running
   │        ├→ failed
   │        └→ cancelled
   ├→ awaiting_approval → queued
   ├→ blocked (failed dependency)
   ├→ expired
   └→ cancelled
```

Claiming is transactional: only one worker can move a queued/retry row to running.
A lease (`lease_expires_at`) allows recovery of interrupted work. Retries use bounded
exponential backoff. Dependencies are stored in `job_dependencies` and a job is not
claimed until every dependency is completed.

Consequential job types declare an approval policy. The service persists an approval
hash and will not execute the job until the owner explicitly approves it. Validation
rejects malformed payloads, unknown job types and contract-only types such as
`document.generate`.

## Scheduling

Supported kinds: `once`, `interval`, `daily`, `weekly`, `monthly`. The owner's IANA
time zone is used, not a device model name. Missed-run policies:

- `run_once` — one catch-up run, then continue from the future.
- `skip` — advance to the next future occurrence without a run.
- `pause` — pause the schedule and surface a missed-run notification.

All schedule creation from natural language requires explicit confirmation. The
interpreter never saves a schedule on its own and never invents a missing time.

## Notifications

Notifications are durable rows with category, priority, read/archive timestamps,
related job/schedule IDs and a dedupe key. In-app delivery is durable. Browser
delivery stays pending until the client acknowledges that it displayed the
notification. The email adapter contract exists but is unavailable because no
provider is configured.

## Runtime

`src/app/layout.tsx` starts the runtime on the first server request (and not during
`next build`). This avoids Next.js compiling the worker for the edge runtime. The
runtime is a singleton guarded by `globalThis` and is disabled by
`A_E_JOBS_WORKER=off`. The Job Centre exposes a manual tick at
`POST /api/jobs/tick`, which is also how automated tests exercise scheduling.

This is honest single-process scheduling. It does not claim multi-instance
coordination beyond SQLite's transactional claims. Production deployment should
run one app instance or a dedicated worker process; clustered deployments need a
future worker deployment decision.

## Security

- Every job, schedule, notification and outbox query filters by `owner_id`.
- Routes require a member session, same-origin writes and rate limits or bounded rows.
- Admin-only surface remains CARAVAN; jobs do not bypass that boundary.
- Payloads are redacted before Waterflow persistence (credential-shaped keys and values).
- No email provider, scheduler model or worker state is reported as connected unless
  the runtime state proves it.

## Verification

```bash
npx vitest run tests/unit/job-schedule.test.ts tests/unit/job-service.test.ts \
  tests/unit/notification-service.test.ts tests/unit/waterflow-outbox.test.ts
npm run build
npx playwright test tests/e2e/jobs.spec.ts
```

## Google Workspace jobs

Prompt 18 adds operational Google Workspace job types alongside the existing
scheduling and notification jobs:

| Job type                  | Approval | Retries | Purpose                                        |
| ------------------------- | -------- | ------- | ---------------------------------------------- |
| `google.drive.search`     | none     | 1       | Bounded owner Drive search                     |
| `google.drive.upload`     | required | 1       | Approved file upload                           |
| `google.drive.organise`   | required | 0       | Folder, rename, move, share, trash/restore     |
| `google.docs.create`      | required | 1       | Create and verify a Doc                        |
| `google.docs.update`      | required | 0       | Append/replace/format/list/table               |
| `google.sheets.read`      | none     | 1       | Metadata, values, formulas or analysis         |
| `google.sheets.update`    | required | 0       | Create, write, append, worksheet, format, sort |
| `google.slides.create`    | required | 1       | Create and verify a presentation               |
| `google.slides.update`    | required | 0       | Add/edit slides and elements                   |
| `google.forms.create`     | required | 1       | Create and verify a form                       |
| `google.forms.update`     | required | 0       | Update info/questions or delete items          |
| `google.forms.responses`  | none     | 1       | Retrieve or summarise responses                |
| `google.workspace.verify` | none     | 1       | Real provider verification                     |

Mutating jobs are never auto-approved by the API route. The approval hash covers the
exact payload. Creation jobs use an `appProperties.aeOperationKey` marker for safe
retries; non-idempotent updates deliberately have zero retries. See
[`docs/google-workspace.md`](google-workspace.md).
