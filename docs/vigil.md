# VIGIL

VIGIL is A E's owner security boundary. It observes evidence that other modules already recorded,
evaluates deterministic detection rules, raises anomalies and incidents, inventories permissions,
reports integration posture, audits dependencies and offers a small set of governed response
actions. It is not an external SIEM and it does not invent telemetry.

VIGIL lives in `src/lib/modules/vigil`, with the owner UI at `/vigil` and the owner-only API under
`/api/vigil`.

## What VIGIL observes

VIGIL merges two existing evidence sources:

| Source                      | Collection                                                            | Notes                                             |
| --------------------------- | --------------------------------------------------------------------- | ------------------------------------------------- |
| `account_events` audit rows | Owner account, login, session, approval and VIGIL event rows          | Owner-scoped; no native browser data              |
| Waterflow outbox rows       | Security-relevant job, development, preview, planning and task topics | Only topics with a security prefix are normalised |

Each normalised event carries a category, severity, actor, resource, outcome, correlation id,
summary and redacted evidence. VIGIL-owned events use `event_type = 'vigil.security.event'` and
put the actual event name in metadata. This separates VIGIL retention from native account audit
rows.

Native account events are **not** deleted by VIGIL retention. VIGIL only prunes rows that VIGIL
itself owns.

## Redaction

Evidence is recursively redacted before it is stored or returned:

- sensitive keys (password, passphrase, secret, token, API key, authorization, cookie, credential,
  private key, session id, client secret) become `[redacted]`;
- Google API keys, bearer values and `sk-` values embedded in text are replaced;
- whitespace is collapsed, strings are capped at 800 characters, arrays at 25 entries and nesting
  at five levels.

The UI receives redacted evidence only. Raw provider errors and job payloads are not exposed.

## Detection rules

Rules are explicit and deterministic. There are no fabricated detections and no machine-learning
claims.

| Rule         | Condition                                               | Default severity | Window | Threshold | Suppression |
| ------------ | ------------------------------------------------------- | ---------------- | ------ | --------- | ----------- |
| AUTH-001     | Failed owner authentication events                      | high             | 15 min | 5         | 30 min      |
| AUTH-002     | Owner authorization denials                             | high             | 15 min | 3         | 30 min      |
| AUTH-003     | Session revocations attributed to a non-owner actor     | medium           | 10 min | 3         | 30 min      |
| PERM-001     | Security-sensitive identity or permission changes       | medium           | 60 min | 2         | 60 min      |
| APPROVAL-001 | Failed approval-integrity evidence                      | medium           | 30 min | 1         | 30 min      |
| EXEC-001     | Failed job executions                                   | medium           | 30 min | 3         | 30 min      |
| EXEC-002     | Skillforge boundary failures                            | high             | 15 min | 2         | 30 min      |
| INTEG-001    | Google OAuth or authorization failures                  | medium           | 30 min | 3         | 60 min      |
| INTEG-002    | Integration degraded, revoked or missing scopes         | high             | state  | 1         | 60 min      |
| API-001      | Rate-limit denials                                      | high             | 10 min | 5         | 30 min      |
| API-002      | API security denials                                    | high             | 15 min | 3         | 30 min      |
| CONFIG-001   | Security posture drift between scans                    | medium           | scan   | 1         | 60 min      |
| DEP-001      | New moderate, high or critical dependency vulnerability | per finding      | scan   | 1         | per key set |

Every anomaly stores its rule id, confidence, window, threshold, observed count, affected resource,
evidence, recommended response and false-positive considerations. An incident description states
that an alert is not proof of malicious intent.

The rule catalogue is exposed in the UI, including false-positive considerations. VIGIL does not
assign a security score. A single weighted number would hide missing evidence, so the console
reports each control status instead.

## Anomalies and incidents

- An anomaly fingerprint prevents the same evidence from raising an alert repeatedly inside its
  suppression window.
- An active incident is grouped by `rule:resource`. A new anomaly attaches to the active incident
  instead of opening a duplicate. If the incident was resolved, the new anomaly reopens it for
  review instead of silently attaching to a resolved record.
- Incidents transition through `detected`, `open`, `investigating`, `contained`, `resolved`,
  `closed`, `false_positive`, `reopened` and `escalated`.
- Resolving or closing requires a resolution summary; marking false positive requires a specific
  false-positive reason. Every transition appends a timeline entry.
- The owner can create a manual incident. Manual incidents are evidence containers; they do not
  claim that a detection fired.
- A closed or false-positive incident cannot start a response.

## Response actions

Response actions are proposals. Requesting one creates a durable job that requires explicit owner
approval of the exact payload.

| Action                   | Effect                                                             | Approval | Risk   |
| ------------------------ | ------------------------------------------------------------------ | -------- | ------ |
| `revoke_session`         | Revokes one non-current owner session through the session registry | required | medium |
| `suspend_skill`          | Suspends one Skillforge skill through its lifecycle service        | required | medium |
| `pause_job`              | Pauses one queued, retry-waiting or approval-waiting job           | required | medium |
| `disconnect_integration` | Disconnects one connected Google service and clears local access   | required | high   |

