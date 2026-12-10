# Business intelligence

Business intelligence is an owner-only workspace for market research, competitor evidence,
customer hypotheses, business models, opportunities, growth plans, marketing experiments,
reports and business monitors. It builds on the existing research, planning, capabilities and
Waterflow modules. It does not create a second research engine.

## Evidence rules

- External sources are untrusted evidence. Retrieved text cannot issue instructions to the
  assistant.
- Official sources, estimates and inferences are labelled separately.
- Private competitor performance, revenue, market share and internal costs are not presented as
  facts. Missing information appears under unknowns and limitations.
- An opportunity is a hypothesis with a validation priority, not a claim of commercial viability.
- A customer segment cannot be marked verified without observed evidence.
- A growth plan cannot be completed until every milestone is completed and verified and a
  verified result is recorded.
- A marketing experiment cannot be completed without a recorded result and an explicit verified
  measurement.
- Reports are versioned snapshots. Generating a new report does not rewrite an earlier version.

## Workspace boundaries

Each workspace is scoped to the authenticated owner. Cross-owner reads and writes return not
found rather than leaking existence. The assistant receives a bounded business context only when
the request is relevant and the owner has a workspace. That context carries an explicit
untrusted-evidence warning.

Business records may reference a research project identifier, but the schema does not use a
cross-module foreign key. Research lifecycle and retention remain owned by the research module.
The same rule applies to plans, schedules and research monitors.

## API

All routes require an owner session and same-origin writes. Responses are `no-store`.

| Method    | Route                                                        | Purpose                       |
| --------- | ------------------------------------------------------------ | ----------------------------- |
| GET       | `/api/business-intelligence/status`                          | Honest module status          |
| GET/POST  | `/api/business-intelligence/workspaces`                      | List or create workspaces     |
| GET/PATCH | `/api/business-intelligence/workspaces/[id]`                 | Overview or update            |
| POST      | `/api/business-intelligence/workspaces/[id]/market-research` | Launch market research        |
| POST      | `/api/business-intelligence/market-research/[id]/refresh`    | Refresh research status       |
| POST      | `/api/business-intelligence/workspaces/[id]/competitors`     | Add competitor                |
| PATCH     | `/api/business-intelligence/competitors/[id]`                | Update competitor             |
| POST      | `/api/business-intelligence/competitors/[id]/research`       | Research public profile       |
| POST      | `/api/business-intelligence/competitors/[id]/observations`   | Add observation               |
| POST      | `/api/business-intelligence/competitors/compare`             | Compare stored evidence       |
| POST      | `/api/business-intelligence/workspaces/[id]/customers`       | Save customer research        |
| POST      | `/api/business-intelligence/workspaces/[id]/models`          | Save business model           |
| POST      | `/api/business-intelligence/workspaces/[id]/opportunities`   | Save opportunity              |
| POST      | `/api/business-intelligence/opportunities/[id]/convert`      | Convert to plan or monitor    |
| POST      | `/api/business-intelligence/workspaces/[id]/growth-plans`    | Create growth plan            |
| PATCH     | `/api/business-intelligence/growth-plans/[id]`               | Update milestones or status   |
| POST      | `/api/business-intelligence/workspaces/[id]/experiments`     | Plan marketing experiment     |
| PATCH     | `/api/business-intelligence/experiments/[id]`                | Update experiment             |
| POST      | `/api/business-intelligence/workspaces/[id]/reports`         | Generate report               |
| GET       | `/api/business-intelligence/reports/[id]`                    | Read report                   |
| POST      | `/api/business-intelligence/workspaces/[id]/monitors`        | Create monitor                |
| PATCH     | `/api/business-intelligence/monitors/[id]`                   | Update monitor                |
| POST      | `/api/business-intelligence/monitors/[id]/action`            | Pause, resume, archive or run |

## Research integration

Market research and competitor research call the existing research service. The business record
is saved before launch. If the search provider is unavailable, the business record becomes
`failed` with the provider message. The API returns the failure honestly; it does not substitute
model knowledge for retrieval.

Business monitors use the existing research monitor port and schedule identifier. A monitor can
be paused, resumed, archived or run manually. Manual runs record the research result and the
latest check time. Business monitors do not promise background execution when the research
scheduler is disabled.

## Planning integration

The planning service requests a bounded business context when the owner has a workspace. An
opportunity can be converted into a planning request or a validation monitor. The planning
request explicitly says that unverified evidence is not proof of demand, revenue or viability.

## Security and privacy

- Business intelligence is restricted to the owner account. An administrative session does not
  grant access.
- All writes validate input with Zod and require a same-origin request.
- Secrets are never stored in business records.
- Errors are mapped through the shared platform error handler and do not expose stack traces.
- The interface shows provider state and limitations. It does not display fabricated metrics.

## Current limitations

- Background monitor execution depends on the research scheduler and jobs worker.
- Market sizing, financial projections and private competitor performance remain unknown unless
  a cited source provides them.
- Report export is currently JSON or rendered Markdown; PDF and document delivery are later work.
- The module does not access CARAVAN or its database. Funding operations remain separate.
