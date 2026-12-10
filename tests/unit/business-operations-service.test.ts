// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createBusinessOperationsRepository,
  createBusinessOperationsService,
  type BusinessOperationsService,
} from '@/lib/modules/business-operations';
import { createPlanningService, createSqlitePlanRepository } from '@/lib/modules/planning';
import type { WaterflowBus } from '@/lib/modules/waterflow/bus';

const OWNER = 'owner-operations-test';
const OTHER = 'other-operations-test';
const NOW = '2026-12-08T10:00:00.000Z';

let db: DatabaseSync;
let service: BusinessOperationsService;

const bus = { publish: () => Promise.resolve(undefined) } as unknown as WaterflowBus;

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  const operations = createBusinessOperationsRepository({ db, now: () => NOW });
  const planningRepository = createSqlitePlanRepository({ db, now: () => NOW });
  const planning = createPlanningService({
    repository: planningRepository,
    bus,
    now: () => new Date(NOW),
  });
  service = createBusinessOperationsService({
    repository: operations,
    planningRepository,
    planning,
    bus,
    now: () => new Date(NOW),
  });
});

afterEach(() => {
  db.close();
});

async function organisation() {
  return service.createOrganisation(OWNER, {
    name: 'A E Labs',
    industry: 'Software',
    country: 'Nigeria',
    currency: 'NGN',
    stage: 'solo',
    objectives: ['Ship a reliable assistant'],
  });
}

