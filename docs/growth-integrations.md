# Growth integrations and analytics ingestion

## Purpose

This layer connects growth operations to real Google marketing and analytics services. It does not invent data. It reads provider data through the existing Google OAuth connection and stores owner-scoped observations with provenance.

Supported providers:

- Google Analytics 4 (GA4) through the Analytics Data API.
- Google Search Console through the Search Analytics API.

The feature uses the existing `google-digital` module and the existing Google connection in Integrations. It does not store Google credentials. It does not read CARAVAN data.

## Ownership and permissions

Every connection, observation and sync run is scoped to one owner and one business organisation.

| Action                     | Permission                                                              |
| -------------------------- | ----------------------------------------------------------------------- |
| List sources and analytics | Organisation membership through the business operations session         |
| Connect a source           | `report.generate`                                                       |
| Revalidate a source        | Organisation membership; no data mutation outside the connection status |
| Sync a source              | Connected owner; the job requires `growth.integrations.sync`            |
| Disconnect a source        | Organisation membership                                                 |

The API uses the same owner session as the rest of growth operations. A second owner cannot see, verify or sync another owner's connection.

## Verification before connection

A source is connected only after all of these checks pass:

1. The Google account is connected and not expired or revoked.
2. The Google provider (Analytics or Search Console) is verified in the existing digital status.
3. The requested property or site is visible to that account. A GA4 property may be entered as `123456789` or `properties/123456789`. A Search Console site must match the exact property string, including `sc-domain:` properties.
4. A real provider report or search query succeeds.

A failed check creates no connection. The API returns a clear error. The application never reports a provider as connected when the check did not happen.

## Data model

Migration 33 adds the connection, observation and sync-run tables. Migration 34 adds backfill, finding and recommendation tables.

### `growth_external_connections`

One verified provider property or site. It stores the provider, account reference, property reference, exact scopes, verification time, last sync time, last success time and the last error. A unique key on owner, organisation, provider and property prevents duplicates.

### `growth_external_observations`

Normalised provider rows. Each row stores:

- provider and connection;
- metric name, value, unit and original currency;
- provider dimensions, such as date, channel, landing page, query, page, country or device;
- observation period and provider observation time;
- provider reference and a deterministic deduplication key;
- verification status (`provider_reported`);
- source metadata, including data freshness, sampling, row count and provider limitations.

Repeated syncs do not create duplicate observations. A unique key on owner and deduplication key enforces this in the database.

### `growth_external_sync_runs`

An audit record for every sync. It stores the requested range, mode, status (`running`, `completed`, `partial`, `failed`, `cancelled`), rows read, rows written, duplicates skipped, warnings, error code, error detail and timestamps.

A partial run keeps the sections that succeeded and records the sections that failed. A failed run writes no observations and marks the connection as errored.

## Sync sections

### GA4

- Daily traffic: active users, total users, sessions, engaged sessions, engagement rate, page views and key events.
- Daily acquisition: sessions, active users and key events by default channel group.
- Daily landing pages: sessions and key events by landing page.

### Search Console

- Daily search totals.
- Daily queries.
- Daily pages.
- Daily countries.
- Daily devices.

Search Console row limits and data delays apply. The sync does not claim complete coverage when the provider returns a limited response.

## Analytics output

The external analytics view keeps provider definitions separate. It does not combine GA4 sessions, Search Console impressions and CRM leads into one number.

- Metrics are grouped by provider section, such as `traffic`, `acquisition`, `search_totals` or `search_queries`.
- Sum metrics are summed within one section from deduplicated observations. Sections overlap, so section totals are never added together.
- `ctr` is derived from stored clicks and impressions in the same section and period.
- Average position and engagement rate use a simple average within one section and say so.
- A missing metric is not zero.
- Original currency is preserved. No currency conversion is performed.
- Provider verification status is `provider_reported`, not internal verification.
- Attribution between provider metrics and CRM conversions is not inferred.

## Scheduling, backfills and continuous intelligence

### Recurring sync

Each connection can have one recurring sync schedule. The schedule uses the durable job scheduler, so its next run and last run survive process restarts. The payload is the connection id and `mode: "scheduled"`.

