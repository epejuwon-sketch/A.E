'use client';

import { type ReactNode, useState, type FormEvent } from 'react';

import { FinanceWorkspace } from '@/components/business-operations/FinanceWorkspace';
import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import {
  DEPARTMENT_KIND_LABELS,
  DEPARTMENT_PURPOSES,
  KPI_METADATA,
  PROJECT_STATUS_LABELS,
  SALES_STAGE_LABELS,
  SUPPORT_STATUS_LABELS,
  money,
} from '@/lib/modules/business-operations/catalog';
import type {
  BusinessDepartmentRecord,
  BusinessOperationsOverview,
  BusinessOrganisationRecord,
  KpiResult,
} from '@/lib/modules/business-operations/types';

const TABS = [
  ['overview', 'Overview'],
  ['departments', 'Departments'],
  ['projects', 'Projects'],
  ['crm', 'CRM'],
  ['finance', 'Finance'],
  ['people', 'People'],
  ['support', 'Support'],
  ['sops', 'SOPs'],
  ['performance', 'Performance'],
] as const;

type Tab = (typeof TABS)[number][0];

function data(form: HTMLFormElement): FormData {
  return new FormData(form);
}
function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value.trim() : '';
}
function optional(form: FormData, key: string): string | null {
  const value = text(form, key);
  return value || null;
}
function list(value: string): string[] {
  return value
    .split('\n')
    .map((entry) => entry.trim())
    .filter(Boolean);
}
function moneyInput(value: string): number {
  return Math.round(Number(value || '0') * 100);
}
function tone(status: string): 'positive' | 'neutral' | 'warning' | 'danger' {
  if (['completed', 'active', 'won', 'resolved', 'closed', 'hired'].includes(status))
    return 'positive';
  if (['blocked', 'failed', 'lost', 'urgent', 'escalated', 'rejected'].includes(status))
    return 'danger';
  if (['awaiting_approval', 'under_review', 'paused', 'waiting', 'draft'].includes(status))
    return 'warning';
  return 'neutral';
}

