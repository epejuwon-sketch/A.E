# Business operations

Business operations is the owner-scoped operating system for an existing or newly formed business. It organises departments, roles, projects, workflows, customer records, budgets, support, people operations, SOPs, KPIs and management reports.

It is not a source of invented business activity. Every stored record is owner-entered or produced from other owner-scoped records. A planned task is not proof of execution. A financial entry is manual and unverified unless a future verified integration explicitly changes its provenance. A response draft is never sent by this module.

## Boundaries

| Boundary                                       | Responsibility                                                                   |
| ---------------------------------------------- | -------------------------------------------------------------------------------- |
| `src/lib/modules/business-operations/types.ts` | Domain contracts and service ports                                               |
| `repository.ts`                                | SQLite persistence, owner scoping, typed row mapping                             |
| `catalog.ts`                                   | Department templates, permission sets, KPI metadata and calculations             |
| `service.ts`                                   | Validation, permission checks, planning integration, approvals, Waterflow events |
| `src/app/api/business-operations/**`           | Owner-only JSON API with same-origin checks and Zod validation                   |
| `src/app/(app)/business-operations`            | Owner-only server page                                                           |
| `src/components/business-operations`           | Client workspace with functional forms and no fake controls                      |
| `src/design/operations.css`                    | Responsive operational surfaces built on shared design tokens                    |

## Planning integration

Operational projects do not duplicate task storage. `createProject` creates a plan and tasks in the existing planning repository. The project view reads task status back from planning and computes progress from real task states. Approval-required tasks cannot be completed before the linked planning approval is approved.

Business approvals are thin references to planning approvals. `requestApproval` creates a planning task with `approvalRequired`, stores a `business_approval_references` row, and `decideApproval` delegates to `PlanningService.decideTaskApproval`. Approval then applies the narrow business transition: budget active, workflow active, SOP active, or a support note recording that no message was sent.

## Owner and department permissions

The owner account is required at the route, page and service boundary. Organisation creation also creates an owner role with explicit permissions and an executive department.

Department writes check the department's default role. Template roles are starting points and can be reassigned. Permissions include `organisation.manage`, `department.manage`, `project.manage`, `workflow.manage`, `crm.write`, `finance.write`, `hr.write`, `support.write`, `sop.write`, `kpi.write`, `report.generate` and `approval.request`.

No employee identity is invented. Roles and responsibilities are configuration, not people.

## Stored areas

Migration 30 adds:

- `business_organisations`, `business_departments`, `business_teams`, `business_roles`, `business_responsibilities`
- `business_projects`, `business_task_assignments`
- `business_workflows`, `business_sops`, `business_sop_versions`
- `business_crm_contacts`, `business_crm_interactions`, `business_sales_opportunities`
- `business_budgets`, `business_financial_entries`
- `business_support_tickets`, `business_support_notes`
- `business_hiring_plans`, `business_candidates`, `business_onboarding_checklists`, `business_training_records`, `business_performance_reviews`
- `business_kpi_definitions`, `business_kpi_snapshots`
- `business_operational_reports`, `business_approval_references`

All rows carry `owner_id`; every read and write is owner-scoped. Foreign keys use cascade or set-null rules that preserve audit-relevant records where appropriate.

## KPI honesty

Every KPI definition stores its source, calculation, period and unit. Computation uses only stored records:

- Recorded revenue and expenses use manual financial entries.
- Budget variance uses active budgets and recorded expenses.
- Sales pipeline uses opportunities with supplied values.
- Lead conversion uses won and lost opportunities.
- Support resolution uses ticket states.
- Project and task completion read planning task state.
- Marketing experiment results read business-intelligence experiment records.
- Hiring pipeline progress reads candidate stages.

If the source has no records, the KPI returns `available: false` and `value: null`. It never substitutes zero for missing data.

## API

All routes require an owner session and reject cross-origin mutations.

- `GET /api/business-operations/status`
- `GET /api/business-operations/overview`
- `GET|POST /api/business-operations/organisations`
- `GET|PATCH /api/business-operations/organisations/:id`
- `POST /api/business-operations/organisations/:id/:resource` where resource includes `departments`, `roles`, `teams`, `responsibilities`, `projects`, `workflows`, `sops`, `crm/contacts`, `sales/opportunities`, `finance/budgets`, `finance/entries`, `hr/hiring-plans`, `hr/onboarding`, `hr/training`, `hr/reviews`, `support/tickets`, `kpis`, `reports` and `approvals`
- `PATCH /api/business-operations/departments/:id`
- `GET|PATCH /api/business-operations/projects/:id`
- `PATCH /api/business-operations/projects/:id/tasks/:taskId`
- `PATCH /api/business-operations/workflows/:id`
- `GET|PATCH /api/business-operations/sops/:id`
- `PATCH /api/business-operations/crm/contacts/:id`
- `POST /api/business-operations/crm/contacts/:id/interactions`
- `PATCH /api/business-operations/sales/opportunities/:id`
- `PATCH /api/business-operations/hr/candidates/:id`
- `PATCH /api/business-operations/support/tickets/:id`
- `POST /api/business-operations/support/tickets/:id/notes`
- `GET /api/business-operations/finance/budgets/:id/summary`
- `POST /api/business-operations/kpis/:id/compute`
- `POST /api/business-operations/approvals/:planId/:approvalId`

## Deliberate limitations

- No bank connection, payment initiation or verified balance.
- No automated message send, campaign send, hiring decision or external action.
- No employee identity or payroll.
- No fabricated customer activity, revenue, expenses or KPIs.
- Workflow execution is a recorded definition and approval state; it is not an autonomous executor.
- CARAVAN remains a separate system and is not accessed from this module.
- Reports are generated from stored records only; they are not statutory accounts.
