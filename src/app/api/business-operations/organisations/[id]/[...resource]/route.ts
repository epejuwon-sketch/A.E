import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessOperationsErrorResponse, requireBusinessOperationsSession } from '../../../http';
import {
  createBudgetSchema,
  createContactSchema,
  createDepartmentSchema,
  createFinancialEntrySchema,
  createHiringPlanSchema,
  createKpiSchema,
  createOnboardingSchema,
  createPerformanceReviewSchema,
  createProjectSchema,
  createReportSchema,
  createOpportunitySchema,
  createResponsibilitySchema,
  createRoleSchema,
  createSopSchema,
  createSupportTicketSchema,
  createTeamSchema,
  createTrainingSchema,
  createWorkflowSchema,
  requestApprovalSchema,
} from '../../../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string; resource: string[] }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessOperationsSession();
    const { id: organisationId, resource } = await context.params;
    const key = resource.join('/');
    const service = getBusinessOperationsService();
    if (key === 'departments') {
      const payload = await readJsonBody(request, createDepartmentSchema);
      return noStoreJson(
        {
          department: await service.createDepartment(ownerId, organisationId, payload),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (key === 'roles') {
      const payload = await readJsonBody(request, createRoleSchema);
      return noStoreJson(
        { role: await service.createRole(ownerId, organisationId, payload), requestId: id },
        { status: 201 },
      );
    }
    if (key === 'teams') {
      const payload = await readJsonBody(request, createTeamSchema);
      return noStoreJson(
        { team: await service.createTeam(ownerId, organisationId, payload), requestId: id },
        { status: 201 },
      );
    }
    if (key === 'responsibilities') {
      const payload = await readJsonBody(request, createResponsibilitySchema);
      return noStoreJson(
        {
          responsibility: await service.createResponsibility(ownerId, organisationId, payload),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (key === 'projects') {
      const payload = await readJsonBody(request, createProjectSchema);
      return noStoreJson(
        { project: await service.createProject(ownerId, organisationId, payload), requestId: id },
        { status: 201 },
      );
    }
    if (key === 'workflows') {
      const payload = await readJsonBody(request, createWorkflowSchema);
      return noStoreJson(
        { workflow: await service.createWorkflow(ownerId, organisationId, payload), requestId: id },
        { status: 201 },
      );
    }
    if (key === 'sops') {
      const payload = await readJsonBody(request, createSopSchema);
      return noStoreJson(
        { sop: await service.createSop(ownerId, organisationId, payload), requestId: id },
        { status: 201 },
      );
    }
    if (key === 'crm/contacts') {
      const payload = await readJsonBody(request, createContactSchema);
      return noStoreJson(
        { contact: await service.createContact(ownerId, organisationId, payload), requestId: id },
        { status: 201 },
      );
    }
    if (key === 'sales/opportunities') {
      const payload = await readJsonBody(request, createOpportunitySchema);
      return noStoreJson(
        {
          opportunity: await service.createOpportunity(ownerId, organisationId, payload),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (key === 'finance/budgets') {
      const payload = await readJsonBody(request, createBudgetSchema);
      return noStoreJson(
        { budget: await service.createBudget(ownerId, organisationId, payload), requestId: id },
        { status: 201 },
      );
    }
    if (key === 'finance/entries') {
      const payload = await readJsonBody(request, createFinancialEntrySchema);
      return noStoreJson(
        {
          entry: await service.createFinancialEntry(ownerId, organisationId, payload),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (key === 'hr/hiring-plans') {
      const payload = await readJsonBody(request, createHiringPlanSchema);
      return noStoreJson(
        {
          hiringPlan: await service.createHiringPlan(ownerId, organisationId, payload),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (key === 'hr/onboarding') {
      const payload = await readJsonBody(request, createOnboardingSchema);
      return noStoreJson(
        {
          onboarding: await service.createOnboarding(ownerId, organisationId, payload),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (key === 'hr/training') {
      const payload = await readJsonBody(request, createTrainingSchema);
      return noStoreJson(
        { training: await service.createTraining(ownerId, organisationId, payload), requestId: id },
        { status: 201 },
      );
    }
    if (key === 'hr/reviews') {
      const payload = await readJsonBody(request, createPerformanceReviewSchema);
      return noStoreJson(
        {
          review: await service.createPerformanceReview(ownerId, organisationId, payload),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (key === 'support/tickets') {
      const payload = await readJsonBody(request, createSupportTicketSchema);
      return noStoreJson(
        {
          ticket: await service.createSupportTicket(ownerId, organisationId, payload),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (key === 'kpis') {
      const payload = await readJsonBody(request, createKpiSchema);
      return noStoreJson(
        { kpi: await service.createKpi(ownerId, organisationId, payload), requestId: id },
        { status: 201 },
      );
    }
    if (key === 'reports') {
      const payload = await readJsonBody(request, createReportSchema);
      return noStoreJson(
        { report: await service.generateReport(ownerId, organisationId, payload), requestId: id },
        { status: 201 },
      );
    }
    if (key === 'approvals') {
      const payload = await readJsonBody(request, requestApprovalSchema);
      const result = await service.requestApproval(
        ownerId,
        organisationId,
        payload.entityType,
        payload.entityId,
        payload.action,
        payload.summary,
      );
      return noStoreJson({ ...result, requestId: id }, { status: 201 });
    }
    return noStoreJson(
      {
        error: { code: 'not_found', message: 'Unknown business operations resource.' },
        requestId: id,
      },
      { status: 404 },
    );
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'organisations.resource');
  }
}