- The minimum interval is 15 minutes and the maximum is 7 days. This is a conservative guard against provider quota exhaustion.
- Missed runs use the scheduler's `run_once` policy: one catch-up run is created, not an unbounded replay.
- Every scheduled run rechecks the owner, organisation, connection state and Google provider scopes before calling the provider.
- Overlapping runs for the same connection are skipped. A running run older than 15 minutes is marked interrupted so a crashed worker cannot block the source forever.
- Disconnecting a source cancels its schedule. A revoked or expired provider pauses the schedule and records the reason.
- Retries use the job service's bounded retry and backoff behaviour.

### Historical backfill

A backfill is bounded to 366 days and is processed in chunks of 1–90 days (default 31). Each chunk creates a normal sync run and stores observations with the same deduplication key. The cursor is persisted after each successful chunk.

- A failed chunk leaves the cursor unchanged. Resuming continues from that cursor instead of restarting the whole range.
- A partial chunk advances the cursor, keeps the successful observations and marks the whole backfill partial.
- A queued backfill creates the next job only after the current chunk is recorded, so two workers do not process the same cursor concurrently.
- The backfill record tracks the requested range, cursor, completed days, rows read, rows written, duplicates and warnings.

### Findings

Findings compare two provider periods for the same connection, section, metric and dimension set.

- Additive metrics are summed. Ratio metrics (`ctr`, `position`, `engagementRate`) are excluded from automatic findings because their aggregation needs a different denominator.
- A series needs data on at least half of both periods before it is compared.
- The finding stores the current and previous periods, values, absolute change, percentage change, calculation, evidence references, provider limitations and a confidence level.
- Confidence describes evidence completeness and the size of the observed change. It is not a statistical significance test and does not establish causation.
- Missing days are never treated as zero.
- Re-running the analysis for the same period does not duplicate the finding. A similar open finding within 7 days is not created again, which limits notification noise.

### Recommendations

A recommendation references one finding and stores its evidence and uncertainty. Supported actions reuse existing modules:

| Action                 | Existing service                      |
| ---------------------- | ------------------------------------- |
| `research_request`     | Business intelligence market research |
| `business_opportunity` | Business intelligence opportunity     |
| `growth_experiment`    | Growth operations experiment          |
| `landing_page_task`    | Growth operations content asset       |
| `content_brief`        | Growth operations content asset       |
| `seo_task`             | Growth operations content asset       |
| `campaign_review`      | Growth operations report              |
| `operational_report`   | Growth operations report              |

The converted record id and type are stored on the recommendation. A recommendation cannot be converted twice into different records.

## API

All routes require the business operations session.

| Method   | Route                                                           | Purpose                       |
| -------- | --------------------------------------------------------------- | ----------------------------- |
| `GET`    | `/api/growth-integrations/sources?organisationId=...`           | List source summaries         |
| `GET`    | `/api/growth-integrations/analytics?organisationId=...`         | Provider-specific analytics   |
| `GET`    | `/api/growth-integrations/connections/:id/runs`                 | Sync history                  |
| `GET`    | `/api/growth-integrations/schedules?organisationId=...`         | Per-source schedule state     |
| `GET`    | `/api/growth-integrations/backfills?organisationId=...`         | Backfill records              |
| `GET`    | `/api/growth-integrations/findings?organisationId=...`          | Stored findings               |
| `GET`    | `/api/growth-integrations/recommendations?organisationId=...`   | Stored recommendations        |
| `POST`   | `/api/growth-integrations/connections`                          | Verify and connect a source   |
| `POST`   | `/api/growth-integrations/connections/:id/verify`               | Revalidate a source           |
| `POST`   | `/api/growth-integrations/connections/:id/sync`                 | Run a manual sync             |
| `POST`   | `/api/growth-integrations/connections/:id/schedule`             | Create or update a schedule   |
| `POST`   | `/api/growth-integrations/connections/:id/schedule/pause`       | Pause a schedule              |
| `POST`   | `/api/growth-integrations/connections/:id/schedule/resume`      | Resume a schedule             |
| `POST`   | `/api/growth-integrations/connections/:id/backfills`            | Queue a backfill              |
| `POST`   | `/api/growth-integrations/connections/:id/backfills/:id/pause`  | Pause a backfill              |
| `POST`   | `/api/growth-integrations/connections/:id/backfills/:id/resume` | Resume a backfill             |
| `POST`   | `/api/growth-integrations/findings/detect`                      | Analyse stored observations   |
| `POST`   | `/api/growth-integrations/findings/:id/recommendations`         | Create a recommendation       |
| `POST`   | `/api/growth-integrations/recommendations/:id/convert`          | Convert via existing services |
| `DELETE` | `/api/growth-integrations/connections/:id`                      | Disconnect a source           |

