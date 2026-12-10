# Changelog

## 1.0.0-rc.1 — Prompt 40 release candidate

This candidate completes the 40-prompt build and the final system-wide audit. It does not claim a
production deployment, a live provider connection, payment processing or audited financial
statements.

### Added

- Enterprise financial operations on `/business-operations`: balanced owner-recorded ledger,
  invoices, quotes, payments, credit notes, budgets, revisions, forecasts, recurring-cost reminders,
  revenue intelligence and provenance-labelled exports.
- Approval-gated finance actions through Business Execution: invoice dispatch, credit-note
  application and budget revision. The finance UI creates an approval request and does not start it.
- Release migration tests covering every schema prefix, head idempotency and preservation of rows
  across an upgrade.
- Capability evidence checks that every registered evidence path exists in the repository.
- Browser diagnostic regression coverage for console, network and accessibility evidence.
- Financial operations, release-state and security documentation.

### Fixed

- Finance dates must be real `YYYY-MM-DD` calendar dates; impossible dates are rejected before
  storage.
- Month-end recurring costs clamp to the last valid day instead of rolling into the next month.
- A delivered recurring-cost reminder advances the next due date exactly once.
- Invoice dispatch approval is only offered for drafts, and the finance UI no longer starts an
  unapproved execution.
- Settings capability context now reflects Business Execution and Growth storage, not just the
  business-intelligence slice.
- Capability evidence no longer points at source files or test files that do not exist.
- Test startup builds the game runtime artifact, so a clean checkout cannot fail on `ENOENT
public/game-runtime/ae-game-runtime.js`.

### Verification

Run the full gate:

```bash
npm run format:check
npm run lint
npm run typecheck
npm run test
npm run build
npm run test:e2e
```

External providers and Docker are optional for the unit gate. The application reports them as
`unconfigured`, `configured_unverified` or `blocked`; it does not fabricate a connection.

### Known limitations

- Single-owner, single-node SQLite deployment. No replication or high-availability guarantee.
- No MFA, external identity provider, account recovery or hot key rotation.
- No bank connectivity, payment initiation or audited statements.
- Docker-dependent execution, previews and browser automation require a restricted Docker runtime.
- CARAVAN remains a separate system; no live CARAVAN call is performed by this candidate.
- Playwright emulates mobile viewports; physical-device safe-area and keyboard behaviour still need
  a hardware check.
