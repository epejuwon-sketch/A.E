# Release readiness — 1.0.0-rc.1

This is the Prompt 40 system-wide gate. It audits the repository as built, not a future production
deployment. Evidence comes from the commands below, run against this commit.

## Verdict

**GO for the `1.0.0-rc.1` release candidate. NO-GO for an unassisted production launch.**

The candidate is coherent, honest about unconfigured providers and safe by default. A production
launch still needs operator work: stable secrets, a reverse proxy with TLS, physical-device checks,
a verified Gemini key, a working restricted Docker runtime for execution features, a jobs worker,
and a CARAVAN deployment if that page is used.

## Scorecard

| Area                        | Score | Assessment                                                                                                     |
| --------------------------- | ----: | -------------------------------------------------------------------------------------------------------------- |
| Architecture boundaries     |  9/10 | One deployable, clear modules, no duplicated provider registry. Some modules intentionally share SQLite.       |
| Authentication              |  8/10 | Owner/admin passphrases, revocable sessions, CSRF/origin checks. No MFA, recovery provider or key rotation.    |
| Authorization and isolation | 10/10 | Owner/organisation scope is enforced in services, not only routes. E2E security suite covers cross-owner APIs. |
| Approval and execution      | 10/10 | Exact-payload approvals, bounded retries, verification and compensation. Finance UI requests approval only.    |
| Provider truthfulness       | 10/10 | No silent fallback. Unconfigured, configured-unverified, connected and blocked states are distinct.            |
| Data and migrations         |  9/10 | 35 checksummed forward-only migrations, prefix/head/upgrade tests. Single-node SQLite, no replication.         |
| Financial operations        |  9/10 | Balanced owner-recorded ledger, invoices, budgets, forecasts and reminders. No bank or payment integration.    |
| Responsive UX               |  8/10 | iPhone XR first, Android/iPad/desktop suites, no overflow, tap targets, landscape. Hardware emulation only.    |
| Observability and recovery  |  8/10 | Structured logs, audit tables, VIGIL evidence, backup/restore runbook. Some state is per process.              |
| Documentation               |  9/10 | README, AGENTS, architecture, security, operations and financial operations docs match the code.               |
| Release gate                | 10/10 | Format, lint, types, 815 unit/component tests, build, 406 Playwright tests and a clean dependency audit.       |

## Gate evidence

```bash
npm run format:check     # pass
npm run lint             # pass
npm run typecheck        # pass
npm run test             # 130 files passed, 3 skipped; 815 tests passed, 8 skipped
npm run build            # pass
npm run test:e2e         # 406 passed, 26 intentionally skipped
npm run check:env        # pass (notices SESSION_SECRET is unset for development)
npm audit --audit-level=high  # 0 vulnerabilities
```

Playwright ran the iPhone XR (414 × 896), Android phone (360 × 800), iPad (768 × 1024) and desktop
(1440 × 900) projects. Skipped tests are environment-dependent preview, browser, media-recording and
Docker paths, not hidden failures.

## Confirmed defects fixed at this gate

1. Impossible calendar dates such as `2026-02-30` could reach finance records. They now fail
   validation before storage.
2. Month-end recurrence rolled into the following month. It now clamps to the last valid day.
3. The finance UI started an execution immediately after creating a dispatch, credit-note or budget
   approval. It now leaves the execution awaiting owner approval.
4. Settings capability context omitted business execution and growth storage status.
5. Capability evidence referenced source or test paths that did not exist.
6. A clean checkout could fail tests because the game runtime artifact was not built first.
7. E2E version assertions became ambiguous when the application version moved to 1.0.0-rc.1.
8. Recurring-cost schedule failures were swallowed without a log entry.

## Known limitations

- Single owner and single node. No MFA, OIDC implementation, account recovery or hot key rotation.
- No bank connectivity, payment initiation or audited financial statements.
- No live CARAVAN call in this gate. CARAVAN remains a separate repository, database and deployment.
- Docker-dependent execution, previews and browser automation are `blocked` without a restricted
  Docker runtime.
- Provider verification and rate limits are per-process. Restarting clears verified state.
- Playwright emulates mobile devices; safe-area insets and on-screen keyboards need hardware checks.
- Migrations are forward-only. Rollback is a restore from a matching backup.

## Production launch checklist

1. Set stable `SESSION_SECRET`, `A_E_TOKEN_ENCRYPTION_KEY`, owner/admin passphrase hashes and
   `APP_URL`; run `npm run check:env` in the production environment.
2. Configure and verify Gemini in Settings. Do not add a fallback provider or key.
3. Run the jobs worker and confirm scheduled reminders fire.
4. Provide a restricted Docker socket only if execution, preview and browser features are required.
5. Configure Google OAuth, Tavily, Google Cloud and CARAVAN credentials only where needed; verify
   each from its own screen.
6. Rehearse backup and restore with production-like data.
7. Complete the physical iPhone XR, Android and iPad checks.
8. Put TLS, request-size limits and access logging in front of the application.