Mutating requests require a same-origin request. Requests are rate limited by owner.

A sync returns `202` for a completed or partial run. A failed run returns `502` with the stored run record. This is deliberate: the caller sees the failure and the audit record.

## Background job

Job types: `growth.integration.sync` and `growth.integration.backfill`.

Payload:

```json
{
  "connectionId": "uuid",
  "startDate": "2026-12-01",
  "endDate": "2026-12-07",
  "mode": "scheduled"
}
```

The sync job uses the same service method as the API. It retries retryable provider failures with bounded backoff. A failed run is reported as a job failure. A partial run completes with warnings. A permission or authentication failure is not retried.

The backfill job processes one bounded chunk. It queues the next chunk only after the cursor is stored. A failed chunk can be resumed from the same cursor.

## Waterflow events

- `growth.external.connected`
- `growth.external.verified`
- `growth.external.disconnected`
- `growth.sync.scheduled`
- `growth.sync.started`
- `growth.sync.completed`
- `growth.sync.partial`
- `growth.sync.failed`
- `growth.connection.degraded`
- `growth.connection.revoked`
- `growth.backfill.started`
- `growth.backfill.completed`
- `growth.finding.created`
- `growth.recommendation.created`

The existing `growth.external.sync.*` topics remain in the event catalogue for compatibility. New code emits the `growth.sync.*` topics.

## UI

Growth operations now has a `Sources` tab. The owner can:

- choose GA4 or Search Console;
- enter a property id or site URL;
- connect only after validation;
- see source state, scopes, last verification, last successful sync and freshness;
- run a manual sync for a date range;
- revalidate or disconnect;
- inspect sync history and provider limitations;
- set, pause or resume a recurring sync;
- start, pause or resume a bounded historical backfill;
- see connection health, token expiry, missing scopes, last attempt and next run.

The Analytics tab shows external provider metrics separately from stored campaign metrics. It also detects findings from stored observations and lets the owner create and convert evidence-backed recommendations through existing growth and business services.

## Limits and honest boundaries

- This feature does not configure a new paid provider. It uses the existing Google connection.
- It does not grant new Google scopes silently. If the existing connection lacks a read-only scope, the provider status reports it and the connection fails honestly.
- It does not verify that a provider metric is a business outcome.
- It does not claim real-time data. Freshness and provider limitations are shown.
- It does not access CARAVAN's database or runtime.
- It does not perform marketing mutations, spend, publishing or sending.

## Tests

`tests/unit/growth-integrations-service.test.ts` covers:

- refusal when Google is not verified;
- connection only after a real GA4 report;
- GA4 sync, deduplication and aggregation;
- Search Console sync and derived ctr;
- failed run recording;
- owner isolation and disconnect behaviour;
- revalidation failure without deleting stored observations;
- schedule creation, pause, resume and disconnect cleanup;
- overlapping sync prevention and stale-run recovery;
- token-expiry schedule pausing without deleting observations;
- resumable backfill chunks and deduplication;
- finding detection, deduplication, evidence provenance and conversion into a growth experiment or business research request.

`tests/e2e/growth-continuous-intelligence.spec.ts` uses route-mocked API fixtures to verify the Sources and Analytics UI at the iPhone XR, Android phone, iPad and desktop viewports. It does not claim a live Google connection.