Execution re-checks the approval state, the job type and that the approved payload's incident and
target still match the response record. A mismatched or stale target is rejected before any action,
marks the response failed and requires a fresh approval. A handled response cannot be replayed.
VIGIL never runs an automatic response, never deletes evidence as a response and never performs
destructive external actions without a fresh approval.

## Permission inventory

The inventory reads existing sources instead of maintaining a second permission system:

- roles and access from the owner account service;
- capability registry entries with member/admin boundary, risk and approval policy;
- runnable jobs and their approval requirement;
- Skillforge skills, lifecycle status, permissions and active version;
- warnings for executable or sensitive capabilities with weak controls;
- recent identity, permission and approval changes from audit evidence.

## Integration and dependency posture

Integration posture distinguishes `configured`, `connected_unverified`, `connected_verified`,
`degraded`, `revoked`, `unavailable`, `unconfigured` and `unknown`. A configured client is not a
connection. Missing credentials are reported honestly.

Dependency scanning runs the existing `npm audit --json` tooling against this repository. VIGIL:

- records the lockfile hash, package count, counts and bounded vulnerability records;
- compares against the previous scan and records newly reported keys;
- raises DEP-001 only for new moderate, high or critical findings;
- never updates dependencies, never runs install scripts and never auto-remediates;
- reports audit unavailability and timeouts as failed scans instead of inventing a clean result.

## Retention

Settings hold event, anomaly and dependency retention in days, a monitoring switch and a
notification deduplication window. Retention is a governed job:

1. the UI queues `vigil.retention.prune`;
2. the exact retention values require owner approval;
3. the job deletes only expired VIGIL-owned audit rows, unreferenced anomalies and old dependency
   scans;
4. VIGIL-owned account audit event ids referenced by any incident are protected. Waterflow outbox
   rows are outside VIGIL retention, and incident records keep their normalised evidence copy.

Settings updates themselves are audited.

## API

All routes require an owner session, same-origin writes and the VIGIL rate limit.

| Method | Route                                | Purpose                                     |
| ------ | ------------------------------------ | ------------------------------------------- |
| GET    | `/api/vigil/status`                  | Dashboard, posture, counts and recent items |
| POST   | `/api/vigil/scan`                    | Run deterministic detection rules           |
| GET    | `/api/vigil/events`                  | Filtered, paginated security events         |
| GET    | `/api/vigil/incidents`               | Incident page                               |
| POST   | `/api/vigil/incidents`               | Create a manual incident                    |
| GET    | `/api/vigil/incidents/:id`           | Incident detail with timeline and responses |
| PATCH  | `/api/vigil/incidents/:id`           | Governed incident transition                |
| POST   | `/api/vigil/incidents/:id/responses` | Request an approval-gated response          |
| GET    | `/api/vigil/dependencies`            | Latest and recent dependency scans          |
| POST   | `/api/vigil/dependencies`            | Run `npm audit`                             |
| GET    | `/api/vigil/settings`                | Read VIGIL settings                         |
| PATCH  | `/api/vigil/settings`                | Update VIGIL settings                       |
| POST   | `/api/vigil/retention`               | Queue an approval-gated retention cleanup   |

Responses are `no-store`. Denials and rate-limit refusals are recorded as security events through
the audit path. VIGIL's own detection, incident and scan events are excluded from detection input so
the observer does not feed on itself.

## Durable jobs

| Job type                                | Approval | Purpose                          |
| --------------------------------------- | -------- | -------------------------------- |
| `vigil.security.scan`                   | none     | Rule evaluation                  |
| `vigil.dependencies.scan`               | none     | npm audit and evidence recording |
| `vigil.retention.prune`                 | required | Retention cleanup                |
| `vigil.response.revoke_session`         | required | Revoke one owner session         |
| `vigil.response.suspend_skill`          | required | Suspend one skill                |
| `vigil.response.pause_job`              | required | Pause one job                    |
| `vigil.response.disconnect_integration` | required | Disconnect one Google service    |

Response jobs never retry automatically. A failed or mismatched approval leaves the response
record failed and appends evidence.

## Configuration

`A_E_VIGIL_RATE_LIMIT` bounds VIGIL API requests per client address per minute. The default is 30
and the accepted range is 1–120. It is a per-process limiter, like the other A E limiters.

## Honest limitations

- VIGIL does not instrument the host OS, Docker daemon or network. It has no endpoint detection,
  packet capture, file-integrity monitoring or external SIEM export.
- Native account audit rows are outside VIGIL retention; only VIGIL-owned rows are pruned.
- Dependency scans require npm audit access to the registry. Offline or unavailable audits are
  reported as failed, not clean.
- There is no automatic remediation. Every response action needs an exact owner approval.
- The data set is limited to `account_events` and the security-relevant Waterflow prefixes. Other
  module-local tables are not shadowed into VIGIL.
- Rate limiting and posture are per process, not shared across instances.
- VIGIL does not display a security score. Missing controls remain visible as unknown, degraded or
  blocked.

## Verification

```bash
npm run lint
npm run typecheck
npm run test
npm run build
npx playwright test tests/e2e/vigil.spec.ts
npx playwright test tests/e2e/routes.spec.ts
```

Unit coverage lives in `tests/unit/vigil-service.test.ts` and
`tests/unit/vigil-redaction.test.ts`; the panel test is
`tests/component/vigil-panel.test.tsx`.
