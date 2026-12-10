/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the repository contract stays Promise-based. */
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';

import type {
  ApprovalReferenceRecord,
  BudgetLine,
  BusinessBudgetRecord,
  BusinessBudgetRevisionRecord,
  BusinessDepartmentRecord,
  BusinessOperationsRepository,
  BusinessOperationsStatus,
  BusinessOrganisationRecord,
  BusinessProjectRecord,
  BusinessResponsibilityRecord,
  BusinessRoleRecord,
  BusinessSopRecord,
  BusinessTaskAssignmentRecord,
  BusinessTeamRecord,
  BusinessWorkflowRecord,
  CandidateRecord,
  CrmContactRecord,
  CrmInteractionRecord,
  FinanceAuditRecord,
  FinanceCreditNoteRecord,
  FinanceForecastRecord,
  FinanceInvoiceLineRecord,
  FinanceInvoicePaymentRecord,
  FinanceInvoiceRecord,
  FinanceRecurringCostRecord,
  FinancialEntryRecord,
  HiringPlanRecord,
  KpiDefinitionRecord,
  KpiSnapshotRecord,
  OnboardingChecklistRecord,
  OperationalReportRecord,
  PerformanceReviewRecord,
  SalesOpportunityRecord,
  SopVersionRecord,
  SupportNoteRecord,
  SupportTicketRecord,
  TrainingRecordRecord,
  WorkflowStep,
  SopStep,
} from './types';

type Row = Record<string, unknown>;

function text(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function requiredText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function numberValue(value: unknown): number {
  return typeof value === 'number' ? value : Number(value ?? 0);
}

function nullableNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

function bool(value: unknown): boolean {
  return numberValue(value) === 1;
}

function stringArray(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === 'string')
      : [];
  } catch {
    return [];
  }
}

function arrayValue(value: unknown): unknown[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function objectValue(value: unknown): Record<string, unknown> {
  if (typeof value !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function workflowSteps(value: unknown): WorkflowStep[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object',
      )
      .map((entry) => ({
        title: requiredText(entry.title),
        ownerRoleId: text(entry.ownerRoleId),
        description: requiredText(entry.description),
        approvalRequired: entry.approvalRequired === true,
      }))
      .filter((entry) => entry.title.length > 0);
  } catch {
    return [];
  }
}

function sopSteps(value: unknown): SopStep[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object',
      )
      .map((entry) => ({
        title: requiredText(entry.title),
        instructions: requiredText(entry.instructions),
        roleId: text(entry.roleId),
        approvalRequired: entry.approvalRequired === true,
      }))
      .filter((entry) => entry.title.length > 0);
  } catch {
    return [];
  }
}

function budgetLines(value: unknown): BudgetLine[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object',
      )
      .map((entry) => ({
        category: requiredText(entry.category),
        plannedMinor: numberValue(entry.plannedMinor),
      }))
      .filter((entry) => entry.category.length > 0);
  } catch {
    return [];
  }
}

function json(value: unknown): string {
  return JSON.stringify(value ?? null);
}

function serialise(value: unknown): unknown {
  if (Array.isArray(value) || (value !== null && typeof value === 'object')) return json(value);
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

function organisation(row: Row): BusinessOrganisationRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    name: requiredText(row.name),
    legalName: text(row.legal_name),
    industry: text(row.industry),
    country: text(row.country),
    currency: requiredText(row.currency) || 'NGN',
    timezone: requiredText(row.timezone) || 'Africa/Lagos',
    stage: requiredText(row.stage) as BusinessOrganisationRecord['stage'],
    description: requiredText(row.description),
    objectives: stringArray(row.objectives_json),
    status: requiredText(row.status) as BusinessOrganisationRecord['status'],
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function department(row: Row): BusinessDepartmentRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    name: requiredText(row.name),
    kind: requiredText(row.kind) as BusinessDepartmentRecord['kind'],
    purpose: requiredText(row.purpose),
    objectives: stringArray(row.objectives_json),
    status: requiredText(row.status) as BusinessDepartmentRecord['status'],
    defaultRoleId: text(row.default_role_id),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function team(row: Row): BusinessTeamRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    departmentId: requiredText(row.department_id),
    name: requiredText(row.name),
    purpose: requiredText(row.purpose),
    status: requiredText(row.status) as BusinessTeamRecord['status'],
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function role(row: Row): BusinessRoleRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    departmentId: text(row.department_id),
    name: requiredText(row.name),
    purpose: requiredText(row.purpose),
    permissions: stringArray(row.permissions_json) as BusinessRoleRecord['permissions'],
    isOwnerRole: bool(row.is_owner_role),
    status: requiredText(row.status) as BusinessRoleRecord['status'],
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function responsibility(row: Row): BusinessResponsibilityRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    departmentId: requiredText(row.department_id),
    roleId: text(row.role_id),
    title: requiredText(row.title),
    description: requiredText(row.description),
    status: requiredText(row.status) as BusinessResponsibilityRecord['status'],
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function project(row: Row): BusinessProjectRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    departmentId: text(row.department_id),
    name: requiredText(row.name),
    objective: requiredText(row.objective),
    status: requiredText(row.status) as BusinessProjectRecord['status'],
    planId: requiredText(row.plan_id),
    dueAt: text(row.due_at),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function assignment(row: Row): BusinessTaskAssignmentRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    projectId: requiredText(row.project_id),
    planId: requiredText(row.plan_id),
    taskId: requiredText(row.task_id),
    roleId: text(row.role_id),
    dueAt: text(row.due_at),
    status: requiredText(row.status) as BusinessTaskAssignmentRecord['status'],
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function workflow(row: Row): BusinessWorkflowRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    departmentId: requiredText(row.department_id),
    name: requiredText(row.name),
    objective: requiredText(row.objective),
    status: requiredText(row.status) as BusinessWorkflowRecord['status'],
    steps: workflowSteps(row.steps_json),
    sopId: text(row.sop_id),
    approvalRequired: bool(row.approval_required),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function sop(row: Row): BusinessSopRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    departmentId: text(row.department_id),
    kind: requiredText(row.kind) as BusinessSopRecord['kind'],
    title: requiredText(row.title),
    purpose: requiredText(row.purpose),
    status: requiredText(row.status) as BusinessSopRecord['status'],
    version: numberValue(row.version),
    steps: sopSteps(row.steps_json),
    responsibilities: stringArray(row.responsibilities_json),
    approvalRequired: bool(row.approval_required),
    reviewDueAt: text(row.review_due_at),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function sopVersion(row: Row): SopVersionRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    sopId: requiredText(row.sop_id),
    version: numberValue(row.version),
    snapshot: objectValue(row.snapshot_json),
    changeNote: requiredText(row.change_note),
    createdAt: requiredText(row.created_at),
  };
}

function contact(row: Row): CrmContactRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    departmentId: text(row.department_id),
    kind: requiredText(row.kind) as CrmContactRecord['kind'],
    name: requiredText(row.name),
    company: text(row.company),
    email: text(row.email),
    phone: text(row.phone),
    source: text(row.source),
    notes: requiredText(row.notes),
    status: requiredText(row.status) as CrmContactRecord['status'],
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function interaction(row: Row): CrmInteractionRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    contactId: requiredText(row.contact_id),
    kind: requiredText(row.kind) as CrmInteractionRecord['kind'],
    summary: requiredText(row.summary),
    occurredAt: requiredText(row.occurred_at),
    dueAt: text(row.due_at),
    planId: text(row.plan_id),
    taskId: text(row.task_id),
    status: requiredText(row.status) as CrmInteractionRecord['status'],
    createdAt: requiredText(row.created_at),
  };
}