export function BusinessOperationsWorkspace({
  initial,
  children,
}: {
  initial: BusinessOperationsOverview;
  children?: ReactNode;
}) {
  const [overview, setOverview] = useState(initial);
  const [tab, setTab] = useState<Tab>('overview');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const organisation = overview.organisation;
  const orgId = organisation?.id ?? '';

  async function reload(organisationId = orgId) {
    const result = await api.get<{ overview: BusinessOperationsOverview }>(
      `/api/business-operations/overview${organisationId ? `?organisationId=${encodeURIComponent(organisationId)}` : ''}`,
    );
    setOverview(result.overview);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'The operation could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  async function createOrganisation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = data(form);
    await run(async () => {
      const result = await api.post<{ organisation: BusinessOrganisationRecord }>(
        '/api/business-operations/organisations',
        {
          name: text(values, 'name'),
          industry: optional(values, 'industry'),
          country: optional(values, 'country'),
          currency: text(values, 'currency') || 'NGN',
          stage: text(values, 'stage') || 'solo',
          description: text(values, 'description'),
          objectives: list(text(values, 'objectives')),
        },
      );
      form.reset();
      await reload(result.organisation.id);
      setMessage('Organisation created with an executive department and owner role.');
    });
  }

  async function createDepartment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = data(form);
    await run(async () => {
      await api.post(`/api/business-operations/organisations/${orgId}/departments`, {
        name: text(values, 'name'),
        kind: text(values, 'kind') || 'custom',
        purpose: text(values, 'purpose'),
        objectives: list(text(values, 'objectives')),
      });
      form.reset();
      await reload();
      setMessage('Department created with its own default role and permissions.');
    });
  }

  async function createRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = data(form);
    await run(async () => {
      await api.post(`/api/business-operations/organisations/${orgId}/roles`, {
        departmentId: optional(values, 'departmentId'),
        name: text(values, 'name'),
        permissions: values.getAll('permissions').map(String),
      });
      form.reset();
      await reload();
      setMessage('Role created. Permissions are explicit and department-scoped.');
    });
  }

  async function updateDepartmentRole(department: BusinessDepartmentRecord, roleId: string) {
    await run(async () => {
      await api.patch(`/api/business-operations/departments/${department.id}`, {
        defaultRoleId: roleId || null,
      });
      await reload();
      setMessage('Department default role updated.');
    });
  }

  if (!organisation) {
    return (
      <div className="ae-page">
        <div className="ae-page__inner ae-operations">
          <header className="ae-operations__header">
            <div>
              <p className="ae-eyebrow">Business operations</p>
              <h1 className="ae-title">Organise the business before scaling it.</h1>
              <p className="ae-lede">
                Create an organisation, then add only the departments and roles that exist. A solo
                business starts with one owner and one executive workspace. A E will not invent
                employees, transactions or activity.
              </p>
            </div>
            <StatusPill tone="neutral">No organisation yet</StatusPill>
          </header>
          {error ? <p className="ae-alert ae-alert--danger">{error}</p> : null}
          <section className="ae-card">
            <div className="ae-card__body">
              <h2 className="ae-section-title">Create the organisation</h2>
              <form className="ae-form" onSubmit={createOrganisation}>
                <label className="ae-field">
                  <span className="ae-field__label">Organisation name</span>
                  <input className="ae-input" name="name" required minLength={2} />
                </label>
                <div className="ae-grid ae-grid--two">
                  <label className="ae-field">
                    <span className="ae-field__label">Industry</span>
                    <input className="ae-input" name="industry" />
                  </label>
                  <label className="ae-field">
                    <span className="ae-field__label">Country</span>
                    <input className="ae-input" name="country" />
                  </label>
                </div>
                <div className="ae-grid ae-grid--two">
                  <label className="ae-field">
                    <span className="ae-field__label">Currency</span>
                    <input className="ae-input" name="currency" defaultValue="NGN" maxLength={10} />
                  </label>
                  <label className="ae-field">
                    <span className="ae-field__label">Stage</span>
                    <select className="ae-input" name="stage" defaultValue="solo">
                      <option value="solo">Solo</option>
                      <option value="startup">Startup</option>
                      <option value="growing">Growing</option>
                      <option value="established">Established</option>
                    </select>
                  </label>
                </div>
                <label className="ae-field">
                  <span className="ae-field__label">Description</span>
                  <textarea className="ae-input ae-textarea" name="description" rows={3} />
                </label>
                <label className="ae-field">
                  <span className="ae-field__label">Objectives, one per line</span>
                  <textarea className="ae-input ae-textarea" name="objectives" rows={3} />
                </label>
                <button className="ae-button ae-button--primary" type="submit" disabled={busy}>
                  {busy ? 'Creating…' : 'Create organisation'}
                </button>
              </form>
            </div>
          </section>
          {children}
        </div>
      </div>
    );
  }

  const openTickets = overview.supportTickets.filter(
    (ticket) => ticket.status !== 'resolved' && ticket.status !== 'closed',
  );
  const pipeline = overview.opportunities.filter(
    (opportunity) => !['won', 'lost'].includes(opportunity.stage),
  );
  const pipelineValue = pipeline.reduce(
    (sum, opportunity) => sum + (opportunity.valueMinor ?? 0),
    0,
  );
  const revenue = overview.financialEntries
    .filter((entry) => entry.kind === 'revenue')
    .reduce((sum, entry) => sum + entry.amountMinor, 0);
  const expenses = overview.financialEntries
    .filter((entry) => entry.kind === 'expense')
    .reduce((sum, entry) => sum + entry.amountMinor, 0);

  return (
    <div className="ae-page">
      <div className="ae-page__inner ae-operations">
        <header className="ae-operations__header">
          <div>
            <p className="ae-eyebrow">Business operations</p>
            <h1 className="ae-title">{organisation.name}</h1>
            <p className="ae-lede">
              {organisation.industry ?? 'Industry not recorded'} · {organisation.stage} ·{' '}
              {organisation.currency}. Every figure below comes from a stored owner record. Missing
              data stays unavailable.
            </p>
          </div>
          <StatusPill tone={overview.status.storage.state === 'ready' ? 'positive' : 'danger'}>
            {overview.status.storage.state === 'ready' ? 'Storage ready' : 'Storage unavailable'}
          </StatusPill>
        </header>

        {error ? <p className="ae-alert ae-alert--danger">{error}</p> : null}
        {message ? <p className="ae-alert ae-alert--positive">{message}</p> : null}

        <nav className="ae-operations__tabs" aria-label="Business operations sections">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={tab === key ? 'ae-operations__tab is-active' : 'ae-operations__tab'}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </nav>

        {tab === 'overview' ? (
          <section className="ae-operations__stack">
            <div className="ae-operations__metrics">
              <div className="ae-operations__metric">
                <span>Departments</span>
                <strong>{overview.departments.length}</strong>
              </div>
              <div className="ae-operations__metric">
                <span>Projects</span>
                <strong>{overview.projects.length}</strong>
              </div>
              <div className="ae-operations__metric">
                <span>Open tickets</span>
                <strong>{openTickets.length}</strong>
              </div>
              <div className="ae-operations__metric">
                <span>Pipeline value</span>
                <strong>{money(pipelineValue, organisation.currency)}</strong>
              </div>
              <div className="ae-operations__metric">
                <span>Recorded revenue</span>
                <strong>{money(revenue, organisation.currency)}</strong>
              </div>
              <div className="ae-operations__metric">
                <span>Recorded expenses</span>
                <strong>{money(expenses, organisation.currency)}</strong>
              </div>
            </div>
            <div className="ae-operations__split">
              <section className="ae-card">
                <div className="ae-card__body">
                  <h2 className="ae-section-title">Departments</h2>
                  <p className="ae-muted">
                    Departments are optional and configurable. No employee is assumed.
                  </p>
                  <div className="ae-operations__list">
                    {overview.departments.map((department) => (
                      <div className="ae-operations__row" key={department.id}>
                        <div>
                          <strong>{department.name}</strong>
                          <p className="ae-muted">{DEPARTMENT_KIND_LABELS[department.kind]}</p>
                        </div>
                        <StatusPill tone={tone(department.status)}>{department.status}</StatusPill>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
              <section className="ae-card">
                <div className="ae-card__body">
                  <h2 className="ae-section-title">Pending decisions</h2>
                  <p className="ae-muted">Approvals use the existing planning approval boundary.</p>
                  <div className="ae-operations__list">
                    {overview.approvals.length === 0 ? (
                      <p className="ae-muted">No business approvals have been requested.</p>
                    ) : (
                      overview.approvals.map((approval) => (
                        <div className="ae-operations__row" key={approval.id}>
                          <div>
                            <strong>{approval.action}</strong>
                            <p className="ae-muted">
                              {approval.entityType} · {approval.entityId.slice(0, 8)}
                            </p>
                          </div>
                          <div className="ae-operations__actions">
                            <button
                              className="ae-button ae-button--small"
                              disabled={busy}
                              onClick={() =>
                                run(async () => {
                                  await api.post(
                                    `/api/business-operations/approvals/${approval.planId}/${approval.approvalId}`,
                                    { decision: 'approved' },
                                  );
                                  await reload();
                                  setMessage(
                                    'Decision recorded. The business record was updated only where the approval applies.',
                                  );
                                })
                              }
                            >
                              Approve
                            </button>
                            <button
                              className="ae-button ae-button--small"
                              disabled={busy}
                              onClick={() =>
                                run(async () => {
                                  await api.post(
                                    `/api/business-operations/approvals/${approval.planId}/${approval.approvalId}`,
                                    { decision: 'rejected' },
                                  );
                                  await reload();
                                  setMessage(
                                    'Decision rejected. No business record was activated.',
                                  );
                                })
                              }
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </section>
            </div>
            <section className="ae-card">
              <div className="ae-card__body">
                <h2 className="ae-section-title">Latest operational reports</h2>
                {overview.reports.length === 0 ? (
                  <p className="ae-muted">No report has been generated.</p>
                ) : (
                  <div className="ae-operations__list">
                    {overview.reports.slice(0, 3).map((report) => (
                      <div className="ae-operations__row" key={report.id}>
                        <div>
                          <strong>{report.reportType.replaceAll('_', ' ')}</strong>
                          <p className="ae-muted">{report.createdAt.slice(0, 10)}</p>
                        </div>
                        <StatusPill tone="neutral">Stored</StatusPill>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </section>
        ) : null}

        {tab === 'departments' ? (
          <section className="ae-operations__stack">
            <div className="ae-operations__split">
              <section className="ae-card">
                <div className="ae-card__body">
                  <h2 className="ae-section-title">Add a department</h2>
                  <p className="ae-muted">
                    Templates are starting points. Every department remains configurable.
                  </p>
                  <form className="ae-form" onSubmit={createDepartment}>
                    <label className="ae-field">
                      <span className="ae-field__label">Department name</span>
                      <input className="ae-input" name="name" required minLength={2} />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Template</span>
                      <select className="ae-input" name="kind" defaultValue="operations">
                        {Object.entries(DEPARTMENT_KIND_LABELS).map(([kind, label]) => (
                          <option key={kind} value={kind}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Purpose</span>
                      <textarea
                        className="ae-input ae-textarea"
                        name="purpose"
                        rows={2}
                        placeholder={DEPARTMENT_PURPOSES.operations}
                      />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Objectives, one per line</span>
                      <textarea className="ae-input ae-textarea" name="objectives" rows={3} />
                    </label>
                    <button className="ae-button ae-button--primary" type="submit" disabled={busy}>
                      Add department
                    </button>
                  </form>
                </div>
              </section>
              <section className="ae-card">
                <div className="ae-card__body">
                  <h2 className="ae-section-title">Roles and permissions</h2>
                  <p className="ae-muted">
                    Permissions are enforced on department writes. The owner role cannot be silently
                    widened by an assistant.
                  </p>
                  <form className="ae-form" onSubmit={createRole}>
                    <label className="ae-field">
                      <span className="ae-field__label">Role name</span>
                      <input className="ae-input" name="name" required minLength={2} />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Department</span>
                      <select className="ae-input" name="departmentId" defaultValue="">
                        <option value="">Organisation-wide</option>
                        {overview.departments.map((department) => (
                          <option key={department.id} value={department.id}>
                            {department.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <fieldset className="ae-field">
                      <legend className="ae-field__label">Permissions</legend>
                      <div className="ae-operations__checks">
                        {[
                          'project.manage',
                          'workflow.manage',
                          'crm.write',
                          'finance.write',
                          'hr.write',
                          'support.write',
                          'sop.write',
                          'kpi.write',
                          'report.generate',
                          'approval.request',
                        ].map((permission) => (
                          <label key={permission} className="ae-check">
                            <input type="checkbox" name="permissions" value={permission} />
                            <span>{permission}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <button className="ae-button" type="submit" disabled={busy}>
                      Create role
                    </button>
                  </form>
                </div>
              </section>
            </div>
            <section className="ae-card">
              <div className="ae-card__body">
                <h2 className="ae-section-title">Department structure</h2>
                <div className="ae-operations__list">
                  {overview.departments.map((department) => (
                    <div className="ae-operations__row" key={department.id}>
                      <div>
                        <strong>{department.name}</strong>
                        <p className="ae-muted">
                          {DEPARTMENT_KIND_LABELS[department.kind]} · {department.objectives.length}{' '}
                          objective(s)
                        </p>
                      </div>
                      <div className="ae-operations__actions">
                        <select
                          className="ae-input ae-input--compact"
                          defaultValue={department.defaultRoleId ?? ''}
                          onChange={(event) =>
                            void updateDepartmentRole(department, event.target.value)
                          }
                        >
                          <option value="">Owner role</option>
                          {overview.roles
                            .filter(
                              (role) =>
                                role.departmentId === department.id || role.departmentId === null,
                            )
                            .map((role) => (
                              <option key={role.id} value={role.id}>
                                {role.name}
                              </option>
                            ))}
                        </select>
                        <StatusPill tone={tone(department.status)}>{department.status}</StatusPill>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
            <section className="ae-card">
              <div className="ae-card__body">
                <h2 className="ae-section-title">Roles</h2>
                <div className="ae-operations__list">
                  {overview.roles.map((role) => (
                    <div className="ae-operations__row" key={role.id}>
                      <div>
                        <strong>{role.name}</strong>
                        <p className="ae-muted">{role.permissions.join(' · ')}</p>
                      </div>
                      <StatusPill tone={role.isOwnerRole ? 'positive' : 'neutral'}>
                        {role.isOwnerRole ? 'Owner' : 'Role'}
                      </StatusPill>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </section>
        ) : null}

        {tab === 'projects' ? (
          <section className="ae-operations__stack">
            <div className="ae-operations__split">
              <section className="ae-card">
                <div className="ae-card__body">
                  <h2 className="ae-section-title">Create a project</h2>
                  <p className="ae-muted">
                    Tasks are stored in the existing planning task system. A E never marks them
                    complete on its own.
                  </p>
                  <form
                    className="ae-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      const values = data(form);
                      const tasks = list(text(values, 'tasks')).map((line) => {
                        const [title, dueAt, approval] = line.split('|').map((part) => part.trim());
                        return {
                          title,
                          dueAt: dueAt || null,
                          approvalRequired: approval === 'approval',
                        };
                      });
                      void run(async () => {
                        await api.post(`/api/business-operations/organisations/${orgId}/projects`, {
                          departmentId: optional(values, 'departmentId'),
                          name: text(values, 'name'),
                          objective: text(values, 'objective'),
                          dueAt: optional(values, 'dueAt'),
                          tasks,
                        });
                        form.reset();
                        await reload();
                        setMessage(
                          'Project created. Its tasks are available in the planning system.',
                        );
                      });
                    }}
                  >
                    <label className="ae-field">
                      <span className="ae-field__label">Project name</span>
                      <input className="ae-input" name="name" required minLength={2} />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Objective</span>
                      <textarea
                        className="ae-input ae-textarea"
                        name="objective"
                        rows={2}
                        required
                      />
                    </label>
                    <div className="ae-grid ae-grid--two">
                      <label className="ae-field">
                        <span className="ae-field__label">Department</span>
                        <select className="ae-input" name="departmentId" defaultValue="">
                          <option value="">Organisation-wide</option>
                          {overview.departments.map((department) => (
                            <option key={department.id} value={department.id}>
                              {department.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="ae-field">
                        <span className="ae-field__label">Due date</span>
                        <input className="ae-input" name="dueAt" type="date" />
                      </label>
                    </div>
                    <label className="ae-field">
                      <span className="ae-field__label">
                        Tasks, one per line: title | due date | approval
                      </span>
                      <textarea
                        className="ae-input ae-textarea"
                        name="tasks"
                        rows={4}
                        placeholder="Draft launch checklist | 2026-01-15&#10;Approve supplier spend | 2026-01-20 | approval"
                        required
                      />
                    </label>
                    <button className="ae-button ae-button--primary" type="submit" disabled={busy}>
                      Create project
                    </button>
                  </form>
                </div>
              </section>
              <section className="ae-card">
                <div className="ae-card__body">
                  <h2 className="ae-section-title">Workflows</h2>
                  <form
                    className="ae-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      const values = data(form);
                      void run(async () => {
                        await api.post(
                          `/api/business-operations/organisations/${orgId}/workflows`,
                          {
                            departmentId: text(values, 'departmentId'),
                            name: text(values, 'name'),
                            objective: text(values, 'objective'),
                            approvalRequired: values.get('approvalRequired') === 'on',
                            steps: list(text(values, 'steps')).map((title) => ({
                              title,
                              ownerRoleId: null,
                              description: '',
                              approvalRequired: false,
                            })),
                          },
                        );
                        form.reset();
                        await reload();
                        setMessage('Workflow created as a draft.');
                      });
                    }}
                  >
                    <label className="ae-field">
                      <span className="ae-field__label">Workflow name</span>
                      <input className="ae-input" name="name" required minLength={2} />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Department</span>
                      <select
                        className="ae-input"
                        name="departmentId"
                        required
                        defaultValue={overview.departments[0]?.id ?? ''}
                      >
                        {overview.departments.map((department) => (
                          <option key={department.id} value={department.id}>
                            {department.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Objective</span>
                      <textarea className="ae-input ae-textarea" name="objective" rows={2} />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Steps, one per line</span>
                      <textarea className="ae-input ae-textarea" name="steps" rows={3} required />
                    </label>
                    <label className="ae-check">
                      <input type="checkbox" name="approvalRequired" />
                      <span>Activation requires owner approval</span>
                    </label>
                    <button className="ae-button" type="submit" disabled={busy}>
                      Create workflow
                    </button>
                  </form>
                </div>
              </section>
            </div>
            <section className="ae-card">
              <div className="ae-card__body">
                <h2 className="ae-section-title">Projects and tasks</h2>
                {overview.projects.length === 0 ? (
                  <p className="ae-muted">No business project exists.</p>
                ) : (
                  <div className="ae-operations__list">
                    {overview.projects.map((project) => (
                      <div className="ae-operations__project" key={project.id}>
                        <div className="ae-operations__row">
                          <div>
                            <strong>{project.name}</strong>
                            <p className="ae-muted">
                              {project.objective} · {project.progress}% complete
                            </p>
                          </div>
                          <StatusPill tone={tone(project.status)}>
                            {PROJECT_STATUS_LABELS[project.status]}
                          </StatusPill>
                        </div>
                        <div className="ae-operations__tasks">
                          {project.tasks.map((task) => (
                            <div className="ae-operations__task" key={task.id}>
                              <div>
                                <strong>{task.title}</strong>
                                <p className="ae-muted">
                                  {task.roleName ?? 'Unassigned'} ·{' '}
                                  {task.dueAt ? `due ${task.dueAt.slice(0, 10)}` : 'no due date'}
                                  {task.approvalRequired
                                    ? ` · approval ${task.approvalStatus ?? 'pending'}`
                                    : ''}
                                </p>
                              </div>
                              <div className="ae-operations__actions">
                                <StatusPill tone={tone(task.status)}>{task.status}</StatusPill>
                                {task.status !== 'completed' && task.status !== 'cancelled' ? (
                                  <button
                                    className="ae-button ae-button--small"
                                    disabled={busy}
                                    onClick={() =>
                                      void run(async () => {
                                        await api.patch(
                                          `/api/business-operations/projects/${project.id}/tasks/${task.id}`,
                                          { status: 'completed' },
                                        );
                                        await reload();
                                        setMessage(
                                          'Task completion was recorded in the planning system.',
                                        );
                                      })
                                    }
                                  >
                                    Complete
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <h3 className="ae-section-title">Workflow register</h3>
                <div className="ae-operations__list">
                  {overview.workflows.map((workflow) => (
                    <div className="ae-operations__row" key={workflow.id}>
                      <div>
                        <strong>{workflow.name}</strong>
                        <p className="ae-muted">
                          {workflow.steps.length} step(s) ·{' '}
                          {workflow.approvalRequired ? 'approval required' : 'no approval required'}
                        </p>
                      </div>
                      <StatusPill tone={tone(workflow.status)}>{workflow.status}</StatusPill>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </section>
        ) : null}

        {tab === 'crm' ? (
          <section className="ae-operations__stack">
            <div className="ae-operations__split">
              <section className="ae-card">
                <div className="ae-card__body">
                  <h2 className="ae-section-title">Add a contact</h2>
                  <p className="ae-muted">
                    Creating a contact does not contact anyone. Customer data is owner-scoped.
                  </p>
                  <form
                    className="ae-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      const values = data(form);
                      void run(async () => {
                        await api.post(
                          `/api/business-operations/organisations/${orgId}/crm/contacts`,
                          {
                            departmentId: optional(values, 'departmentId'),
                            kind: text(values, 'kind'),
                            name: text(values, 'name'),
                            company: optional(values, 'company'),
                            email: optional(values, 'email'),
                            phone: optional(values, 'phone'),
                            source: optional(values, 'source'),
                            notes: text(values, 'notes'),
                          },
                        );
                        form.reset();
                        await reload();
                        setMessage('Contact saved. No message was sent.');
                      });
                    }}
                  >
                    <label className="ae-field">
                      <span className="ae-field__label">Contact name</span>
                      <input className="ae-input" name="name" required />
                    </label>
                    <div className="ae-grid ae-grid--two">
                      <label className="ae-field">
                        <span className="ae-field__label">Type</span>
                        <select className="ae-input" name="kind" defaultValue="lead">
                          <option value="lead">Lead</option>
                          <option value="prospect">Prospect</option>
                          <option value="customer">Customer</option>
                          <option value="partner">Partner</option>
                        </select>
                      </label>
                      <label className="ae-field">
                        <span className="ae-field__label">Company</span>
                        <input className="ae-input" name="company" />
                      </label>
                    </div>
                    <div className="ae-grid ae-grid--two">
                      <label className="ae-field">
                        <span className="ae-field__label">Email</span>
                        <input className="ae-input" name="email" type="email" />
                      </label>
                      <label className="ae-field">
                        <span className="ae-field__label">Phone</span>
                        <input className="ae-input" name="phone" />
                      </label>
                    </div>
                    <label className="ae-field">
                      <span className="ae-field__label">Source</span>
                      <input className="ae-input" name="source" />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Notes</span>
                      <textarea className="ae-input ae-textarea" name="notes" rows={2} />
                    </label>
                    <button className="ae-button ae-button--primary" type="submit" disabled={busy}>
                      Save contact
                    </button>
                  </form>
                </div>
              </section>
              <section className="ae-card">
                <div className="ae-card__body">
                  <h2 className="ae-section-title">Sales opportunity</h2>
                  <form
                    className="ae-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      const values = data(form);
                      void run(async () => {
                        await api.post(
                          `/api/business-operations/organisations/${orgId}/sales/opportunities`,
                          {
                            contactId: optional(values, 'contactId'),
                            name: text(values, 'name'),
                            stage: text(values, 'stage') || 'new',
                            valueMinor: text(values, 'value')
                              ? moneyInput(text(values, 'value'))
                              : null,
                            currency: organisation.currency,
                            probability: Number(text(values, 'probability') || '0'),
                            notes: text(values, 'notes'),
                          },
                        );
                        form.reset();
                        await reload();
                        setMessage('Opportunity saved with its explicit stage.');
                      });
                    }}
                  >
                    <label className="ae-field">
                      <span className="ae-field__label">Opportunity name</span>
                      <input className="ae-input" name="name" required />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Contact</span>
                      <select className="ae-input" name="contactId" defaultValue="">
                        <option value="">No linked contact</option>
                        {overview.contacts.map((contact) => (
                          <option key={contact.id} value={contact.id}>
                            {contact.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="ae-grid ae-grid--two">
                      <label className="ae-field">
                        <span className="ae-field__label">Stage</span>
                        <select className="ae-input" name="stage" defaultValue="new">
                          {Object.entries(SALES_STAGE_LABELS).map(([stage, label]) => (
                            <option key={stage} value={stage}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="ae-field">
                        <span className="ae-field__label">Value ({organisation.currency})</span>
                        <input
                          className="ae-input"
                          name="value"
                          type="number"
                          min="0"
                          step="0.01"
                        />
                      </label>
                    </div>
                    <label className="ae-field">
                      <span className="ae-field__label">Probability %</span>
                      <input
                        className="ae-input"
                        name="probability"
                        type="number"
                        min="0"
                        max="100"
                        defaultValue="0"
                      />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Notes</span>
                      <textarea className="ae-input ae-textarea" name="notes" rows={2} />
                    </label>
                    <button className="ae-button" type="submit" disabled={busy}>
                      Save opportunity
                    </button>
                  </form>
                </div>
              </section>
            </div>
            <section className="ae-card">
              <div className="ae-card__body">
                <h2 className="ae-section-title">CRM records</h2>
                <div className="ae-operations__list">
                  {overview.contacts.map((contact) => (
                    <div className="ae-operations__row" key={contact.id}>
                      <div>
                        <strong>{contact.name}</strong>
                        <p className="ae-muted">
                          {contact.kind} · {contact.company ?? 'no company'} ·{' '}
                          {contact.email ?? 'no email'}
                        </p>
                      </div>
                      <StatusPill tone={tone(contact.kind)}>{contact.kind}</StatusPill>
                    </div>
                  ))}
                </div>
                <h3 className="ae-section-title">Pipeline</h3>
                <div className="ae-operations__list">
                  {overview.opportunities.map((opportunity) => (
                    <div className="ae-operations__row" key={opportunity.id}>
                      <div>
                        <strong>{opportunity.name}</strong>
                        <p className="ae-muted">
                          {SALES_STAGE_LABELS[opportunity.stage]} ·{' '}
                          {opportunity.valueMinor === null
                            ? 'value not supplied'
                            : money(opportunity.valueMinor, opportunity.currency)}{' '}
                          · {opportunity.probability}%
                        </p>
                      </div>
                      <select
                        className="ae-input ae-input--compact"
                        defaultValue={opportunity.stage}
                        onChange={(event) =>
                          void run(async () => {
                            await api.patch(
                              `/api/business-operations/sales/opportunities/${opportunity.id}`,
                              { stage: event.target.value },
                            );
                            await reload();
                            setMessage('Pipeline stage updated.');
                          })
                        }
                      >
                        {Object.entries(SALES_STAGE_LABELS).map(([stage, label]) => (
                          <option key={stage} value={stage}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
                <h3 className="ae-section-title">Log an interaction</h3>
                <form
                  className="ae-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = event.currentTarget;
                    const values = data(form);
                    void run(async () => {
                      await api.post(
                        `/api/business-operations/crm/contacts/${text(values, 'contactId')}/interactions`,
                        {
                          kind: text(values, 'kind'),
                          summary: text(values, 'summary'),
                          dueAt: optional(values, 'dueAt'),
                        },
                      );
                      form.reset();
                      await reload();
                      setMessage('Interaction logged. No external message was sent.');
                    });
                  }}
                >
                  <label className="ae-field">
                    <span className="ae-field__label">Contact</span>
                    <select className="ae-input" name="contactId" required>
                      {overview.contacts.map((contact) => (
                        <option key={contact.id} value={contact.id}>
                          {contact.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="ae-field">
                    <span className="ae-field__label">Kind</span>
                    <select className="ae-input" name="kind" defaultValue="note">
                      <option value="note">Note</option>
                      <option value="call">Call</option>
                      <option value="meeting">Meeting</option>
                      <option value="email_draft">Email draft</option>
                      <option value="follow_up">Follow-up task</option>
                    </select>
                  </label>
                  <label className="ae-field">
                    <span className="ae-field__label">Summary</span>
                    <textarea className="ae-input ae-textarea" name="summary" rows={2} required />
                  </label>
                  <label className="ae-field">
                    <span className="ae-field__label">Follow-up due date</span>
                    <input className="ae-input" name="dueAt" type="date" />
                  </label>
                  <button className="ae-button" type="submit" disabled={busy}>
                    Log interaction
                  </button>
                </form>
              </div>
            </section>
          </section>
        ) : null}

        {tab === 'finance' ? (
          <section className="ae-operations__stack">
            <FinanceWorkspace organisation={organisation} onChanged={() => reload()} />
            <div className="ae-operations__split">
              <section className="ae-card">
                <div className="ae-card__body">
                  <h2 className="ae-section-title">Create a budget</h2>
                  <p className="ae-muted">
                    Budgets start as drafts. Activation requires an explicit owner approval when
                    approval is enabled.
                  </p>
                  <form
                    className="ae-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      const values = data(form);
                      void run(async () => {
                        await api.post(
                          `/api/business-operations/organisations/${orgId}/finance/budgets`,
                          {
                            departmentId: optional(values, 'departmentId'),
                            name: text(values, 'name'),
                            periodStart: text(values, 'periodStart'),
                            periodEnd: text(values, 'periodEnd'),
                            currency: organisation.currency,
                            approvalRequired: values.get('approvalRequired') === 'on',
                            lines: list(text(values, 'lines')).map((line) => {
                              const [category, planned] = line
                                .split('|')
                                .map((part) => part.trim());
                              return { category, plannedMinor: moneyInput(planned ?? '0') };
                            }),
                          },
                        );
                        form.reset();
                        await reload();
                        setMessage('Budget saved as a draft. No payment was initiated.');
                      });
                    }}
                  >
                    <label className="ae-field">
                      <span className="ae-field__label">Budget name</span>
                      <input className="ae-input" name="name" required />
                    </label>
                    <div className="ae-grid ae-grid--two">
                      <label className="ae-field">
                        <span className="ae-field__label">Period start</span>
                        <input className="ae-input" name="periodStart" type="date" required />
                      </label>
                      <label className="ae-field">
                        <span className="ae-field__label">Period end</span>
                        <input className="ae-input" name="periodEnd" type="date" required />
                      </label>
                    </div>
                    <label className="ae-field">
                      <span className="ae-field__label">Lines: category | planned amount</span>
                      <textarea
                        className="ae-input ae-textarea"
                        name="lines"
                        rows={3}
                        placeholder="Software | 50000&#10;Travel | 120000"
                        required
                      />
                    </label>
                    <label className="ae-check">
                      <input type="checkbox" name="approvalRequired" defaultChecked />
                      <span>Activation requires owner approval</span>
                    </label>
                    <button className="ae-button ae-button--primary" type="submit" disabled={busy}>
                      Save budget
                    </button>
                  </form>
                </div>
              </section>
              <section className="ae-card">
                <div className="ae-card__body">
                  <h2 className="ae-section-title">Record income or expenditure</h2>
                  <p className="ae-muted">
                    Entries are manual and unverified. A E does not access bank balances or initiate
                    transfers.
                  </p>
                  <form
                    className="ae-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      const values = data(form);
                      void run(async () => {
                        await api.post(
                          `/api/business-operations/organisations/${orgId}/finance/entries`,
                          {
                            departmentId: optional(values, 'departmentId'),
                            budgetId: optional(values, 'budgetId'),
                            kind: text(values, 'kind'),
                            category: text(values, 'category'),
                            amountMinor: moneyInput(text(values, 'amount')),
                            currency: organisation.currency,
                            occurredOn: text(values, 'occurredOn'),
                            description: text(values, 'description'),
                          },
                        );
                        form.reset();
                        await reload();
                        setMessage('Financial record saved as manual and unverified.');
                      });
                    }}
                  >
                    <label className="ae-field">
                      <span className="ae-field__label">Type</span>
                      <select className="ae-input" name="kind" defaultValue="expense">
                        <option value="expense">Expense</option>
                        <option value="revenue">Revenue</option>
                      </select>
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Category</span>
                      <input className="ae-input" name="category" required />
                    </label>
                    <div className="ae-grid ae-grid--two">
                      <label className="ae-field">
                        <span className="ae-field__label">Amount ({organisation.currency})</span>
                        <input
                          className="ae-input"
                          name="amount"
                          type="number"
                          min="0.01"
                          step="0.01"
                          required
                        />
                      </label>
                      <label className="ae-field">
                        <span className="ae-field__label">Date</span>
                        <input className="ae-input" name="occurredOn" type="date" required />
                      </label>
                    </div>
                    <label className="ae-field">
                      <span className="ae-field__label">Budget</span>
                      <select className="ae-input" name="budgetId" defaultValue="">
                        <option value="">No linked budget</option>
                        {overview.budgets.map((budget) => (
                          <option key={budget.id} value={budget.id}>
                            {budget.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Description</span>
                      <textarea className="ae-input ae-textarea" name="description" rows={2} />
                    </label>
                    <button className="ae-button" type="submit" disabled={busy}>
                      Save record
                    </button>
                  </form>
                </div>
              </section>
            </div>
            <section className="ae-card">
              <div className="ae-card__body">
                <h2 className="ae-section-title">Budget versus actual</h2>
                {overview.budgetSummaries.length === 0 ? (
                  <p className="ae-muted">No budget exists.</p>
                ) : (
                  <div className="ae-operations__list">
                    {overview.budgetSummaries.map((summary) => (
                      <div className="ae-operations__project" key={summary.budget.id}>
                        <div className="ae-operations__row">
                          <div>
                            <strong>{summary.budget.name}</strong>
                            <p className="ae-muted">
                              {summary.budget.periodStart.slice(0, 10)} to{' '}
                              {summary.budget.periodEnd.slice(0, 10)} · {summary.entryCount} entries
                            </p>
                          </div>
                          <StatusPill tone={tone(summary.budget.status)}>
                            {summary.budget.status}
                          </StatusPill>
                        </div>
                        <div className="ae-operations__metrics ae-operations__metrics--compact">
                          <div className="ae-operations__metric">
                            <span>Planned</span>
                            <strong>{money(summary.plannedMinor, summary.budget.currency)}</strong>
                          </div>
                          <div className="ae-operations__metric">
                            <span>Actual expenses</span>
                            <strong>
                              {money(summary.actualExpenseMinor, summary.budget.currency)}
                            </strong>
                          </div>
                          <div className="ae-operations__metric">
                            <span>Variance</span>
                            <strong>{money(summary.varianceMinor, summary.budget.currency)}</strong>
                          </div>
                        </div>
                        {summary.budget.status === 'draft' && summary.budget.approvalRequired ? (
                          <button
                            className="ae-button ae-button--small"
                            disabled={busy}
                            onClick={() =>
                              void run(async () => {
                                await api.post(
                                  `/api/business-operations/organisations/${orgId}/approvals`,
                                  {
                                    entityType: 'budget',
                                    entityId: summary.budget.id,
                                    action: 'budget.activate',
                                    summary: `Activate budget ${summary.budget.name}.`,
                                  },
                                );
                                await reload();
                                setMessage(
                                  'Budget approval requested. The budget remains a draft until approved.',
                                );
                              })
                            }
                          >
                            Request activation approval
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
                <h3 className="ae-section-title">Financial records</h3>
                <div className="ae-operations__list">
                  {overview.financialEntries.slice(0, 20).map((entry) => (
                    <div className="ae-operations__row" key={entry.id}>
                      <div>
                        <strong>{entry.category}</strong>
                        <p className="ae-muted">
                          {entry.kind} · {entry.occurredOn} · {entry.source} / {entry.verification}
                        </p>
                      </div>
                      <strong>{money(entry.amountMinor, entry.currency)}</strong>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </section>
        ) : null}

        {tab === 'people' ? (
          <section className="ae-operations__stack">
            <div className="ae-operations__split">
              <section className="ae-card">
                <div className="ae-card__body">
                  <h2 className="ae-section-title">Hiring plan</h2>
                  <p className="ae-muted">
                    A hiring plan is not an employee. No automated hiring decision is made.
                  </p>
                  <form
                    className="ae-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      const values = data(form);
                      void run(async () => {
                        await api.post(
                          `/api/business-operations/organisations/${orgId}/hr/hiring-plans`,
                          {
                            departmentId: optional(values, 'departmentId'),
                            roleTitle: text(values, 'roleTitle'),
                            headcount: Number(text(values, 'headcount') || '1'),
                            status: text(values, 'status'),
                            targetDate: optional(values, 'targetDate'),
                            responsibilities: list(text(values, 'responsibilities')),
                          },
                        );
                        form.reset();
                        await reload();
                        setMessage('Hiring plan saved.');
                      });
                    }}
                  >
                    <label className="ae-field">
                      <span className="ae-field__label">Role title</span>
                      <input className="ae-input" name="roleTitle" required />
                    </label>
                    <div className="ae-grid ae-grid--two">
                      <label className="ae-field">
                        <span className="ae-field__label">Headcount</span>
                        <input
                          className="ae-input"
                          name="headcount"
                          type="number"
                          min="1"
                          defaultValue="1"
                        />
                      </label>
                      <label className="ae-field">
                        <span className="ae-field__label">Status</span>
                        <select className="ae-input" name="status" defaultValue="planned">
                          <option value="planned">Planned</option>
                          <option value="open">Open</option>
                          <option value="on_hold">On hold</option>
                          <option value="closed">Closed</option>
                        </select>
                      </label>
                    </div>
                    <label className="ae-field">
                      <span className="ae-field__label">Department</span>
                      <select className="ae-input" name="departmentId" defaultValue="">
                        <option value="">Organisation-wide</option>
                        {overview.departments.map((department) => (
                          <option key={department.id} value={department.id}>
                            {department.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Target date</span>
                      <input className="ae-input" name="targetDate" type="date" />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Responsibilities, one per line</span>
                      <textarea className="ae-input ae-textarea" name="responsibilities" rows={2} />
                    </label>
                    <button className="ae-button ae-button--primary" type="submit" disabled={busy}>
                      Save hiring plan
                    </button>
                  </form>
                </div>
              </section>
              <section className="ae-card">
                <div className="ae-card__body">
                  <h2 className="ae-section-title">Candidate pipeline</h2>
                  <form
                    className="ae-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      const values = data(form);
                      void run(async () => {
                        await api.post(
                          `/api/business-operations/hr/hiring-plans/${text(values, 'hiringPlanId')}/candidates`,
                          {
                            name: text(values, 'name'),
                            email: optional(values, 'email'),
                            stage: text(values, 'stage'),
                            notes: text(values, 'notes'),
                            consentBasis: optional(values, 'consentBasis'),
                          },
                        );
                        form.reset();
                        await reload();
                        setMessage('Candidate record saved. No message was sent.');
                      });
                    }}
                  >
                    <label className="ae-field">
                      <span className="ae-field__label">Hiring plan</span>
                      <select className="ae-input" name="hiringPlanId" required>
                        {overview.hiringPlans.map((plan) => (
                          <option key={plan.id} value={plan.id}>
                            {plan.roleTitle}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Candidate name</span>
                      <input className="ae-input" name="name" required />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Email</span>
                      <input className="ae-input" name="email" type="email" />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Stage</span>
                      <select className="ae-input" name="stage" defaultValue="identified">
                        <option value="identified">Identified</option>
                        <option value="contacted">Contacted</option>
                        <option value="interview">Interview</option>
                        <option value="offer">Offer</option>
                        <option value="hired">Hired</option>
                        <option value="rejected">Rejected</option>
                      </select>
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Consent basis</span>
                      <input
                        className="ae-input"
                        name="consentBasis"
                        placeholder="How consent or lawful basis was recorded"
                      />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Notes</span>
                      <textarea className="ae-input ae-textarea" name="notes" rows={2} />
                    </label>
                    <button className="ae-button" type="submit" disabled={busy}>
                      Save candidate
                    </button>
                  </form>
                </div>
              </section>
            </div>
            <section className="ae-card">
              <div className="ae-card__body">
                <h2 className="ae-section-title">Hiring and candidate records</h2>
                <div className="ae-operations__list">
                  {overview.hiringPlans.map((plan) => (
                    <div className="ae-operations__row" key={plan.id}>
                      <div>
                        <strong>{plan.roleTitle}</strong>
                        <p className="ae-muted">
                          {plan.headcount} position(s) · {plan.status}
                        </p>
                      </div>
                      <StatusPill tone={tone(plan.status)}>{plan.status}</StatusPill>
                    </div>
                  ))}
                </div>
                <h3 className="ae-section-title">Candidates</h3>
                <div className="ae-operations__list">
                  {overview.candidates.map((candidate) => (
                    <div className="ae-operations__row" key={candidate.id}>
                      <div>
                        <strong>{candidate.name}</strong>
                        <p className="ae-muted">
                          {candidate.email ?? 'no email'} · consent:{' '}
                          {candidate.consentBasis ?? 'not recorded'}
                        </p>
                      </div>
                      <select
                        className="ae-input ae-input--compact"
                        defaultValue={candidate.stage}
                        onChange={(event) =>
                          void run(async () => {
                            await api.patch(
                              `/api/business-operations/hr/candidates/${candidate.id}`,
                              { stage: event.target.value },
                            );
                            await reload();
                            setMessage('Candidate stage updated by explicit owner action.');
                          })
                        }
                      >
                        <option value="identified">Identified</option>
                        <option value="contacted">Contacted</option>
                        <option value="interview">Interview</option>
                        <option value="offer">Offer</option>
                        <option value="hired">Hired</option>
                        <option value="rejected">Rejected</option>
                      </select>
                    </div>
                  ))}
                </div>
                <h3 className="ae-section-title">Onboarding, training and reviews</h3>
                <div className="ae-operations__split">
                  <form
                    className="ae-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      const values = data(form);
                      void run(async () => {
                        await api.post(
                          `/api/business-operations/organisations/${orgId}/hr/onboarding`,
                          {
                            departmentId: optional(values, 'departmentId'),
                            name: text(values, 'name'),
                            steps: list(text(values, 'steps')),
                          },
                        );
                        form.reset();
                        await reload();
                        setMessage('Onboarding checklist saved as a draft.');
                      });
                    }}
                  >
                    <h4 className="ae-section-title">Onboarding checklist</h4>
                    <label className="ae-field">
                      <span className="ae-field__label">Name</span>
                      <input className="ae-input" name="name" required />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Steps, one per line</span>
                      <textarea className="ae-input ae-textarea" name="steps" rows={3} required />
                    </label>
                    <button className="ae-button" type="submit" disabled={busy}>
                      Save checklist
                    </button>
                  </form>
                  <form
                    className="ae-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      const values = data(form);
                      void run(async () => {
                        await api.post(
                          `/api/business-operations/organisations/${orgId}/hr/training`,
                          {
                            title: text(values, 'title'),
                            status: text(values, 'status'),
                            notes: text(values, 'notes'),
                          },
                        );
                        form.reset();
                        await reload();
                        setMessage('Training record saved.');
                      });
                    }}
                  >
                    <h4 className="ae-section-title">Training record</h4>
                    <label className="ae-field">
                      <span className="ae-field__label">Training title</span>
                      <input className="ae-input" name="title" required />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Status</span>
                      <select className="ae-input" name="status" defaultValue="planned">
                        <option value="planned">Planned</option>
                        <option value="in_progress">In progress</option>
                        <option value="completed">Completed</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Notes</span>
                      <textarea className="ae-input ae-textarea" name="notes" rows={2} />
                    </label>
                    <button className="ae-button" type="submit" disabled={busy}>
                      Save training
                    </button>
                  </form>
                </div>
                <div className="ae-operations__list">
                  {overview.onboarding.map((checklist) => (
                    <div className="ae-operations__row" key={checklist.id}>
                      <div>
                        <strong>{checklist.name}</strong>
                        <p className="ae-muted">{checklist.steps.length} step(s)</p>
                      </div>
                      <StatusPill tone={tone(checklist.status)}>{checklist.status}</StatusPill>
                    </div>
                  ))}
                  {overview.training.map((record) => (
                    <div className="ae-operations__row" key={record.id}>
                      <div>
                        <strong>{record.title}</strong>
                        <p className="ae-muted">{record.status}</p>
                      </div>
                      <StatusPill tone={tone(record.status)}>{record.status}</StatusPill>
                    </div>
                  ))}
                  {overview.performanceReviews.map((review) => (
                    <div className="ae-operations__row" key={review.id}>
                      <div>
                        <strong>Review {review.period}</strong>
                        <p className="ae-muted">{review.status}</p>
                      </div>
                      <StatusPill tone={tone(review.status)}>{review.status}</StatusPill>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </section>
        ) : null}

        {tab === 'support' ? (
          <section className="ae-operations__stack">
            <div className="ae-operations__split">
              <section className="ae-card">
                <div className="ae-card__body">
                  <h2 className="ae-section-title">Create a support ticket</h2>
                  <p className="ae-muted">
                    Creating a ticket does not send a reply. A response draft requires explicit
                    approval before any future external send.
                  </p>
                  <form
                    className="ae-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      const values = data(form);
                      void run(async () => {
                        await api.post(
                          `/api/business-operations/organisations/${orgId}/support/tickets`,
                          {
                            departmentId: optional(values, 'departmentId'),
                            contactId: optional(values, 'contactId'),
                            subject: text(values, 'subject'),
                            description: text(values, 'description'),
                            category: text(values, 'category') || 'general',
                            priority: text(values, 'priority'),
                          },
                        );
                        form.reset();
                        await reload();
                        setMessage('Support ticket created. No customer message was sent.');
                      });
                    }}
                  >
                    <label className="ae-field">
                      <span className="ae-field__label">Subject</span>
                      <input className="ae-input" name="subject" required />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Customer</span>
                      <select className="ae-input" name="contactId" defaultValue="">
                        <option value="">No linked customer</option>
                        {overview.contacts.map((contact) => (
                          <option key={contact.id} value={contact.id}>
                            {contact.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="ae-grid ae-grid--two">
                      <label className="ae-field">
                        <span className="ae-field__label">Category</span>
                        <input className="ae-input" name="category" defaultValue="general" />
                      </label>
                      <label className="ae-field">
                        <span className="ae-field__label">Priority</span>
                        <select className="ae-input" name="priority" defaultValue="normal">
                          <option value="low">Low</option>
                          <option value="normal">Normal</option>
                          <option value="high">High</option>
                          <option value="urgent">Urgent</option>
                        </select>
                      </label>
                    </div>
                    <label className="ae-field">
                      <span className="ae-field__label">Description</span>
                      <textarea className="ae-input ae-textarea" name="description" rows={3} />
                    </label>
                    <button className="ae-button ae-button--primary" type="submit" disabled={busy}>
                      Create ticket
                    </button>
                  </form>
                </div>
              </section>
              <section className="ae-card">
                <div className="ae-card__body">
                  <h2 className="ae-section-title">Add a note or response draft</h2>
                  <form
                    className="ae-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      const values = data(form);
                      void run(async () => {
                        await api.post(
                          `/api/business-operations/support/tickets/${text(values, 'ticketId')}/notes`,
                          { kind: text(values, 'kind'), body: text(values, 'body') },
                        );
                        form.reset();
                        await reload();
                        setMessage('Note saved. A response draft was not sent.');
                      });
                    }}
                  >
                    <label className="ae-field">
                      <span className="ae-field__label">Ticket</span>
                      <select className="ae-input" name="ticketId" required>
                        {overview.supportTickets.map((ticket) => (
                          <option key={ticket.id} value={ticket.id}>
                            {ticket.subject}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Note kind</span>
                      <select className="ae-input" name="kind" defaultValue="internal">
                        <option value="internal">Internal note</option>
                        <option value="response_draft">Response draft</option>
                        <option value="customer_feedback">Customer feedback</option>
                      </select>
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Body</span>
                      <textarea className="ae-input ae-textarea" name="body" rows={3} required />
                    </label>
                    <button className="ae-button" type="submit" disabled={busy}>
                      Save note
                    </button>
                  </form>
                </div>
              </section>
            </div>
            <section className="ae-card">
              <div className="ae-card__body">
                <h2 className="ae-section-title">Support queue</h2>
                <div className="ae-operations__list">
                  {overview.supportTickets.map((ticket) => (
                    <div className="ae-operations__project" key={ticket.id}>
                      <div className="ae-operations__row">
                        <div>
                          <strong>{ticket.subject}</strong>
                          <p className="ae-muted">
                            {ticket.category} · {ticket.priority} ·{' '}
                            {ticket.resolution ?? 'no resolution recorded'}
                          </p>
                        </div>
                        <StatusPill tone={tone(ticket.status)}>
                          {SUPPORT_STATUS_LABELS[ticket.status]}
                        </StatusPill>
                      </div>
                      <form
                        className="ae-operations__inline-form"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const values = data(event.currentTarget);
                          void run(async () => {
                            await api.patch(
                              `/api/business-operations/support/tickets/${ticket.id}`,
                              {
                                status: text(values, 'status'),
                                resolution: optional(values, 'resolution'),
                              },
                            );
                            await reload();
                            setMessage('Support ticket updated.');
                          });
                        }}
                      >
                        <select
                          className="ae-input ae-input--compact"
                          name="status"
                          defaultValue={ticket.status}
                        >
                          {Object.entries(SUPPORT_STATUS_LABELS).map(([status, label]) => (
                            <option key={status} value={status}>
                              {label}
                            </option>
                          ))}
                        </select>
                        <input
                          className="ae-input"
                          name="resolution"
                          placeholder="Resolution required before resolving"
                          defaultValue={ticket.resolution ?? ''}
                        />
                        <button
                          className="ae-button ae-button--small"
                          type="submit"
                          disabled={busy}
                        >
                          Update
                        </button>
                        <button
                          className="ae-button ae-button--small"
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              await api.post(
                                `/api/business-operations/organisations/${orgId}/approvals`,
                                {
                                  entityType: 'support_response',
                                  entityId: ticket.id,
                                  action: 'support.response.send',
                                  summary: `Approve sending a response for ${ticket.subject}.`,
                                },
                              );
                              await reload();
                              setMessage('Response approval requested. Nothing was sent.');
                            })
                          }
                        >
                          Request send approval
                        </button>
                      </form>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </section>
        ) : null}

        {tab === 'sops' ? (
          <section className="ae-operations__stack">
            <section className="ae-card">
              <div className="ae-card__body">
                <h2 className="ae-section-title">Create a policy or procedure</h2>
                <form
                  className="ae-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = event.currentTarget;
                    const values = data(form);
                    void run(async () => {
                      await api.post(`/api/business-operations/organisations/${orgId}/sops`, {
                        departmentId: optional(values, 'departmentId'),
                        kind: text(values, 'kind'),
                        title: text(values, 'title'),
                        purpose: text(values, 'purpose'),
                        approvalRequired: values.get('approvalRequired') === 'on',
                        responsibilities: list(text(values, 'responsibilities')),
                        steps: list(text(values, 'steps')).map((title) => ({
                          title,
                          instructions: '',
                          roleId: null,
                          approvalRequired: false,
                        })),
                      });
                      form.reset();
                      await reload();
                      setMessage('SOP saved as version 1 draft.');
                    });
                  }}
                >
                  <div className="ae-grid ae-grid--two">
                    <label className="ae-field">
                      <span className="ae-field__label">Title</span>
                      <input className="ae-input" name="title" required />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Kind</span>
                      <select className="ae-input" name="kind" defaultValue="procedure">
                        <option value="procedure">Procedure</option>
                        <option value="policy">Policy</option>
                      </select>
                    </label>
                  </div>
                  <label className="ae-field">
                    <span className="ae-field__label">Department</span>
                    <select className="ae-input" name="departmentId" defaultValue="">
                      <option value="">Organisation-wide</option>
                      {overview.departments.map((department) => (
                        <option key={department.id} value={department.id}>
                          {department.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="ae-field">
                    <span className="ae-field__label">Purpose</span>
                    <textarea className="ae-input ae-textarea" name="purpose" rows={2} />
                  </label>
                  <label className="ae-field">
                    <span className="ae-field__label">Steps, one per line</span>
                    <textarea className="ae-input ae-textarea" name="steps" rows={4} required />
                  </label>
                  <label className="ae-field">
                    <span className="ae-field__label">Responsibilities, one per line</span>
                    <textarea className="ae-input ae-textarea" name="responsibilities" rows={2} />
                  </label>
                  <label className="ae-check">
                    <input type="checkbox" name="approvalRequired" />
                    <span>Activation requires owner approval</span>
                  </label>
                  <button className="ae-button ae-button--primary" type="submit" disabled={busy}>
                    Save SOP
                  </button>
                </form>
              </div>
            </section>
            <section className="ae-card">
              <div className="ae-card__body">
                <h2 className="ae-section-title">SOP library</h2>
                <div className="ae-operations__list">
                  {overview.sops.map((sop) => (
                    <div className="ae-operations__project" key={sop.id}>
                      <div className="ae-operations__row">
                        <div>
                          <strong>{sop.title}</strong>
                          <p className="ae-muted">
                            {sop.kind} · version {sop.version} · {sop.steps.length} step(s)
                          </p>
                        </div>
                        <StatusPill tone={tone(sop.status)}>{sop.status}</StatusPill>
                      </div>
                      <div className="ae-operations__actions">
                        {sop.status === 'draft' || sop.status === 'under_review' ? (
                          <button
                            className="ae-button ae-button--small"
                            disabled={busy}
                            onClick={() =>
                              void run(async () => {
                                await api.post(
                                  `/api/business-operations/organisations/${orgId}/approvals`,
                                  {
                                    entityType: 'sop',
                                    entityId: sop.id,
                                    action: 'sop.activate',
                                    summary: `Activate SOP ${sop.title}.`,
                                  },
                                );
                                await reload();
                                setMessage('SOP approval requested.');
                              })
                            }
                          >
                            Request activation approval
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </section>
        ) : null}

        {tab === 'performance' ? (
          <section className="ae-operations__stack">
            <div className="ae-operations__split">
              <section className="ae-card">
                <div className="ae-card__body">
                  <h2 className="ae-section-title">Define a KPI</h2>
                  <p className="ae-muted">
                    Every KPI has an explicit source, calculation and period. Missing data is shown
                    as unavailable.
                  </p>
                  <form
                    className="ae-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      const values = data(form);
                      void run(async () => {
                        await api.post(`/api/business-operations/organisations/${orgId}/kpis`, {
                          name: text(values, 'name'),
                          metricKey: text(values, 'metricKey'),
                          period: text(values, 'period'),
                          targetValue: text(values, 'target')
                            ? Number(text(values, 'target'))
                            : null,
                        });
                        form.reset();
                        await reload();
                        setMessage('KPI definition saved with its data source and calculation.');
                      });
                    }}
                  >
                    <label className="ae-field">
                      <span className="ae-field__label">KPI name</span>
                      <input
                        className="ae-input"
                        name="name"
                        placeholder="Defaults to the metric label"
                      />
                    </label>
                    <label className="ae-field">
                      <span className="ae-field__label">Metric</span>
                      <select className="ae-input" name="metricKey" defaultValue="revenue_recorded">
                        {Object.entries(KPI_METADATA).map(([key, metadata]) => (
                          <option key={key} value={key}>
                            {metadata.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="ae-grid ae-grid--two">
                      <label className="ae-field">
                        <span className="ae-field__label">Period</span>
                        <select className="ae-input" name="period" defaultValue="month">
                          <option value="month">Month</option>
                          <option value="quarter">Quarter</option>
                          <option value="year">Year</option>
                          <option value="all">All time</option>
                        </select>
                      </label>
                      <label className="ae-field">
                        <span className="ae-field__label">Target</span>
                        <input className="ae-input" name="target" type="number" step="0.01" />
                      </label>
                    </div>
                    <button className="ae-button ae-button--primary" type="submit" disabled={busy}>
                      Define KPI
                    </button>
                  </form>
                  <button
                    className="ae-button"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await api.post(`/api/business-operations/organisations/${orgId}/reports`, {
                          reportType: 'weekly_management',
                        });
                        await reload();
                        setMessage('Operational report generated from stored records.');
                      })
                    }
                  >
                    Generate management report
                  </button>
                </div>
              </section>
              <section className="ae-card">
                <div className="ae-card__body">
                  <h2 className="ae-section-title">KPI results</h2>
                  {overview.kpiResults.length === 0 ? (
                    <p className="ae-muted">No KPI has been defined.</p>
                  ) : (
                    <div className="ae-operations__list">
                      {overview.kpiResults.map((result: KpiResult) => (
                        <div className="ae-operations__project" key={result.definition.id}>
                          <div className="ae-operations__row">
                            <div>
                              <strong>{result.definition.name}</strong>
                              <p className="ae-muted">
                                {result.definition.source} · {result.definition.period}
                              </p>
                            </div>
                            <StatusPill tone={result.available ? 'positive' : 'warning'}>
                              {result.available ? `${result.value} ${result.unit}` : 'Unavailable'}
                            </StatusPill>
                          </div>
                          <p className="ae-muted">{result.detail}</p>
                          <button
                            className="ae-button ae-button--small"
                            disabled={busy}
                            onClick={() =>
                              void run(async () => {
                                await api.post(
                                  `/api/business-operations/kpis/${result.definition.id}/compute`,
                                );
                                await reload();
                                setMessage('KPI snapshot recorded.');
                              })
                            }
                          >
                            Record snapshot
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            </div>
            <section className="ae-card">
              <div className="ae-card__body">
                <h2 className="ae-section-title">Operational reports</h2>
                {overview.reports.length === 0 ? (
                  <p className="ae-muted">No report has been generated.</p>
                ) : (
                  <div className="ae-operations__list">
                    {overview.reports.map((report) => (
                      <details className="ae-operations__report" key={report.id}>
                        <summary>
                          {report.reportType.replaceAll('_', ' ')} · {report.createdAt.slice(0, 10)}
                        </summary>
                        <pre>{report.markdown}</pre>
                      </details>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </section>
        ) : null}
        {children}
      </div>
    </div>
  );
}
