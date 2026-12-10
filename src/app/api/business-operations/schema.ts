import { z } from 'zod';

const list = z.array(z.string().trim().min(1).max(500)).max(100).optional();

export const createOrganisationSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    legalName: z.string().trim().max(200).nullable().optional(),
    industry: z.string().trim().max(200).nullable().optional(),
    country: z.string().trim().max(200).nullable().optional(),
    currency: z.string().trim().max(10).optional(),
    timezone: z.string().trim().max(100).optional(),
    stage: z.enum(['solo', 'startup', 'growing', 'established']).optional(),
    description: z.string().trim().max(4_000).optional(),
    objectives: list,
  })
  .strict();

export const updateOrganisationSchema = createOrganisationSchema
  .extend({ status: z.enum(['active', 'archived']).optional() })
  .partial()
  .strict();

export const createDepartmentSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    kind: z.enum([
      'executive',
      'finance',
      'marketing',
      'sales',
      'operations',
      'hr',
      'support',
      'product',
      'legal',
      'custom',
    ]),
    purpose: z.string().trim().max(2_000).optional(),
    objectives: list,
  })
  .strict();

export const updateDepartmentSchema = z
  .object({
    name: z.string().trim().min(2).max(200).optional(),
    purpose: z.string().trim().max(2_000).optional(),
    objectives: list,
    status: z.enum(['active', 'paused', 'archived']).optional(),
    defaultRoleId: z.uuid().nullable().optional(),
  })
  .strict();

export const createRoleSchema = z
  .object({
    departmentId: z.uuid().nullable().optional(),
    name: z.string().trim().min(2).max(200),
    purpose: z.string().trim().max(2_000).optional(),
    permissions: z
      .array(
        z.enum([
          'organisation.manage',
          'department.manage',
          'project.manage',
          'workflow.manage',
          'crm.read',
          'crm.write',
          'finance.read',
          'finance.write',
          'hr.read',
          'hr.write',
          'support.read',
          'support.write',
          'sop.read',
          'sop.write',
          'kpi.read',
          'kpi.write',
          'report.generate',
          'approval.request',
        ]),
      )
      .min(1)
      .max(30),
  })
  .strict();

export const createTeamSchema = z
  .object({
    departmentId: z.uuid(),
    name: z.string().trim().min(2).max(200),
    purpose: z.string().trim().max(2_000).optional(),
  })
  .strict();

export const createResponsibilitySchema = z
  .object({
    departmentId: z.uuid(),
    roleId: z.uuid().nullable().optional(),
    title: z.string().trim().min(2).max(300),
    description: z.string().trim().max(2_000).optional(),
  })
  .strict();

const projectTask = z
  .object({
    title: z.string().trim().min(2).max(300),
    description: z.string().trim().max(4_000).optional(),
    dueAt: z.string().trim().max(40).nullable().optional(),
    roleId: z.uuid().nullable().optional(),
    approvalRequired: z.boolean().optional(),
  })
  .strict();

export const createProjectSchema = z
  .object({
    departmentId: z.uuid().nullable().optional(),
    name: z.string().trim().min(2).max(200),
    objective: z.string().trim().min(2).max(2_000),
    dueAt: z.string().trim().max(40).nullable().optional(),
    tasks: z.array(projectTask).min(1).max(50),
  })
  .strict();

export const updateProjectSchema = z
  .object({
    name: z.string().trim().min(2).max(200).optional(),
    objective: z.string().trim().min(2).max(2_000).optional(),
    status: z.enum(['planned', 'active', 'blocked', 'completed', 'cancelled']).optional(),
    dueAt: z.string().trim().max(40).nullable().optional(),
  })
  .strict();

export const updateProjectTaskSchema = z
  .object({
    status: z.enum(['pending', 'ready', 'running', 'blocked', 'completed', 'cancelled']).optional(),
    roleId: z.uuid().nullable().optional(),
    dueAt: z.string().trim().max(40).nullable().optional(),
  })
  .strict();

const workflowStep = z
  .object({
    title: z.string().trim().min(2).max(300),
    ownerRoleId: z.uuid().nullable().optional().default(null),
    description: z.string().trim().max(2_000).optional().default(''),
    approvalRequired: z.boolean().optional().default(false),
  })
  .strict();

export const createWorkflowSchema = z
  .object({
    departmentId: z.uuid(),
    name: z.string().trim().min(2).max(200),
    objective: z.string().trim().max(2_000).optional(),
    steps: z.array(workflowStep).min(1).max(50),
    sopId: z.uuid().nullable().optional(),
    approvalRequired: z.boolean().optional(),
  })
  .strict();