function opportunity(row: Row): SalesOpportunityRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    contactId: text(row.contact_id),
    name: requiredText(row.name),
    stage: requiredText(row.stage) as SalesOpportunityRecord['stage'],
    valueMinor: nullableNumber(row.value_minor),
    currency: requiredText(row.currency) || 'NGN',
    probability: numberValue(row.probability),
    expectedCloseAt: text(row.expected_close_at),
    notes: requiredText(row.notes),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function budget(row: Row): BusinessBudgetRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    departmentId: text(row.department_id),
    projectId: text(row.project_id),
    campaignId: text(row.campaign_id),
    scope: (requiredText(row.scope) || 'organisation') as BusinessBudgetRecord['scope'],
    name: requiredText(row.name),
    periodStart: requiredText(row.period_start),
    periodEnd: requiredText(row.period_end),
    currency: requiredText(row.currency) || 'NGN',
    lines: budgetLines(row.lines_json),
    status: requiredText(row.status) as BusinessBudgetRecord['status'],
    approvalRequired: bool(row.approval_required),
    thresholdPercent: numberValue(row.threshold_percent) || 80,
    version: numberValue(row.version) || 1,
    approvedAt: text(row.approved_at),
    approvedBy: text(row.approved_by),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function financialEntry(row: Row): FinancialEntryRecord {
  const kind = requiredText(row.kind) as FinancialEntryRecord['kind'];
  const amountMinor = numberValue(row.amount_minor);
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    departmentId: text(row.department_id),
    budgetId: text(row.budget_id),
    kind,
    entryType: (requiredText(row.entry_type) ||
      (kind === 'revenue' ? 'income' : 'operating_expense')) as FinancialEntryRecord['entryType'],
    provenance: (requiredText(row.provenance) || 'manual') as FinancialEntryRecord['provenance'],
    category: requiredText(row.category),
    vendor: text(row.vendor),
    customerId: text(row.customer_id),
    campaignId: text(row.campaign_id),
    costCentre: text(row.cost_centre),
    amountMinor,
    baseAmountMinor:
      row.base_amount_minor === null || row.base_amount_minor === undefined
        ? amountMinor
        : numberValue(row.base_amount_minor),
    currency: requiredText(row.currency) || 'NGN',
    exchangeRate: nullableNumber(row.exchange_rate),
    exchangeRateSource: text(row.exchange_rate_source),
    occurredOn: requiredText(row.occurred_on),
    dueOn: text(row.due_on),
    settledOn: text(row.settled_on),
    description: requiredText(row.description),
    evidenceRef: text(row.evidence_ref),
    sourceRef: text(row.source_ref),
    source: requiredText(row.source) as FinancialEntryRecord['source'],
    verification: requiredText(row.verification) as FinancialEntryRecord['verification'],
    reversesEntryId: text(row.reverses_entry_id),
    idempotencyKey: text(row.idempotency_key),
    createdBy: requiredText(row.created_by) || 'owner',
    updatedBy: requiredText(row.updated_by) || 'owner',
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function invoiceLine(row: Row): FinanceInvoiceLineRecord {
  return {
    id: requiredText(row.id),
    invoiceId: requiredText(row.invoice_id),
    description: requiredText(row.description),
    quantity: numberValue(row.quantity),
    unitAmountMinor: numberValue(row.unit_amount_minor),
    taxRateBps: numberValue(row.tax_rate_bps),
    subtotalMinor: numberValue(row.subtotal_minor),
    taxMinor: numberValue(row.tax_minor),
    totalMinor: numberValue(row.total_minor),
    sortOrder: numberValue(row.sort_order),
  };
}

function invoice(row: Row): FinanceInvoiceRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    customerId: text(row.customer_id),
    campaignId: text(row.campaign_id),
    documentType: requiredText(row.document_type) as FinanceInvoiceRecord['documentType'],
    number: requiredText(row.number),
    status: requiredText(row.status) as FinanceInvoiceRecord['status'],
    issueOn: requiredText(row.issue_on),
    dueOn: requiredText(row.due_on),
    currency: requiredText(row.currency),
    subtotalMinor: numberValue(row.subtotal_minor),
    taxMinor: numberValue(row.tax_minor),
    totalMinor: numberValue(row.total_minor),
    paidMinor: numberValue(row.paid_minor),
    creditedMinor: numberValue(row.credited_minor),
    balanceMinor: numberValue(row.balance_minor),
    notes: requiredText(row.notes),
    paymentTerms: requiredText(row.payment_terms),
    recipient: text(row.recipient),
    version: numberValue(row.version) || 1,
    payloadHash: requiredText(row.payload_hash),
    approvedExecutionId: text(row.approved_execution_id),
    approvedAt: text(row.approved_at),
    sentAt: text(row.sent_at),
    voidedAt: text(row.voided_at),
    idempotencyKey: text(row.idempotency_key),
    createdBy: requiredText(row.created_by) || 'owner',
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
    lines: [],
  };
}

function invoicePayment(row: Row): FinanceInvoicePaymentRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    invoiceId: requiredText(row.invoice_id),
    amountMinor: numberValue(row.amount_minor),
    currency: requiredText(row.currency),
    paidOn: requiredText(row.paid_on),
    method: requiredText(row.method),
    reference: text(row.reference),
    verification: requiredText(row.verification) as FinanceInvoicePaymentRecord['verification'],
    idempotencyKey: requiredText(row.idempotency_key),
    recordedBy: requiredText(row.recorded_by),
    createdAt: requiredText(row.created_at),
  };
}

function creditNote(row: Row): FinanceCreditNoteRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    invoiceId: requiredText(row.invoice_id),
    number: requiredText(row.number),
    amountMinor: numberValue(row.amount_minor),
    currency: requiredText(row.currency),
    reason: requiredText(row.reason),
    status: requiredText(row.status) as FinanceCreditNoteRecord['status'],
    version: numberValue(row.version) || 1,
    payloadHash: requiredText(row.payload_hash),
    approvedExecutionId: text(row.approved_execution_id),
    appliedAt: text(row.applied_at),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function recurringCost(row: Row): FinanceRecurringCostRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    departmentId: text(row.department_id),
    budgetId: text(row.budget_id),
    vendor: requiredText(row.vendor),
    category: requiredText(row.category),
    costCentre: text(row.cost_centre),
    description: requiredText(row.description),
    expectedAmountMinor: numberValue(row.expected_amount_minor),
    currency: requiredText(row.currency),
    frequency: requiredText(row.frequency) as FinanceRecurringCostRecord['frequency'],
    nextDueOn: requiredText(row.next_due_on),
    status: requiredText(row.status) as FinanceRecurringCostRecord['status'],
    scheduleId: text(row.schedule_id),
    lastMatchedEntryId: text(row.last_matched_entry_id),
    lastMatchedOn: text(row.last_matched_on),
    version: numberValue(row.version) || 1,
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function budgetRevision(row: Row): BusinessBudgetRevisionRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    budgetId: requiredText(row.budget_id),
    version: numberValue(row.version),
    reason: requiredText(row.reason),
    previousLines: budgetLines(row.previous_lines_json),
    proposedLines: budgetLines(row.proposed_lines_json),
    proposedThresholdPercent: numberValue(row.proposed_threshold_percent),
    status: requiredText(row.status) as BusinessBudgetRevisionRecord['status'],
    payloadHash: requiredText(row.payload_hash),
    approvedExecutionId: text(row.approved_execution_id),
    approvedAt: text(row.approved_at),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function forecast(row: Row): FinanceForecastRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    horizonMonths: numberValue(row.horizon_months),
    currency: requiredText(row.currency),
    method: requiredText(row.method),
    confidence: requiredText(row.confidence) as FinanceForecastRecord['confidence'],
    assumptions: stringArray(row.assumptions_json),
    warnings: stringArray(row.warnings_json),
    historical: arrayValue(row.historical_json) as FinanceForecastRecord['historical'],
    scenarios: arrayValue(row.scenarios_json) as FinanceForecastRecord['scenarios'],
    inputEntryCount: numberValue(row.input_entry_count),
    dataStart: requiredText(row.data_start),
    dataEnd: requiredText(row.data_end),
    generatedAt: requiredText(row.generated_at),
  };
}

