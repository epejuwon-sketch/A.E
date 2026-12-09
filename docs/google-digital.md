# Google digital intelligence

`src/lib/modules/google-digital` owns YouTube, Google Analytics 4, Search Console, Google Ads and
Google Maps Platform. It is a read-first boundary with a small set of explicitly approved
mutations. No operation invents a metric, and no mutation runs from a read request.

## Ownership

| Area             | Module                                               | Boundary                                                                                         |
| ---------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Provider HTTP    | `http.ts`                                            | Adds OAuth bearer tokens or the server-only Maps key header. Maps never places its key in a URL. |
| YouTube          | `youtube/`                                           | Data API reads, analytics reads, metadata/playlist/comment mutations.                            |
| Google Analytics | `analytics/`                                         | Admin API discovery, Data API reports and realtime reports.                                      |
| Search Console   | `search-console/`                                    | Properties, performance, URL inspection, sitemaps, sitemap submit/delete.                        |
| Google Ads       | `ads/`                                               | Customer discovery, GAQL campaign reads, campaign/budget/keyword mutations.                      |
| Google Maps      | `maps/`                                              | Places text search and details, geocoding, route estimates.                                      |
| Credentials      | `credentials.ts`                                     | Ads API version/token and Maps key status. Secrets are masked and never returned.                |
| Verification     | `repository.ts`                                      | Durable `google_digital_verifications` rows. Verification is never inferred from OAuth consent.  |
| Reports          | `reports.ts`                                         | Markdown/CSV reports with source, period, observation time and limitations.                      |
| API              | `src/app/api/digital/*`                              | Owner-only status, verify, read, report and durable job routes.                                  |
| Jobs             | `src/lib/modules/jobs/digital-jobs.ts`               | Exact payload schemas, approval policy, retries and notifications.                               |
| Planning         | `google-digital/execution.ts`                        | Execution adapters for the planning engine.                                                      |
| UI               | `src/components/integrations/GoogleDigitalPanel.tsx` | Five provider panels, evidence reads, reports, approvals.                                        |

## Credentials

Google OAuth uses the existing A E Google OAuth client. Each provider requests only its own scope:

- YouTube read: `youtube.readonly`
- YouTube Studio actions: `youtube.force-ssl`
- YouTube Analytics: `yt-analytics.readonly`
- Google Analytics: `analytics.readonly`
- Search Console read: `webmasters.readonly`
- Search Console sitemap actions: `webmasters`
- Google Ads: `adwords`

Google Ads requires an explicit `GOOGLE_ADS_API_VERSION` matching the version enabled for the
project. Google sunset developer tokens on 9 September 2026. `GOOGLE_ADS_DEVELOPER_TOKEN` is now
optional and ignored by the API server, and a future major version may reject it. Ads calls send it
only when configured, plus `login-customer-id` when a manager account is configured. Access levels
come from the OAuth client's Google Cloud project.

Google Maps uses `GOOGLE_MAPS_API_KEY` or `GOOGLE_MAPS_API_KEY_CIPHERTEXT`. Prefer the ciphertext
form encrypted with `A_E_TOKEN_ENCRYPTION_KEY`. Restrict the key in Google Cloud to Places API (New),
Geocoding API and Routes API, and to the server's egress address. Places, Geocoding v4 and Routes
receive the key as `X-Goog-Api-Key`, never as a query parameter, and the key never appears in status
output or logs.

Official evidence checked 2026-12-08:

| Provider          | Requirement                                                                             | Official source                                                                                        |
| ----------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| YouTube Data      | `youtube.readonly` reads; `youtube.force-ssl` metadata, playlist and comment changes    | <https://developers.google.com/youtube/v3/guides/authentication>                                       |
| YouTube Analytics | `yt-analytics.readonly`                                                                 | <https://developers.google.com/youtube/analytics/authentication>                                       |
| Google Analytics  | `analytics.readonly` for Admin and Data reads                                           | <https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runReport> |
| Search Console    | `webmasters.readonly` reads; `webmasters` sitemap changes                               | <https://developers.google.com/webmaster-tools/v1/how-tos/authorizing>                                 |
| Google Ads        | `adwords`; explicit API version; optional developer token; optional `login-customer-id` | <https://developers.google.com/google-ads/api/docs/api-policy/developer-token>                         |
| Maps Places       | `X-Goog-Api-Key` and `X-Goog-FieldMask`                                                 | <https://developers.google.com/maps/documentation/places/web-service/get-api-key>                      |
| Maps Geocoding    | v4 endpoint with `X-Goog-Api-Key` and `X-Goog-FieldMask`                                | <https://developers.google.com/maps/documentation/geocoding/geocoding>                                 |
| Maps Routes       | `X-Goog-Api-Key` and `X-Goog-FieldMask`                                                 | <https://developers.google.com/maps/documentation/routes/get-api-key>                                  |

## Verification

| Provider         | Verification call                                   |
| ---------------- | --------------------------------------------------- |
| YouTube          | `GET /youtube/v3/channels?part=snippet&mine=true`   |
| Google Analytics | `GET /v1beta/accountSummaries?pageSize=1`           |
| Search Console   | `GET /webmasters/v3/sites`                          |
| Google Ads       | `GET customers:listAccessibleCustomers`             |
| Google Maps      | `POST places:searchText` with a minimal probe query |

A provider is `verified` only after the call succeeds and the result is persisted. OAuth connection
alone is `connected_unverified`. Maps can be `connected_unverified` when a key is present, because a
key presence is not proof that billing and the API are enabled.

## Operations

All operations are declared in `catalog.ts`. Read operations can run through
`POST /api/digital/read` or the planning adapter. Mutating operations are durable jobs and require
exact-payload approval.

| Operation                                                                                      | Kind                          |
| ---------------------------------------------------------------------------------------------- | ----------------------------- |
| `google.youtube.channels.list`, `videos.list`, `playlists.list`, `comments.list`               | read                          |
| `google.youtube.analytics.report`                                                              | read                          |
| `google.youtube.metadata.update`                                                               | mutation, approval            |
| `google.youtube.playlist.items.update`                                                         | mutation, approval            |
| `google.youtube.comments.moderate`                                                             | mutation, approval            |
| `google.analytics.accounts.list`, `properties.list`, `metadata`, `report`, `realtime`          | read                          |
| `google.search_console.properties.list`, `performance.query`, `url.inspect`, `sitemap.inspect` | read                          |
| `google.search_console.sitemap.submit`, `sitemap.delete`                                       | mutation, approval            |
| `google.ads.customers.list`, `campaigns.list`, `performance.report`                            | read                          |
| `google.ads.campaign.update`, `budget.update`, `keyword.update`                                | mutation, approval, financial |
| `google.maps.places.search`, `places.details`, `geocode`, `routes.compute`                     | read                          |
| `google.digital.website.report`, `marketing.report`, `youtube.report`                          | report                        |

## Reports

Reports are versioned with a content hash. Each report records:

- the exact provider source and observation time
- the requested period and dimensions
- row counts and provider limitations
- an explicit note that Ads conversions and GA4 key events are different measurements

Website reports use GA4 and Search Console. Marketing reports use Ads and GA4. YouTube reports use
Data API and YouTube Analytics. Indexing into the knowledge base is off by default and requires
`index: true`. The Integrations panel offers an explicit CSV download after a report is generated.

## Safety rules

- No silent provider fallback.
- No fabricated connection, metric, row or report section.
- Every mutation requires exact single-use owner approval.
- Ads budget changes record previous micros, new micros and delta micros after read-back.
- YouTube upload, publish and delete are not implemented.
- Ads campaign creation and deletion are not implemented.
- Maps usage can incur provider charges; billing and API enablement are owner responsibilities.
- Secrets are excluded from source control and masked in every API response.

## Tests

```bash
npx vitest run tests/unit/google-digital-adapters.test.ts
npx vitest run tests/unit/google-digital-service.test.ts
npx vitest run tests/unit/google-digital-jobs.test.ts
npx playwright test tests/e2e/google-digital.spec.ts
```

The E2E test runs without provider credentials. It verifies honest missing-credential states and
that read and job routes reject unready providers.