export const updateWorkflowSchema = z
  .object({
    name: z.string().trim().min(2).max(200).optional(),
    objective: z.string().trim().max(2_000).optional(),
    status: z.enum(['draft', 'active', 'paused', 'archived']).optional(),
    steps: z.array(workflowStep).min(1).max(50).optional(),
    sopId: z.uuid().nullable().optional(),
    approvalRequired: z.boolean().optional(),
  })
  .strict();

const sopStep = z
  .object({
    title: z.string().trim().min(2).max(300),
    instructions: z.string().trim().max(4_000).optional().default(''),
    roleId: z.uuid().nullable().optional().default(null),
    approvalRequired: z.boolean().optional().default(false),
  })
  .strict();

export const createSopSchema = z
  .object({
    departmentId: z.uuid().nullable().optional(),
    kind: z.enum(['policy', 'procedure']),
    title: z.string().trim().min(2).max(300),
    purpose: z.string().trim().max(4_000).optional(),
    steps: z.array(sopStep).min(1).max(100),
    responsibilities: list,
    approvalRequired: z.boolean().optional(),
    reviewDueAt: z.string().trim().max(40).nullable().optional(),
  })
  .strict();

export const updateSopSchema = z
  .object({
    title: z.string().trim().min(2).max(300).optional(),
    purpose: z.string().trim().max(4_000).optional(),
    status: z.enum(['draft', 'under_review', 'active', 'archived']).optional(),
    steps: z.array(sopStep).min(1).max(100).optional(),
    responsibilities: list,
    approvalRequired: z.boolean().optional(),
    reviewDueAt: z.string().trim().max(40).nullable().optional(),
    changeNote: z.string().trim().max(1_000).optional(),
  })
  .strict();

export const createContactSchema = z
  .object({
    departmentId: z.uuid().nullable().optional(),
    kind: z.enum(['lead', 'prospect', 'customer', 'partner']),
    name: z.string().trim().min(2).max(200),
    company: z.string().trim().max(200).nullable().optional(),
    email: z.string().trim().max(320).nullable().optional(),
    phone: z.string().trim().max(50).nullable().optional(),
    source: z.string().trim().max(200).nullable().optional(),
    notes: z.string().trim().max(4_000).optional(),
  })
  .strict();

export const updateContactSchema = z
  .object({
    kind: z.enum(['lead', 'prospect', 'customer', 'partner']).optional(),
    name: z.string().trim().min(2).max(200).optional(),
    company: z.string().trim().max(200).nullable().optional(),
    email: z.string().trim().max(320).nullable().optional(),
    phone: z.string().trim().max(50).nullable().optional(),
    source: z.string().trim().max(200).nullable().optional(),
    notes: z.string().trim().max(4_000).optional(),
    status: z.enum(['active', 'archived']).optional(),
  })
  .strict();

export const createInteractionSchema = z
  .object({
    kind: z.enum(['note', 'call', 'meeting', 'email_draft', 'follow_up']),
    summary: z.string().trim().min(2).max(2_000),
    occurredAt: z.string().trim().max(40).optional(),
    dueAt: z.string().trim().max(40).nullable().optional(),
  })
  .strict();

export const createOpportunitySchema = z
  .object({
    contactId: z.uuid().nullable().optional(),
    name: z.string().trim().min(2).max(300),
    stage: z.enum(['new', 'qualified', 'proposal', 'negotiation', 'won', 'lost']).optional(),
    valueMinor: z.number().int().min(0).nullable().optional(),
    currency: z.string().trim().max(10).optional(),
    probability: z.number().int().min(0).max(100).optional(),
    expectedCloseAt: z.string().trim().max(40).nullable().optional(),
    notes: z.string().trim().max(4_000).optional(),
  })
  .strict();

export const updateOpportunitySchema = createOpportunitySchema.partial().strict();

export const createBudgetSchema = z
  .object({
    departmentId: z.uuid().nullable().optional(),
    projectId: z.uuid().nullable().optional(),
    campaignId: z.uuid().nullable().optional(),
    scope: z.enum(['organisation', 'department', 'project', 'campaign']).optional(),
    name: z.string().trim().min(2).max(200),
    periodStart: z.string().trim().min(4).max(40),
    periodEnd: z.string().trim().min(4).max(40),
    currency: z.string().trim().max(10).optional(),
    lines: z
      .array(
        z
          .object({
            category: z.string().trim().min(1).max(200),
            plannedMinor: z.number().int().min(0),
          })
          .strict(),
      )
      .min(1)
      .max(100),
    approvalRequired: z.boolean().optional(),
    thresholdPercent: z.number().int().min(1).max(100).optional(),
  })
  .strict();