function financeAudit(row: Row): FinanceAuditRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    entityType: requiredText(row.entity_type),
    entityId: requiredText(row.entity_id),
    action: requiredText(row.action),
    detail: objectValue(row.detail_json),
    createdBy: requiredText(row.created_by),
    createdAt: requiredText(row.created_at),
  };
}

function supportTicket(row: Row): SupportTicketRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    departmentId: text(row.department_id),
    contactId: text(row.contact_id),
    subject: requiredText(row.subject),
    description: requiredText(row.description),
    category: requiredText(row.category) || 'general',
    priority: requiredText(row.priority) as SupportTicketRecord['priority'],
    status: requiredText(row.status) as SupportTicketRecord['status'],
    assigneeRoleId: text(row.assignee_role_id),
    resolution: text(row.resolution),
    feedbackRating: nullableNumber(row.feedback_rating),
    feedbackNote: text(row.feedback_note),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function supportNote(row: Row): SupportNoteRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    ticketId: requiredText(row.ticket_id),
    kind: requiredText(row.kind) as SupportNoteRecord['kind'],
    body: requiredText(row.body),
    author: requiredText(row.author),
    createdAt: requiredText(row.created_at),
  };
}

function hiringPlan(row: Row): HiringPlanRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    departmentId: text(row.department_id),
    roleTitle: requiredText(row.role_title),
    headcount: numberValue(row.headcount),
    status: requiredText(row.status) as HiringPlanRecord['status'],
    targetDate: text(row.target_date),
    responsibilities: stringArray(row.responsibilities_json),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function candidate(row: Row): CandidateRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    hiringPlanId: requiredText(row.hiring_plan_id),
    name: requiredText(row.name),
    email: text(row.email),
    stage: requiredText(row.stage) as CandidateRecord['stage'],
    notes: requiredText(row.notes),
    consentBasis: text(row.consent_basis),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function onboarding(row: Row): OnboardingChecklistRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    departmentId: text(row.department_id),
    roleId: text(row.role_id),
    name: requiredText(row.name),
    steps: stringArray(row.steps_json),
    status: requiredText(row.status) as OnboardingChecklistRecord['status'],
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function training(row: Row): TrainingRecordRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    roleId: text(row.role_id),
    title: requiredText(row.title),
    status: requiredText(row.status) as TrainingRecordRecord['status'],
    completedAt: text(row.completed_at),
    notes: requiredText(row.notes),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function performanceReview(row: Row): PerformanceReviewRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    roleId: text(row.role_id),
    period: requiredText(row.period),
    template: objectValue(row.template_json),
    status: requiredText(row.status) as PerformanceReviewRecord['status'],
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function kpi(row: Row): KpiDefinitionRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    departmentId: text(row.department_id),
    name: requiredText(row.name),
    metricKey: requiredText(row.metric_key) as KpiDefinitionRecord['metricKey'],
    source: requiredText(row.source),
    calculation: requiredText(row.calculation),
    period: requiredText(row.period) as KpiDefinitionRecord['period'],
    unit: requiredText(row.unit),
    targetValue: nullableNumber(row.target_value),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function report(row: Row): OperationalReportRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    reportType: requiredText(row.report_type) as OperationalReportRecord['reportType'],
    periodStart: requiredText(row.period_start),
    periodEnd: requiredText(row.period_end),
    markdown: requiredText(row.markdown),
    data: objectValue(row.data_json),
    createdAt: requiredText(row.created_at),
  };
}

function approvalReference(row: Row): ApprovalReferenceRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    entityType: requiredText(row.entity_type) as ApprovalReferenceRecord['entityType'],
    entityId: requiredText(row.entity_id),
    action: requiredText(row.action),
    planId: requiredText(row.plan_id),
    taskId: requiredText(row.task_id),
    approvalId: requiredText(row.approval_id),
    createdAt: requiredText(row.created_at),
  };
}

export interface BusinessOperationsRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
}