describe('business operations service', () => {
  it('creates an owner-scoped organisation with an executive department and owner role', async () => {
    const created = await organisation();
    const overview = await service.overview(OWNER);
    expect(overview.organisation?.id).toBe(created.id);
    expect(overview.departments).toHaveLength(1);
    expect(overview.departments[0]?.kind).toBe('executive');
    expect(overview.roles).toHaveLength(1);
    expect(overview.roles[0]?.isOwnerRole).toBe(true);
    expect(overview.roles[0]?.permissions).toContain('finance.write');
    expect((await service.overview(OTHER)).organisation).toBeNull();
    expect((await service.status(OWNER)).storage.state).toBe('ready');
  });

  it('creates a department with a department-scoped default role', async () => {
    const org = await organisation();
    const department = await service.createDepartment(OWNER, org.id, {
      name: 'Operations',
      kind: 'operations',
      objectives: ['Run daily delivery'],
    });
    expect(department.defaultRoleId).not.toBeNull();
    const overview = await service.overview(OWNER, org.id);
    const role = overview.roles.find((entry) => entry.id === department.defaultRoleId);
    expect(role?.departmentId).toBe(department.id);
    expect(role?.permissions).toContain('project.manage');
  });

  it('links project tasks to planning and records explicit task completion', async () => {
    const org = await organisation();
    const project = await service.createProject(OWNER, org.id, {
      name: 'Launch operations',
      objective: 'Prepare the first operational launch',
      tasks: [
        { title: 'Draft launch checklist' },
        { title: 'Review supplier contract', approvalRequired: true },
      ],
    });
    expect(project.tasks).toHaveLength(2);
    expect(project.tasks[0]?.status).toBe('pending');
    expect(project.tasks[1]?.approvalStatus).toBe('pending');
    const first = project.tasks[0];
    if (!first) throw new Error('missing task');
    const updated = await service.updateProjectTask(OWNER, project.id, first.id, {
      status: 'completed',
    });
    expect(updated.tasks.find((task) => task.id === first.id)?.status).toBe('completed');
    expect(updated.progress).toBe(50);
    const second = project.tasks[1];
    if (!second) throw new Error('missing task');
    await expect(
      service.updateProjectTask(OWNER, project.id, second.id, { status: 'completed' }),
    ).rejects.toThrow(/approved decision/i);
  });

  it('activates a budget only after the owner approves the linked planning decision', async () => {
    const org = await organisation();
    const budget = await service.createBudget(OWNER, org.id, {
      name: 'First quarter',
      periodStart: '2026-01-01',
      periodEnd: '2026-03-31',
      currency: 'NGN',
      lines: [{ category: 'Software', plannedMinor: 500_000 }],
    });
    expect(budget.status).toBe('draft');
    const request = await service.requestApproval(
      OWNER,
      org.id,
      'budget',
      budget.id,
      'budget.activate',
      'Activate the first quarter budget.',
    );
    const approval = request.plan.approvals[0];
    if (!approval) throw new Error('missing approval');
    const decision = await service.decideApproval(OWNER, request.plan.id, approval.id, 'approved');
    expect(decision.applied).toBe('Budget activated.');
    const overview = await service.overview(OWNER, org.id);
    expect(overview.budgets.find((entry) => entry.id === budget.id)?.status).toBe('active');
  });

  it('reports unavailable KPI data instead of inventing a zero', async () => {
    const org = await organisation();
    const kpi = await service.createKpi(OWNER, org.id, {
      name: 'Recorded revenue',
      metricKey: 'revenue_recorded',
      period: 'month',
    });
    const result = await service.computeKpi(OWNER, kpi.id);
    expect(result.available).toBe(false);
    expect(result.value).toBeNull();
    expect(result.detail).toContain('unavailable');
  });

  it('records manual unverified finance entries and computes a real KPI from them', async () => {
    const org = await organisation();
    await service.createFinancialEntry(OWNER, org.id, {
      kind: 'revenue',
      category: 'Consulting',
      amountMinor: 250_000,
      currency: 'NGN',
      occurredOn: '2026-12-07',
      description: 'Manual invoice record',
    });
    const kpi = await service.createKpi(OWNER, org.id, {
      name: 'Recorded revenue',
      metricKey: 'revenue_recorded',
      period: 'month',
    });
    const result = await service.computeKpi(OWNER, kpi.id);
    expect(result.available).toBe(true);
    expect(result.value).toBe(2_500);
    const overview = await service.overview(OWNER, org.id);
    expect(overview.financialEntries[0]?.source).toBe('manual');
    expect(overview.financialEntries[0]?.verification).toBe('unverified');
  });

  it('preserves SOP version history on material changes', async () => {
    const org = await organisation();
    const sop = await service.createSop(OWNER, org.id, {
      kind: 'procedure',
      title: 'Customer refund procedure',
      purpose: 'Handle refunds consistently.',
      steps: [
        {
          title: 'Verify the order',
          instructions: 'Check the receipt.',
          roleId: null,
          approvalRequired: false,
        },
      ],
      responsibilities: ['Support lead'],
    });
    expect(sop.version).toBe(1);
    const updated = await service.updateSop(OWNER, sop.id, {
      steps: [
        {
          title: 'Verify the order',
          instructions: 'Check the receipt.',
          roleId: null,
          approvalRequired: false,
        },
        {
          title: 'Approve refund',
          instructions: 'Owner approval is required.',
          roleId: null,
          approvalRequired: true,
        },
      ],
      changeNote: 'Add owner approval.',
    });
    expect(updated.version).toBe(2);
    const versions = await service.listSopVersions(OWNER, sop.id);
    expect(versions.map((entry) => entry.version)).toEqual([2, 1]);
  });

  it('requires a resolution before a ticket can be resolved', async () => {
    const org = await organisation();
    const ticket = await service.createSupportTicket(OWNER, org.id, {
      subject: 'Refund request',
      description: 'Customer requested a refund.',
      category: 'billing',
      priority: 'high',
    });
    await expect(
      service.updateSupportTicket(OWNER, ticket.id, { status: 'resolved' }),
    ).rejects.toThrow(/resolution is required/i);
    const resolved = await service.updateSupportTicket(OWNER, ticket.id, {
      status: 'resolved',
      resolution: 'Refund approved and recorded manually.',
    });
    expect(resolved.status).toBe('resolved');
    expect(resolved.resolution).toContain('Refund approved');
  });
});