export const createFinancialEntrySchema = z
  .object({
    departmentId: z.uuid().nullable().optional(),
    budgetId: z.uuid().nullable().optional(),
    kind: z.enum(['revenue', 'expense']),
    entryType: z
      .enum([
        'income',
        'operating_expense',
        'cost_of_goods',
        'tax',
        'refund',
        'adjustment',
        'capital_expenditure',
      ])
      .optional(),
    provenance: z.enum(['manual', 'imported', 'calculated']).optional(),
    category: z.string().trim().min(1).max(200),
    vendor: z.string().trim().max(200).nullable().optional(),
    customerId: z.uuid().nullable().optional(),
    campaignId: z.uuid().nullable().optional(),
    costCentre: z.string().trim().max(200).nullable().optional(),
    amountMinor: z.number().int().positive(),
    currency: z.string().trim().max(10).optional(),
    exchangeRate: z.number().positive().max(1_000_000).nullable().optional(),
    exchangeRateSource: z.string().trim().max(500).nullable().optional(),
    occurredOn: z.string().trim().min(4).max(40),
    dueOn: z.string().trim().max(40).nullable().optional(),
    settledOn: z.string().trim().max(40).nullable().optional(),
    description: z.string().trim().max(2_000).optional(),
    evidenceRef: z.string().trim().max(1_000).nullable().optional(),
    sourceRef: z.string().trim().max(1_000).nullable().optional(),
    reversesEntryId: z.uuid().nullable().optional(),
    idempotencyKey: z.string().trim().max(200).nullable().optional(),
  })
  .strict();

const invoiceLineSchema = z
  .object({
    description: z.string().trim().min(1).max(500),
    quantity: z.number().int().positive().max(1_000_000),
    unitAmountMinor: z.number().int().min(0).max(1_000_000_000_000),
    taxRateBps: z.number().int().min(0).max(10_000).optional(),
  })
  .strict();

export const createInvoiceSchema = z
  .object({
    documentType: z.enum(['invoice', 'quote']).optional(),
    customerId: z.uuid().nullable().optional(),
    campaignId: z.uuid().nullable().optional(),
    issueOn: z.string().trim().min(4).max(40),
    dueOn: z.string().trim().min(4).max(40),
    currency: z.string().trim().max(10).optional(),
    lines: z.array(invoiceLineSchema).min(1).max(100),
    notes: z.string().trim().max(4_000).optional(),
    paymentTerms: z.string().trim().max(1_000).optional(),
    recipient: z.string().trim().max(320).nullable().optional(),
    idempotencyKey: z.string().trim().max(200).nullable().optional(),
  })
  .strict();

export const recordInvoicePaymentSchema = z
  .object({
    amountMinor: z.number().int().positive(),
    paidOn: z.string().trim().min(4).max(40),
    method: z.string().trim().max(100).optional(),
    reference: z.string().trim().max(500).nullable().optional(),
    idempotencyKey: z.string().trim().min(1).max(200),
  })
  .strict();

export const createCreditNoteSchema = z
  .object({
    amountMinor: z.number().int().positive(),
    reason: z.string().trim().min(2).max(1_000),
  })
  .strict();

export const createRecurringCostSchema = z
  .object({
    departmentId: z.uuid().nullable().optional(),
    budgetId: z.uuid().nullable().optional(),
    vendor: z.string().trim().min(1).max(200),
    category: z.string().trim().min(1).max(200),
    costCentre: z.string().trim().max(200).nullable().optional(),
    description: z.string().trim().max(2_000).optional(),
    expectedAmountMinor: z.number().int().positive(),
    currency: z.string().trim().max(10).optional(),
    frequency: z.enum(['weekly', 'monthly', 'quarterly', 'annual']),
    nextDueOn: z.string().trim().min(4).max(40),
  })
  .strict();

export const updateRecurringCostStatusSchema = z
  .object({ status: z.enum(['active', 'paused', 'cancelled']) })
  .strict();

export const matchRecurringCostSchema = z.object({ entryId: z.uuid() }).strict();

