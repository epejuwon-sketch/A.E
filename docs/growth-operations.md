# Growth operations

Growth operations turns stored business records into a disciplined acquisition workflow: objectives, audiences, campaign drafts, immutable versions, content drafts, attributed leads, experiments, measured outcomes and reports.

It is not a channel integration. No campaign is published, no email is sent and no advertising budget is spent by this module.

## What is stored

- Growth objectives with baseline, target, unit and period.
- Audience segments with recorded criteria, manual includes and exclusions, and a consent requirement.
- Campaign drafts and immutable campaign versions. A version binds the campaign configuration, selected content assets and a SHA-256 content hash.
- Content drafts and content versions, including provider-generated drafts with the provider model recorded.
- Leads linked to CRM contacts, with source, attribution method, consent status and optional opportunity.
- Experiments with hypothesis, intervention, control method, primary metric, secondary metric and stated sample-size limitations.
- Metric observations with source, period, value, unit, verification status and attribution method.
- Generated reports and their markdown snapshots.

## Approval and execution

Requesting approval creates a Business Execution plan whose step input contains `campaignId`, `versionId` and `versionHash`. The approval is stale if the campaign has a newer current version or the stored version hash differs. Approval is not execution: the owner must start the execution after approving it.

Internal campaign status changes (`scheduled`, `running`, `paused`, `completed`, `failed`, `cancelled`) also run through the execution engine. External actions are deliberately unavailable.

## Consent and audience rules

A segment can require recorded consent. A contact is included only when:

- the contact is not manually excluded;
- the lead is not suppressed and consent is not withdrawn;
- when consent is required, consent is `granted` or `not_required`;
- the contact matches at least one recorded criterion, or was manually included.

Unknown consent is shown as unknown. It is never treated as granted.

## Leads and attribution

Creating a lead reuses an existing CRM contact by id or email, or creates one. Duplicate leads for the same contact and campaign are returned instead of duplicated. A lead created with withdrawn consent is suppressed. Suppressed leads cannot be converted.

Conversion creates a CRM opportunity and links it to the lead. No revenue is invented: the opportunity value is optional and is recorded only when supplied.

## Experiments and analytics

An experiment cannot complete without a recorded result and at least one observation. Observations preserve provenance.

Analytics aggregate stored observations only. Missing values remain null. Derived measures are computed only when the required inputs exist:

- conversion rate = conversions / leads;
- cost per lead = cost / leads;
- customer acquisition cost = cost / conversions;
- return on ad spend = revenue / cost.

Reports include the metric provenance, verification status and explicit limitations. They do not claim causation.

## API

The optional catch-all route is `/api/growth-operations/[[...path]]`.

Reads:

- `GET /api/growth-operations/overview?organisationId=...`
- `GET /api/growth-operations/status`
- `GET /api/growth-operations/analytics?organisationId=...&campaignId=...`
- `GET /api/growth-operations/intelligence?organisationId=...&workspaceId=...`
- `GET /api/growth-operations/campaigns/:id`
- `GET /api/growth-operations/campaigns/:id/versions`
- `GET /api/growth-operations/segments/:id/members`
- `GET /api/growth-operations/content/:id/versions`
- `GET /api/growth-operations/experiments/:id/observations`
- `GET /api/growth-operations/objectives|segments|campaigns|content|leads|experiments|metrics|reports`

Writes:

- `POST /api/growth-operations/objectives`
- `POST /api/growth-operations/segments`
- `POST /api/growth-operations/campaigns`
- `POST /api/growth-operations/campaigns/:id/versions`
- `POST /api/growth-operations/campaigns/:id/request-approval`
- `POST /api/growth-operations/campaigns/:id/status`
- `POST /api/growth-operations/content`
- `POST /api/growth-operations/content/generate`
- `POST /api/growth-operations/leads`
- `POST /api/growth-operations/leads/:id/convert`
- `POST /api/growth-operations/experiments`
- `POST /api/growth-operations/experiments/:id/observations`
- `POST /api/growth-operations/experiments/:id/complete`
- `POST /api/growth-operations/metrics`
- `POST /api/growth-operations/reports`
- `PATCH /api/growth-operations/objectives/:id`
- `PATCH /api/growth-operations/segments/:id`
- `PATCH /api/growth-operations/campaigns/:id`
- `PATCH /api/growth-operations/content/:id`
- `PATCH /api/growth-operations/leads/:id`
- `PATCH /api/growth-operations/experiments/:id`

Writes require the owner session, same-origin validation and a per-owner rate limit. The default limit is 60 requests per minute and can be set with `A_E_GROWTH_RATE_LIMIT`.

## Content generation

Provider generation is available only when the configured intelligence provider reports `usable: true`. The provider is asked not to invent testimonials, customers, endorsements, performance figures, awards or facts not present in the brief. A generated draft is stored as a draft and still requires review.

## UI

The Growth operations workspace appears inside Business Operations after the organisation overview. It provides tabs for overview, objectives, audiences, campaigns, content, leads, experiments and analytics. It does not present fake publish, send or spend controls.

## Migration

Migration version 32 creates the growth tables. Migration tests expect versions 1 through 32.