export function createBusinessOperationsRepository(
  options: BusinessOperationsRepositoryOptions = {},
): BusinessOperationsRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());

  function one(sql: string, params: unknown[]): Row | null {
    return (db.prepare(sql).get(...(params as never[])) as Row | undefined) ?? null;
  }

  function all(sql: string, params: unknown[]): Row[] {
    return db.prepare(sql).all(...(params as never[]));
  }

  function updateRow(
    table: string,
    ownerId: string,
    id: string,
    patch: Record<string, unknown>,
    mapping: Record<string, string>,
  ): boolean {
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [key, column] of Object.entries(mapping)) {
      if (patch[key] === undefined) continue;
      sets.push(`${column} = ?`);
      values.push(serialise(patch[key]));
    }
    if (sets.length === 0) return false;
    sets.push('updated_at = ?');
    values.push(now(), ownerId, id);
    db.prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE owner_id = ? AND id = ?`).run(
      ...(values as never[]),
    );
    return true;
  }

  function loadInvoice(row: Row): FinanceInvoiceRecord {
    const result = invoice(row);
    result.lines = all(
      'SELECT * FROM finance_invoice_lines WHERE invoice_id = ? ORDER BY sort_order ASC',
      [result.id],
    ).map(invoiceLine);
    return result;
  }

  return {
    async describe(ownerId) {
      try {
        const organisations = numberValue(
          one('SELECT COUNT(*) AS count FROM business_organisations WHERE owner_id = ?', [ownerId])
            ?.count,
        );
        const departments = numberValue(
          one('SELECT COUNT(*) AS count FROM business_departments WHERE owner_id = ?', [ownerId])
            ?.count,
        );
        const projects = numberValue(
          one('SELECT COUNT(*) AS count FROM business_projects WHERE owner_id = ?', [ownerId])
            ?.count,
        );
        const openSupportTickets = numberValue(
          one(
            "SELECT COUNT(*) AS count FROM business_support_tickets WHERE owner_id = ? AND status NOT IN ('resolved', 'closed')",
            [ownerId],
          )?.count,
        );
        const pendingApprovals = numberValue(
          one(
            `SELECT COUNT(*) AS count FROM business_approval_references r
             JOIN task_approvals a ON a.id = r.approval_id AND a.owner_id = r.owner_id
             WHERE r.owner_id = ? AND a.status = 'pending'`,
            [ownerId],
          )?.count,
        );
        return {
          storage: { state: 'ready', detail: 'Business operations storage is available.' },
          organisations,
          departments,
          projects,
          openSupportTickets,
          pendingApprovals,
          detail:
            organisations === 0
              ? 'Create an organisation to begin organising departments and operations.'
              : 'Business operations storage is ready.',
        };
      } catch {
        return {
          storage: { state: 'error', detail: 'Business operations storage could not be read.' },
          organisations: 0,
          departments: 0,
          projects: 0,
          openSupportTickets: 0,
          pendingApprovals: 0,
          detail: 'Business operations storage is unavailable.',
        };
      }
    },

    async listOrganisations(ownerId) {
      return all(
        "SELECT * FROM business_organisations WHERE owner_id = ? AND status = 'active' ORDER BY created_at DESC",
        [ownerId],
      ).map(organisation);
    },
    async getOrganisation(ownerId, id) {
      const row = one('SELECT * FROM business_organisations WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? organisation(row) : null;
    },
    async createOrganisation(ownerId, record) {
      db.prepare(
        `INSERT INTO business_organisations
          (id, owner_id, name, legal_name, industry, country, currency, timezone, stage,
           description, objectives_json, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.name,
        record.legalName,
        record.industry,
        record.country,
        record.currency,
        record.timezone,
        record.stage,
        record.description,
        json(record.objectives),
        record.status,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getOrganisation(ownerId, record.id))!;
    },
    async updateOrganisation(ownerId, id, patch) {
      updateRow('business_organisations', ownerId, id, patch, {
        name: 'name',
        legalName: 'legal_name',
        industry: 'industry',
        country: 'country',
        currency: 'currency',
        timezone: 'timezone',
        stage: 'stage',
        description: 'description',
        objectives: 'objectives_json',
        status: 'status',
      });
      return this.getOrganisation(ownerId, id);
    },

    async listDepartments(ownerId, organisationId) {
      return all(
        "SELECT * FROM business_departments WHERE owner_id = ? AND organisation_id = ? AND status != 'archived' ORDER BY created_at ASC",
        [ownerId, organisationId],
      ).map(department);
    },
    async getDepartment(ownerId, id) {
      const row = one('SELECT * FROM business_departments WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? department(row) : null;
    },
    async createDepartment(ownerId, record) {
      db.prepare(
        `INSERT INTO business_departments
          (id, owner_id, organisation_id, name, kind, purpose, objectives_json, status,
           default_role_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.name,
        record.kind,
        record.purpose,
        json(record.objectives),
        record.status,
        record.defaultRoleId,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getDepartment(ownerId, record.id))!;
    },
    async updateDepartment(ownerId, id, patch) {
      updateRow('business_departments', ownerId, id, patch, {
        name: 'name',
        purpose: 'purpose',
        objectives: 'objectives_json',
        status: 'status',
        defaultRoleId: 'default_role_id',
      });
      return this.getDepartment(ownerId, id);
    },

    async listTeams(ownerId, organisationId) {
      return all(
        "SELECT * FROM business_teams WHERE owner_id = ? AND organisation_id = ? AND status = 'active' ORDER BY name",
        [ownerId, organisationId],
      ).map(team);
    },
    async createTeam(ownerId, record) {
      db.prepare(
        `INSERT INTO business_teams
          (id, owner_id, organisation_id, department_id, name, purpose, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.departmentId,
        record.name,
        record.purpose,
        record.status,
        record.createdAt,
        record.updatedAt,
      );
      const row = one('SELECT * FROM business_teams WHERE owner_id = ? AND id = ?', [
        ownerId,
        record.id,
      ]);
      return team(row!);
    },
    async listRoles(ownerId, organisationId) {
      return all(
        "SELECT * FROM business_roles WHERE owner_id = ? AND organisation_id = ? AND status = 'active' ORDER BY created_at ASC",
        [ownerId, organisationId],
      ).map(role);
    },
    async getRole(ownerId, id) {
      const row = one('SELECT * FROM business_roles WHERE owner_id = ? AND id = ?', [ownerId, id]);
      return row ? role(row) : null;
    },
    async createRole(ownerId, record) {
      db.prepare(
        `INSERT INTO business_roles
          (id, owner_id, organisation_id, department_id, name, purpose, permissions_json,
           is_owner_role, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.departmentId,
        record.name,
        record.purpose,
        json(record.permissions),
        record.isOwnerRole ? 1 : 0,
        record.status,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getRole(ownerId, record.id))!;
    },
    async listResponsibilities(ownerId, organisationId) {
      return all(
        "SELECT * FROM business_responsibilities WHERE owner_id = ? AND organisation_id = ? AND status = 'active' ORDER BY created_at ASC",
        [ownerId, organisationId],
      ).map(responsibility);
    },
    async createResponsibility(ownerId, record) {
      db.prepare(
        `INSERT INTO business_responsibilities
          (id, owner_id, organisation_id, department_id, role_id, title, description, status,
           created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.departmentId,
        record.roleId,
        record.title,
        record.description,
        record.status,
        record.createdAt,
        record.updatedAt,
      );
      const row = one('SELECT * FROM business_responsibilities WHERE owner_id = ? AND id = ?', [
        ownerId,
        record.id,
      ]);
      return responsibility(row!);
    },

    async listProjects(ownerId, organisationId) {
      return all(
        'SELECT * FROM business_projects WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(project);
    },
    async getProject(ownerId, id) {
      const row = one('SELECT * FROM business_projects WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? project(row) : null;
    },
    async createProject(ownerId, record) {
      db.prepare(
        `INSERT INTO business_projects
          (id, owner_id, organisation_id, department_id, name, objective, status, plan_id,
           due_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.departmentId,
        record.name,
        record.objective,
        record.status,
        record.planId,
        record.dueAt,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getProject(ownerId, record.id))!;
    },
    async updateProject(ownerId, id, patch) {
      updateRow('business_projects', ownerId, id, patch, {
        name: 'name',
        objective: 'objective',
        status: 'status',
        dueAt: 'due_at',
      });
      return this.getProject(ownerId, id);
    },
    async listTaskAssignments(ownerId, projectId) {
      return all(
        'SELECT * FROM business_task_assignments WHERE owner_id = ? AND project_id = ? ORDER BY created_at ASC',
        [ownerId, projectId],
      ).map(assignment);
    },
    async upsertTaskAssignment(ownerId, record) {
      db.prepare(
        `INSERT INTO business_task_assignments
          (id, owner_id, organisation_id, project_id, plan_id, task_id, role_id, due_at,
           status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (owner_id, project_id, task_id) DO UPDATE SET
           role_id = excluded.role_id,
           due_at = excluded.due_at,
           status = excluded.status,
           updated_at = excluded.updated_at`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.projectId,
        record.planId,
        record.taskId,
        record.roleId,
        record.dueAt,
        record.status,
        record.createdAt,
        record.updatedAt,
      );
      const row = one(
        'SELECT * FROM business_task_assignments WHERE owner_id = ? AND project_id = ? AND task_id = ?',
        [ownerId, record.projectId, record.taskId],
      );
      return assignment(row!);
    },

    async listWorkflows(ownerId, organisationId) {
      return all(
        "SELECT * FROM business_workflows WHERE owner_id = ? AND organisation_id = ? AND status != 'archived' ORDER BY created_at DESC",
        [ownerId, organisationId],
      ).map(workflow);
    },
    async getWorkflow(ownerId, id) {
      const row = one('SELECT * FROM business_workflows WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? workflow(row) : null;
    },
    async createWorkflow(ownerId, record) {
      db.prepare(
        `INSERT INTO business_workflows
          (id, owner_id, organisation_id, department_id, name, objective, status, steps_json,
           sop_id, approval_required, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.departmentId,
        record.name,
        record.objective,
        record.status,
        json(record.steps),
        record.sopId,
        record.approvalRequired ? 1 : 0,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getWorkflow(ownerId, record.id))!;
    },
    async updateWorkflow(ownerId, id, patch) {
      updateRow('business_workflows', ownerId, id, patch, {
        name: 'name',
        objective: 'objective',
        status: 'status',
        steps: 'steps_json',
        sopId: 'sop_id',
        approvalRequired: 'approval_required',
      });
      return this.getWorkflow(ownerId, id);
    },

    async listSops(ownerId, organisationId) {
      return all(
        "SELECT * FROM business_sops WHERE owner_id = ? AND organisation_id = ? AND status != 'archived' ORDER BY created_at DESC",
        [ownerId, organisationId],
      ).map(sop);
    },
    async getSop(ownerId, id) {
      const row = one('SELECT * FROM business_sops WHERE owner_id = ? AND id = ?', [ownerId, id]);
      return row ? sop(row) : null;
    },
    async createSop(ownerId, record) {
      db.prepare(
        `INSERT INTO business_sops
          (id, owner_id, organisation_id, department_id, kind, title, purpose, status, version,
           steps_json, responsibilities_json, approval_required, review_due_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.departmentId,
        record.kind,
        record.title,
        record.purpose,
        record.status,
        record.version,
        json(record.steps),
        json(record.responsibilities),
        record.approvalRequired ? 1 : 0,
        record.reviewDueAt,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getSop(ownerId, record.id))!;
    },
    async updateSop(ownerId, id, patch) {
      updateRow('business_sops', ownerId, id, patch, {
        title: 'title',
        purpose: 'purpose',
        status: 'status',
        version: 'version',
        steps: 'steps_json',
        responsibilities: 'responsibilities_json',
        approvalRequired: 'approval_required',
        reviewDueAt: 'review_due_at',
      });
      return this.getSop(ownerId, id);
    },
    async createSopVersion(ownerId, record) {
      db.prepare(
        `INSERT INTO business_sop_versions
          (id, owner_id, sop_id, version, snapshot_json, change_note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.sopId,
        record.version,
        json(record.snapshot),
        record.changeNote,
        record.createdAt,
      );
      return record;
    },
    async listSopVersions(ownerId, sopId) {
      return all(
        'SELECT * FROM business_sop_versions WHERE owner_id = ? AND sop_id = ? ORDER BY version DESC',
        [ownerId, sopId],
      ).map(sopVersion);
    },

    async listContacts(ownerId, organisationId) {
      return all(
        "SELECT * FROM business_crm_contacts WHERE owner_id = ? AND organisation_id = ? AND status = 'active' ORDER BY created_at DESC",
        [ownerId, organisationId],
      ).map(contact);
    },
    async getContact(ownerId, id) {
      const row = one('SELECT * FROM business_crm_contacts WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? contact(row) : null;
    },
    async createContact(ownerId, record) {
      db.prepare(
        `INSERT INTO business_crm_contacts
          (id, owner_id, organisation_id, department_id, kind, name, company, email, phone,
           source, notes, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.departmentId,
        record.kind,
        record.name,
        record.company,
        record.email,
        record.phone,
        record.source,
        record.notes,
        record.status,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getContact(ownerId, record.id))!;
    },
    async updateContact(ownerId, id, patch) {
      updateRow('business_crm_contacts', ownerId, id, patch, {
        kind: 'kind',
        name: 'name',
        company: 'company',
        email: 'email',
        phone: 'phone',
        source: 'source',
        notes: 'notes',
        status: 'status',
      });
      return this.getContact(ownerId, id);
    },
    async listInteractions(ownerId, organisationId) {
      return all(
        'SELECT * FROM business_crm_interactions WHERE owner_id = ? AND organisation_id = ? ORDER BY occurred_at DESC LIMIT 200',
        [ownerId, organisationId],
      ).map(interaction);
    },
    async createInteraction(ownerId, record) {
      db.prepare(
        `INSERT INTO business_crm_interactions
          (id, owner_id, organisation_id, contact_id, kind, summary, occurred_at, due_at,
           plan_id, task_id, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.contactId,
        record.kind,
        record.summary,
        record.occurredAt,
        record.dueAt,
        record.planId,
        record.taskId,
        record.status,
        record.createdAt,
      );
      return record;
    },
    async listOpportunities(ownerId, organisationId) {
      return all(
        'SELECT * FROM business_sales_opportunities WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(opportunity);
    },
    async getOpportunity(ownerId, id) {
      const row = one('SELECT * FROM business_sales_opportunities WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? opportunity(row) : null;
    },
    async createOpportunity(ownerId, record) {
      db.prepare(
        `INSERT INTO business_sales_opportunities
          (id, owner_id, organisation_id, contact_id, name, stage, value_minor, currency,
           probability, expected_close_at, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.contactId,
        record.name,
        record.stage,
        record.valueMinor,
        record.currency,
        record.probability,
        record.expectedCloseAt,
        record.notes,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getOpportunity(ownerId, record.id))!;
    },
    async updateOpportunity(ownerId, id, patch) {
      updateRow('business_sales_opportunities', ownerId, id, patch, {
        name: 'name',
        stage: 'stage',
        valueMinor: 'value_minor',
        currency: 'currency',
        probability: 'probability',
        expectedCloseAt: 'expected_close_at',
        notes: 'notes',
      });
      return this.getOpportunity(ownerId, id);
    },

    async listBudgets(ownerId, organisationId) {
      return all(
        'SELECT * FROM business_budgets WHERE owner_id = ? AND organisation_id = ? ORDER BY period_start DESC',
        [ownerId, organisationId],
      ).map(budget);
    },
    async getBudget(ownerId, id) {
      const row = one('SELECT * FROM business_budgets WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? budget(row) : null;
    },
    async createBudget(ownerId, record) {
      db.prepare(
        `INSERT INTO business_budgets
          (id, owner_id, organisation_id, department_id, project_id, campaign_id, scope,
           name, period_start, period_end, currency, lines_json, status, approval_required,
           threshold_percent, version, approved_at, approved_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.departmentId,
        record.projectId,
        record.campaignId,
        record.scope,
        record.name,
        record.periodStart,
        record.periodEnd,
        record.currency,
        json(record.lines),
        record.status,
        record.approvalRequired ? 1 : 0,
        record.thresholdPercent,
        record.version,
        record.approvedAt,
        record.approvedBy,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getBudget(ownerId, record.id))!;
    },
    async updateBudget(ownerId, id, patch) {
      updateRow('business_budgets', ownerId, id, patch, {
        departmentId: 'department_id',
        projectId: 'project_id',
        campaignId: 'campaign_id',
        scope: 'scope',
        name: 'name',
        periodStart: 'period_start',
        periodEnd: 'period_end',
        currency: 'currency',
        lines: 'lines_json',
        status: 'status',
        approvalRequired: 'approval_required',
        thresholdPercent: 'threshold_percent',
        version: 'version',
        approvedAt: 'approved_at',
        approvedBy: 'approved_by',
      });
      return this.getBudget(ownerId, id);
    },
    async listFinancialEntries(ownerId, organisationId) {
      return all(
        'SELECT * FROM business_financial_entries WHERE owner_id = ? AND organisation_id = ? ORDER BY occurred_on DESC, created_at DESC LIMIT 500',
        [ownerId, organisationId],
      ).map(financialEntry);
    },
    async createFinancialEntry(ownerId, record) {
      db.prepare(
        `INSERT INTO business_financial_entries
          (id, owner_id, organisation_id, department_id, budget_id, kind, entry_type,
           provenance, category, vendor, customer_id, campaign_id, cost_centre, amount_minor,
           base_amount_minor, currency, exchange_rate, exchange_rate_source, occurred_on,
           due_on, settled_on, description, evidence_ref, source_ref, source, verification,
           reverses_entry_id, idempotency_key, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.departmentId,
        record.budgetId,
        record.kind,
        record.entryType,
        record.provenance,
        record.category,
        record.vendor,
        record.customerId,
        record.campaignId,
        record.costCentre,
        record.amountMinor,
        record.baseAmountMinor,
        record.currency,
        record.exchangeRate,
        record.exchangeRateSource,
        record.occurredOn,
        record.dueOn,
        record.settledOn,
        record.description,
        record.evidenceRef,
        record.sourceRef,
        record.source,
        record.verification,
        record.reversesEntryId,
        record.idempotencyKey,
        record.createdBy,
        record.updatedBy,
        record.createdAt,
        record.updatedAt,
      );
      return record;
    },

    async getFinancialEntry(ownerId, id) {
      const row = one('SELECT * FROM business_financial_entries WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? financialEntry(row) : null;
    },

    async findFinancialEntryByIdempotency(ownerId, organisationId, idempotencyKey) {
      const row = one(
        `SELECT * FROM business_financial_entries
         WHERE owner_id = ? AND organisation_id = ? AND idempotency_key = ?`,
        [ownerId, organisationId, idempotencyKey],
      );
      return row ? financialEntry(row) : null;
    },
    async updateFinancialEntryVerification(ownerId, id, verification, provenance, updatedBy) {
      db.prepare(
        `UPDATE business_financial_entries
         SET verification = ?, provenance = ?, updated_by = ?, updated_at = ?
         WHERE owner_id = ? AND id = ?`,
      ).run(verification, provenance, updatedBy, now(), ownerId, id);
      return this.getFinancialEntry(ownerId, id);
    },

    async listInvoices(ownerId, organisationId) {
      return all(
        'SELECT * FROM finance_invoices WHERE owner_id = ? AND organisation_id = ? ORDER BY issue_on DESC, created_at DESC LIMIT 200',
        [ownerId, organisationId],
      ).map(loadInvoice);
    },
    async getInvoice(ownerId, id) {
      const row = one('SELECT * FROM finance_invoices WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? loadInvoice(row) : null;
    },
    async findInvoiceByIdempotency(ownerId, organisationId, idempotencyKey) {
      const row = one(
        `SELECT * FROM finance_invoices
         WHERE owner_id = ? AND organisation_id = ? AND idempotency_key = ?`,
        [ownerId, organisationId, idempotencyKey],
      );
      return row ? loadInvoice(row) : null;
    },
    async createInvoice(ownerId, record, lines) {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(
          `INSERT INTO finance_invoices
            (id, owner_id, organisation_id, customer_id, campaign_id, document_type, number,
             status, issue_on, due_on, currency, subtotal_minor, tax_minor, total_minor,
             paid_minor, credited_minor, balance_minor, notes, payment_terms, recipient,
             version, payload_hash, approved_execution_id, approved_at, sent_at, voided_at,
             idempotency_key, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          record.id,
          ownerId,
          record.organisationId,
          record.customerId,
          record.campaignId,
          record.documentType,
          record.number,
          record.status,
          record.issueOn,
          record.dueOn,
          record.currency,
          record.subtotalMinor,
          record.taxMinor,
          record.totalMinor,
          record.paidMinor,
          record.creditedMinor,
          record.balanceMinor,
          record.notes,
          record.paymentTerms,
          record.recipient,
          record.version,
          record.payloadHash,
          record.approvedExecutionId,
          record.approvedAt,
          record.sentAt,
          record.voidedAt,
          record.idempotencyKey,
          record.createdBy,
          record.createdAt,
          record.updatedAt,
        );
        const insertLine = db.prepare(
          `INSERT INTO finance_invoice_lines
            (id, invoice_id, description, quantity, unit_amount_minor, tax_rate_bps,
             subtotal_minor, tax_minor, total_minor, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const line of lines) {
          insertLine.run(
            line.id,
            record.id,
            line.description,
            line.quantity,
            line.unitAmountMinor,
            line.taxRateBps,
            line.subtotalMinor,
            line.taxMinor,
            line.totalMinor,
            line.sortOrder,
          );
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return (await this.getInvoice(ownerId, record.id))!;
    },
    async updateInvoice(ownerId, id, patch) {
      updateRow('finance_invoices', ownerId, id, patch, {
        status: 'status',
        issueOn: 'issue_on',
        dueOn: 'due_on',
        currency: 'currency',
        subtotalMinor: 'subtotal_minor',
        taxMinor: 'tax_minor',
        totalMinor: 'total_minor',
        paidMinor: 'paid_minor',
        creditedMinor: 'credited_minor',
        balanceMinor: 'balance_minor',
        notes: 'notes',
        paymentTerms: 'payment_terms',
        recipient: 'recipient',
        version: 'version',
        payloadHash: 'payload_hash',
        approvedExecutionId: 'approved_execution_id',
        approvedAt: 'approved_at',
        sentAt: 'sent_at',
        voidedAt: 'voided_at',
      });
      return this.getInvoice(ownerId, id);
    },

    async listInvoicePayments(ownerId, invoiceId) {
      return all(
        'SELECT * FROM finance_invoice_payments WHERE owner_id = ? AND invoice_id = ? ORDER BY paid_on DESC, created_at DESC',
        [ownerId, invoiceId],
      ).map(invoicePayment);
    },
    async findInvoicePaymentByIdempotency(ownerId, invoiceId, idempotencyKey) {
      const row = one(
        `SELECT * FROM finance_invoice_payments
         WHERE owner_id = ? AND invoice_id = ? AND idempotency_key = ?`,
        [ownerId, invoiceId, idempotencyKey],
      );
      return row ? invoicePayment(row) : null;
    },
    async recordInvoicePayment(ownerId, payment, invoicePatch) {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(
          `INSERT INTO finance_invoice_payments
            (id, owner_id, organisation_id, invoice_id, amount_minor, currency, paid_on,
             method, reference, verification, idempotency_key, recorded_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          payment.id,
          ownerId,
          payment.organisationId,
          payment.invoiceId,
          payment.amountMinor,
          payment.currency,
          payment.paidOn,
          payment.method,
          payment.reference,
          payment.verification,
          payment.idempotencyKey,
          payment.recordedBy,
          payment.createdAt,
        );
        updateRow('finance_invoices', ownerId, payment.invoiceId, invoicePatch, {
          status: 'status',
          paidMinor: 'paid_minor',
          creditedMinor: 'credited_minor',
          balanceMinor: 'balance_minor',
          version: 'version',
          payloadHash: 'payload_hash',
        });
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return this.getInvoice(ownerId, payment.invoiceId);
    },

    async listCreditNotes(ownerId, organisationId) {
      return all(
        'SELECT * FROM finance_credit_notes WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(creditNote);
    },
    async getCreditNote(ownerId, id) {
      const row = one('SELECT * FROM finance_credit_notes WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? creditNote(row) : null;
    },
    async createCreditNote(ownerId, record) {
      db.prepare(
        `INSERT INTO finance_credit_notes
          (id, owner_id, organisation_id, invoice_id, number, amount_minor, currency, reason,
           status, version, payload_hash, approved_execution_id, applied_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.invoiceId,
        record.number,
        record.amountMinor,
        record.currency,
        record.reason,
        record.status,
        record.version,
        record.payloadHash,
        record.approvedExecutionId,
        record.appliedAt,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getCreditNote(ownerId, record.id))!;
    },
    async applyCreditNote(ownerId, id, executionId, invoicePatch) {
      const note = await this.getCreditNote(ownerId, id);
      if (!note) return null;
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(
          `UPDATE finance_credit_notes
           SET status = 'applied', approved_execution_id = ?, applied_at = ?, updated_at = ?
           WHERE owner_id = ? AND id = ?`,
        ).run(executionId, now(), now(), ownerId, id);
        updateRow('finance_invoices', ownerId, note.invoiceId, invoicePatch, {
          status: 'status',
          creditedMinor: 'credited_minor',
          balanceMinor: 'balance_minor',
          version: 'version',
          payloadHash: 'payload_hash',
        });
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return this.getCreditNote(ownerId, id);
    },

    async listRecurringCosts(ownerId, organisationId) {
      return all(
        'SELECT * FROM finance_recurring_costs WHERE owner_id = ? AND organisation_id = ? ORDER BY next_due_on ASC',
        [ownerId, organisationId],
      ).map(recurringCost);
    },
    async getRecurringCost(ownerId, id) {
      const row = one('SELECT * FROM finance_recurring_costs WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? recurringCost(row) : null;
    },
    async createRecurringCost(ownerId, record) {
      db.prepare(
        `INSERT INTO finance_recurring_costs
          (id, owner_id, organisation_id, department_id, budget_id, vendor, category,
           cost_centre, description, expected_amount_minor, currency, frequency, next_due_on,
           status, schedule_id, last_matched_entry_id, last_matched_on, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.departmentId,
        record.budgetId,
        record.vendor,
        record.category,
        record.costCentre,
        record.description,
        record.expectedAmountMinor,
        record.currency,
        record.frequency,
        record.nextDueOn,
        record.status,
        record.scheduleId,
        record.lastMatchedEntryId,
        record.lastMatchedOn,
        record.version,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getRecurringCost(ownerId, record.id))!;
    },
    async updateRecurringCost(ownerId, id, patch) {
      updateRow('finance_recurring_costs', ownerId, id, patch, {
        vendor: 'vendor',
        category: 'category',
        costCentre: 'cost_centre',
        description: 'description',
        expectedAmountMinor: 'expected_amount_minor',
        currency: 'currency',
        frequency: 'frequency',
        nextDueOn: 'next_due_on',
        status: 'status',
        scheduleId: 'schedule_id',
        lastMatchedEntryId: 'last_matched_entry_id',
        lastMatchedOn: 'last_matched_on',
        version: 'version',
      });
      return this.getRecurringCost(ownerId, id);
    },
    async matchRecurringCost(ownerId, id, entryId, matchedOn) {
      db.prepare(
        `UPDATE finance_recurring_costs
         SET last_matched_entry_id = ?, last_matched_on = ?, updated_at = ?
         WHERE owner_id = ? AND id = ?`,
      ).run(entryId, matchedOn, now(), ownerId, id);
      return this.getRecurringCost(ownerId, id);
    },

    async listBudgetRevisions(ownerId, organisationId) {
      return all(
        'SELECT * FROM business_budget_revisions WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(budgetRevision);
    },
    async getBudgetRevision(ownerId, id) {
      const row = one('SELECT * FROM business_budget_revisions WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? budgetRevision(row) : null;
    },
    async createBudgetRevision(ownerId, record) {
      db.prepare(
        `INSERT INTO business_budget_revisions
          (id, owner_id, organisation_id, budget_id, version, reason, previous_lines_json,
           proposed_lines_json, proposed_threshold_percent, status, payload_hash,
           approved_execution_id, approved_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.budgetId,
        record.version,
        record.reason,
        json(record.previousLines),
        json(record.proposedLines),
        record.proposedThresholdPercent,
        record.status,
        record.payloadHash,
        record.approvedExecutionId,
        record.approvedAt,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getBudgetRevision(ownerId, record.id))!;
    },
    async applyBudgetRevision(ownerId, revisionId, executionId, budgetPatch) {
      const revision = await this.getBudgetRevision(ownerId, revisionId);
      if (!revision) return null;
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(
          `UPDATE business_budget_revisions
           SET status = 'approved', approved_execution_id = ?, approved_at = ?, updated_at = ?
           WHERE owner_id = ? AND id = ?`,
        ).run(executionId, now(), now(), ownerId, revisionId);
        updateRow('business_budgets', ownerId, revision.budgetId, budgetPatch, {
          lines: 'lines_json',
          thresholdPercent: 'threshold_percent',
          version: 'version',
          approvedAt: 'approved_at',
          approvedBy: 'approved_by',
          status: 'status',
        });
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return this.getBudgetRevision(ownerId, revisionId);
    },

    async createFinanceForecast(ownerId, record) {
      db.prepare(
        `INSERT INTO finance_forecasts
          (id, owner_id, organisation_id, horizon_months, currency, method, confidence,
           assumptions_json, warnings_json, historical_json, scenarios_json, input_entry_count,
           data_start, data_end, generated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.horizonMonths,
        record.currency,
        record.method,
        record.confidence,
        json(record.assumptions),
        json(record.warnings),
        json(record.historical),
        json(record.scenarios),
        record.inputEntryCount,
        record.dataStart,
        record.dataEnd,
        record.generatedAt,
      );
      return record;
    },
    async listFinanceForecasts(ownerId, organisationId) {
      return all(
        'SELECT * FROM finance_forecasts WHERE owner_id = ? AND organisation_id = ? ORDER BY generated_at DESC LIMIT 50',
        [ownerId, organisationId],
      ).map(forecast);
    },
    async createFinanceAudit(ownerId, record) {
      db.prepare(
        `INSERT INTO finance_audit_events
          (id, owner_id, organisation_id, entity_type, entity_id, action, detail_json,
           created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.entityType,
        record.entityId,
        record.action,
        json(record.detail),
        record.createdBy,
        record.createdAt,
      );
      return record;
    },
    async listFinanceAudit(ownerId, organisationId) {
      return all(
        'SELECT * FROM finance_audit_events WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC LIMIT 200',
        [ownerId, organisationId],
      ).map(financeAudit);
    },

    async listSupportTickets(ownerId, organisationId) {
      return all(
        'SELECT * FROM business_support_tickets WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(supportTicket);
    },
    async getSupportTicket(ownerId, id) {
      const row = one('SELECT * FROM business_support_tickets WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? supportTicket(row) : null;
    },
    async createSupportTicket(ownerId, record) {
      db.prepare(
        `INSERT INTO business_support_tickets
          (id, owner_id, organisation_id, department_id, contact_id, subject, description,
           category, priority, status, assignee_role_id, resolution, feedback_rating,
           feedback_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.departmentId,
        record.contactId,
        record.subject,
        record.description,
        record.category,
        record.priority,
        record.status,
        record.assigneeRoleId,
        record.resolution,
        record.feedbackRating,
        record.feedbackNote,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getSupportTicket(ownerId, record.id))!;
    },
    async updateSupportTicket(ownerId, id, patch) {
      updateRow('business_support_tickets', ownerId, id, patch, {
        status: 'status',
        priority: 'priority',
        assigneeRoleId: 'assignee_role_id',
        resolution: 'resolution',
        feedbackRating: 'feedback_rating',
        feedbackNote: 'feedback_note',
      });
      return this.getSupportTicket(ownerId, id);
    },
    async listSupportNotes(ownerId, organisationId) {
      return all(
        'SELECT * FROM business_support_notes WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC LIMIT 500',
        [ownerId, organisationId],
      ).map(supportNote);
    },
    async createSupportNote(ownerId, record) {
      db.prepare(
        `INSERT INTO business_support_notes
          (id, owner_id, organisation_id, ticket_id, kind, body, author, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.ticketId,
        record.kind,
        record.body,
        record.author,
        record.createdAt,
      );
      return record;
    },

    async listHiringPlans(ownerId, organisationId) {
      return all(
        'SELECT * FROM business_hiring_plans WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(hiringPlan);
    },
    async getHiringPlan(ownerId, id) {
      const row = one('SELECT * FROM business_hiring_plans WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? hiringPlan(row) : null;
    },
    async createHiringPlan(ownerId, record) {
      db.prepare(
        `INSERT INTO business_hiring_plans
          (id, owner_id, organisation_id, department_id, role_title, headcount, status,
           target_date, responsibilities_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.departmentId,
        record.roleTitle,
        record.headcount,
        record.status,
        record.targetDate,
        json(record.responsibilities),
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getHiringPlan(ownerId, record.id))!;
    },
    async listCandidates(ownerId, organisationId) {
      return all(
        'SELECT * FROM business_candidates WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(candidate);
    },
    async getCandidate(ownerId, id) {
      const row = one('SELECT * FROM business_candidates WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? candidate(row) : null;
    },
    async createCandidate(ownerId, record) {
      db.prepare(
        `INSERT INTO business_candidates
          (id, owner_id, organisation_id, hiring_plan_id, name, email, stage, notes,
           consent_basis, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.hiringPlanId,
        record.name,
        record.email,
        record.stage,
        record.notes,
        record.consentBasis,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getCandidate(ownerId, record.id))!;
    },
    async updateCandidate(ownerId, id, patch) {
      updateRow('business_candidates', ownerId, id, patch, {
        stage: 'stage',
        notes: 'notes',
        consentBasis: 'consent_basis',
      });
      return this.getCandidate(ownerId, id);
    },
    async listOnboarding(ownerId, organisationId) {
      return all(
        'SELECT * FROM business_onboarding_checklists WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(onboarding);
    },
    async createOnboarding(ownerId, record) {
      db.prepare(
        `INSERT INTO business_onboarding_checklists
          (id, owner_id, organisation_id, department_id, role_id, name, steps_json, status,
           created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.departmentId,
        record.roleId,
        record.name,
        json(record.steps),
        record.status,
        record.createdAt,
        record.updatedAt,
      );
      const row = one(
        'SELECT * FROM business_onboarding_checklists WHERE owner_id = ? AND id = ?',
        [ownerId, record.id],
      );
      return onboarding(row!);
    },
    async listTraining(ownerId, organisationId) {
      return all(
        'SELECT * FROM business_training_records WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(training);
    },
    async createTraining(ownerId, record) {
      db.prepare(
        `INSERT INTO business_training_records
          (id, owner_id, organisation_id, role_id, title, status, completed_at, notes,
           created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.roleId,
        record.title,
        record.status,
        record.completedAt,
        record.notes,
        record.createdAt,
        record.updatedAt,
      );
      return record;
    },
    async listPerformanceReviews(ownerId, organisationId) {
      return all(
        'SELECT * FROM business_performance_reviews WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(performanceReview);
    },
    async createPerformanceReview(ownerId, record) {
      db.prepare(
        `INSERT INTO business_performance_reviews
          (id, owner_id, organisation_id, role_id, period, template_json, status,
           created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.roleId,
        record.period,
        json(record.template),
        record.status,
        record.createdAt,
        record.updatedAt,
      );
      return record;
    },

    async listKpis(ownerId, organisationId) {
      return all(
        'SELECT * FROM business_kpi_definitions WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at ASC',
        [ownerId, organisationId],
      ).map(kpi);
    },
    async getKpi(ownerId, id) {
      const row = one('SELECT * FROM business_kpi_definitions WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? kpi(row) : null;
    },
    async createKpi(ownerId, record) {
      db.prepare(
        `INSERT INTO business_kpi_definitions
          (id, owner_id, organisation_id, department_id, name, metric_key, source,
           calculation, period, unit, target_value, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.departmentId,
        record.name,
        record.metricKey,
        record.source,
        record.calculation,
        record.period,
        record.unit,
        record.targetValue,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getKpi(ownerId, record.id))!;
    },
    async createKpiSnapshot(ownerId, record) {
      db.prepare(
        `INSERT INTO business_kpi_snapshots
          (id, owner_id, organisation_id, kpi_id, period_start, period_end, value, available,
           detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.kpiId,
        record.periodStart,
        record.periodEnd,
        record.value,
        record.available ? 1 : 0,
        record.detail,
        record.createdAt,
      );
      return record;
    },
    async listReports(ownerId, organisationId) {
      return all(
        'SELECT * FROM business_operational_reports WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC LIMIT 100',
        [ownerId, organisationId],
      ).map(report);
    },
    async createReport(ownerId, record) {
      db.prepare(
        `INSERT INTO business_operational_reports
          (id, owner_id, organisation_id, report_type, period_start, period_end, markdown,
           data_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.reportType,
        record.periodStart,
        record.periodEnd,
        record.markdown,
        json(record.data),
        record.createdAt,
      );
      return record;
    },

    async listApprovals(ownerId, organisationId) {
      return all(
        'SELECT * FROM business_approval_references WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(approvalReference);
    },
    async createApprovalReference(ownerId, record) {
      db.prepare(
        `INSERT INTO business_approval_references
          (id, owner_id, organisation_id, entity_type, entity_id, action, plan_id, task_id,
           approval_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.entityType,
        record.entityId,
        record.action,
        record.planId,
        record.taskId,
        record.approvalId,
        record.createdAt,
      );
      return record;
    },
    async getApprovalReference(ownerId, planId, approvalId) {
      const row = one(
        'SELECT * FROM business_approval_references WHERE owner_id = ? AND plan_id = ? AND approval_id = ?',
        [ownerId, planId, approvalId],
      );
      return row ? approvalReference(row) : null;
    },
  };
}

let cached: BusinessOperationsRepository | null = null;

export function getBusinessOperationsRepository(): BusinessOperationsRepository {
  cached ??= createBusinessOperationsRepository();
  return cached;
}

export function resetBusinessOperationsRepositoryForTests(): void {
  cached = null;
}

export type { BusinessOperationsRepository } from './types';
export type { BusinessOperationsStatus, KpiSnapshotRecord };