export const proposeBudgetRevisionSchema = z
  .object({
    reason: z.string().trim().min(2).max(1_000),
    thresholdPercent: z.number().int().min(1).max(100).optional(),
    lines: z
      .array(
        z
          .object({
            category: z.string().trim().min(1).max(200),
            plannedMinor: z.number().int().min(0),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();

export const generateForecastSchema = z
  .object({ horizonMonths: z.number().int().min(1).max(24) })
  .strict();

export const generateFinanceReportSchema = z
  .object({
    kind: z.enum([
      'profit_and_loss',
      'revenue_expense',
      'cash_flow',
      'budget_vs_actual',
      'receivables_ageing',
      'recurring_costs',
      'department',
      'project',
    ]),
    periodStart: z.string().trim().min(4).max(40),
    periodEnd: z.string().trim().min(4).max(40),
  })
  .strict();

export const createSupportTicketSchema = z
  .object({
    departmentId: z.uuid().nullable().optional(),
    contactId: z.uuid().nullable().optional(),
    subject: z.string().trim().min(2).max(300),
    description: z.string().trim().max(4_000).optional(),
    category: z.string().trim().max(100).optional(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
    assigneeRoleId: z.uuid().nullable().optional(),
  })
  .strict();

export const updateSupportTicketSchema = z
  .object({
    status: z
      .enum(['open', 'in_progress', 'waiting', 'escalated', 'resolved', 'closed'])
      .optional(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
    assigneeRoleId: z.uuid().nullable().optional(),
    resolution: z.string().trim().max(8_000).nullable().optional(),
    feedbackRating: z.number().int().min(1).max(5).nullable().optional(),
    feedbackNote: z.string().trim().max(4_000).nullable().optional(),
  })
  .strict();

export const createSupportNoteSchema = z
  .object({
    kind: z.enum(['internal', 'response_draft', 'customer_feedback']),
    body: z.string().trim().min(2).max(8_000),
    author: z.string().trim().max(200).optional(),
  })
  .strict();

export const createHiringPlanSchema = z
  .object({
    departmentId: z.uuid().nullable().optional(),
    roleTitle: z.string().trim().min(2).max(200),
    headcount: z.number().int().min(1).max(1_000).optional(),
    status: z.enum(['planned', 'open', 'on_hold', 'closed']).optional(),
    targetDate: z.string().trim().max(40).nullable().optional(),
    responsibilities: list,
  })
  .strict();

export const createCandidateSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    email: z.string().trim().max(320).nullable().optional(),
    stage: z
      .enum(['identified', 'contacted', 'interview', 'offer', 'hired', 'rejected'])
      .optional(),
    notes: z.string().trim().max(4_000).optional(),
    consentBasis: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export const updateCandidateSchema = createCandidateSchema
  .omit({ name: true, email: true })
  .strict();

export const createOnboardingSchema = z
  .object({
    departmentId: z.uuid().nullable().optional(),
    roleId: z.uuid().nullable().optional(),
    name: z.string().trim().min(2).max(300),
    steps: z.array(z.string().trim().min(1).max(500)).min(1).max(100),
  })
  .strict();

export const createTrainingSchema = z
  .object({
    roleId: z.uuid().nullable().optional(),
    title: z.string().trim().min(2).max(300),
    status: z.enum(['planned', 'in_progress', 'completed', 'cancelled']).optional(),
    notes: z.string().trim().max(4_000).optional(),
  })
  .strict();

export const createPerformanceReviewSchema = z
  .object({
    roleId: z.uuid().nullable().optional(),
    period: z.string().trim().min(2).max(100),
    template: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const createKpiSchema = z
  .object({
    departmentId: z.uuid().nullable().optional(),
    name: z.string().trim().max(200).optional().default(''),
    metricKey: z.enum([
      'revenue_recorded',
      'expenses_recorded',
      'budget_variance',
      'sales_pipeline_value',
      'lead_conversion',
      'support_resolution',
      'project_completion',
      'operational_task_completion',
      'marketing_experiment_results',
      'hiring_pipeline_progress',
    ]),
    period: z.enum(['month', 'quarter', 'year', 'all']),
    unit: z.string().trim().max(50).optional(),
    targetValue: z.number().nullable().optional(),
  })
  .strict();

export const createReportSchema = z
  .object({
    reportType: z.enum(['weekly_management', 'department', 'finance', 'sales', 'support']),
    periodStart: z.string().trim().max(40).optional(),
    periodEnd: z.string().trim().max(40).optional(),
  })
  .strict();

export const requestApprovalSchema = z
  .object({
    entityType: z.enum(['budget', 'workflow', 'sop', 'support_response']),
    entityId: z.uuid(),
    action: z.string().trim().min(2).max(200),
    summary: z.string().trim().min(2).max(4_000),
  })
  .strict();

export const approvalDecisionSchema = z
  .object({ decision: z.enum(['approved', 'rejected']) })
  .strict();
