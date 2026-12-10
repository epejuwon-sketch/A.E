export const DEPARTMENT_KINDS = [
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
] as const;
export type DepartmentKind = (typeof DEPARTMENT_KINDS)[number];

export const OPERATION_PERMISSIONS = [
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
] as const;
export type OperationPermission = (typeof OPERATION_PERMISSIONS)[number];

export const ORGANISATION_STAGES = ['solo', 'startup', 'growing', 'established'] as const;
export type OrganisationStage = (typeof ORGANISATION_STAGES)[number];

export const OPERATIONAL_STATUSES = ['active', 'archived'] as const;
export type OperationalStatus = (typeof OPERATIONAL_STATUSES)[number];

export const PROJECT_STATUSES = ['planned', 'active', 'blocked', 'completed', 'cancelled'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const WORKFLOW_STATUSES = ['draft', 'active', 'paused', 'archived'] as const;
export type WorkflowStatus = (typeof WORKFLOW_STATUSES)[number];

export const SOP_STATUSES = ['draft', 'under_review', 'active', 'archived'] as const;
export type SopStatus = (typeof SOP_STATUSES)[number];

export const CRM_CONTACT_KINDS = ['lead', 'prospect', 'customer', 'partner'] as const;
export type CrmContactKind = (typeof CRM_CONTACT_KINDS)[number];

export const SALES_STAGES = ['new', 'qualified', 'proposal', 'negotiation', 'won', 'lost'] as const;
export type SalesStage = (typeof SALES_STAGES)[number];

export const SUPPORT_STATUSES = [
  'open',
  'in_progress',
  'waiting',
  'escalated',
  'resolved',
  'closed',
] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

export const SUPPORT_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type SupportPriority = (typeof SUPPORT_PRIORITIES)[number];

export const CANDIDATE_STAGES = [
  'identified',
  'contacted',
  'interview',
  'offer',
  'hired',
  'rejected',
] as const;
export type CandidateStage = (typeof CANDIDATE_STAGES)[number];

export const KPI_METRIC_KEYS = [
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
] as const;
export type KpiMetricKey = (typeof KPI_METRIC_KEYS)[number];

export const KPI_PERIODS = ['month', 'quarter', 'year', 'all'] as const;
export type KpiPeriod = (typeof KPI_PERIODS)[number];

export const OPERATIONAL_REPORT_TYPES = [
  'weekly_management',
  'department',
  'finance',
  'sales',
  'support',
] as const;
export type OperationalReportType = (typeof OPERATIONAL_REPORT_TYPES)[number];

export const APPROVAL_ENTITY_TYPES = ['budget', 'workflow', 'sop', 'support_response'] as const;
export type ApprovalEntityType = (typeof APPROVAL_ENTITY_TYPES)[number];

export interface BusinessOrganisationRecord {
  id: string;
  ownerId: string;
  name: string;
  legalName: string | null;
  industry: string | null;
  country: string | null;
  currency: string;
  timezone: string;
  stage: OrganisationStage;
  description: string;
  objectives: string[];
  status: OperationalStatus;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessDepartmentRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  name: string;
  kind: DepartmentKind;
  purpose: string;
  objectives: string[];
  status: 'active' | 'paused' | 'archived';
  defaultRoleId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessTeamRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  departmentId: string;
  name: string;
  purpose: string;
  status: OperationalStatus;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessRoleRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  departmentId: string | null;
  name: string;
  purpose: string;
  permissions: OperationPermission[];
  isOwnerRole: boolean;
  status: OperationalStatus;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessResponsibilityRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  departmentId: string;
  roleId: string | null;
  title: string;
  description: string;
  status: OperationalStatus;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessProjectRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  departmentId: string | null;
  name: string;
  objective: string;
  status: ProjectStatus;
  planId: string;
  dueAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessTaskAssignmentRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  projectId: string;
  planId: string;
  taskId: string;
  roleId: string | null;
  dueAt: string | null;
  status: 'assigned' | 'completed' | 'blocked' | 'cancelled';
  createdAt: string;
  updatedAt: string;
}

export interface ProjectTaskView {
  id: string;
  title: string;
  description: string;
  status: string;
  risk: string;
  approvalRequired: boolean;
  approvalStatus: string | null;
  dueAt: string | null;
  roleId: string | null;
  roleName: string | null;
  assignmentId: string | null;
}

export interface ProjectView extends BusinessProjectRecord {
  planStatus: string;
  planAvailable: boolean;
  progress: number;
  tasks: ProjectTaskView[];
}

export interface WorkflowStep {
  title: string;
  ownerRoleId: string | null;
  description: string;
  approvalRequired: boolean;
}

export interface BusinessWorkflowRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  departmentId: string;
  name: string;
  objective: string;
  status: WorkflowStatus;
  steps: WorkflowStep[];
  sopId: string | null;
  approvalRequired: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SopStep {
  title: string;
  instructions: string;
  roleId: string | null;
  approvalRequired: boolean;
}

export interface BusinessSopRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  departmentId: string | null;
  kind: 'policy' | 'procedure';
  title: string;
  purpose: string;
  status: SopStatus;
  version: number;
  steps: SopStep[];
  responsibilities: string[];
  approvalRequired: boolean;
  reviewDueAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SopVersionRecord {
  id: string;
  ownerId: string;
  sopId: string;
  version: number;
  snapshot: Record<string, unknown>;
  changeNote: string;
  createdAt: string;
}

export interface CrmContactRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  departmentId: string | null;
  kind: CrmContactKind;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  source: string | null;
  notes: string;
  status: OperationalStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CrmInteractionRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  contactId: string;
  kind: 'note' | 'call' | 'meeting' | 'email_draft' | 'follow_up';
  summary: string;
  occurredAt: string;
  dueAt: string | null;
  planId: string | null;
  taskId: string | null;
  status: 'logged' | 'planned' | 'completed' | 'cancelled';
  createdAt: string;
}

export interface SalesOpportunityRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  contactId: string | null;
  name: string;
  stage: SalesStage;
  valueMinor: number | null;
  currency: string;
  probability: number;
  expectedCloseAt: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface BudgetLine {
  category: string;
  plannedMinor: number;
}

export const BUDGET_SCOPES = ['organisation', 'department', 'project', 'campaign'] as const;
export type BudgetScope = (typeof BUDGET_SCOPES)[number];

export interface BusinessBudgetRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  departmentId: string | null;
  projectId: string | null;
  campaignId: string | null;
  scope: BudgetScope;
  name: string;
  periodStart: string;
  periodEnd: string;
  currency: string;
  lines: BudgetLine[];
  status: 'draft' | 'active' | 'closed';
  approvalRequired: boolean;
  thresholdPercent: number;
  version: number;
  approvedAt: string | null;
  approvedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export const FINANCIAL_ENTRY_TYPES = [
  'income',
  'operating_expense',
  'cost_of_goods',
  'capital_expenditure',
  'refund',
  'adjustment',
  'tax',
] as const;
export type FinancialEntryType = (typeof FINANCIAL_ENTRY_TYPES)[number];

export const FINANCIAL_PROVENANCE = ['manual', 'imported', 'calculated', 'verified'] as const;
export type FinancialProvenance = (typeof FINANCIAL_PROVENANCE)[number];

export interface FinancialEntryRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  departmentId: string | null;
  budgetId: string | null;
  kind: 'revenue' | 'expense';
  entryType: FinancialEntryType;
  provenance: FinancialProvenance;
  category: string;
  vendor: string | null;
  customerId: string | null;
  campaignId: string | null;
  costCentre: string | null;
  amountMinor: number;
  baseAmountMinor: number;
  currency: string;
  exchangeRate: number | null;
  exchangeRateSource: string | null;
  occurredOn: string;
  dueOn: string | null;
  settledOn: string | null;
  description: string;
  evidenceRef: string | null;
  sourceRef: string | null;
  source: 'manual' | 'connected';
  verification: 'unverified' | 'verified';
  reversesEntryId: string | null;
  idempotencyKey: string | null;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface BudgetSummary {
  budget: BusinessBudgetRecord;
  plannedMinor: number;
  actualRevenueMinor: number;
  actualExpenseMinor: number;
  varianceMinor: number;
  byCategory: Array<{
    category: string;
    plannedMinor: number;
    actualExpenseMinor: number;
    varianceMinor: number;
  }>;
  entryCount: number;
}

export interface SupportTicketRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  departmentId: string | null;
  contactId: string | null;
  subject: string;
  description: string;
  category: string;
  priority: SupportPriority;
  status: SupportStatus;
  assigneeRoleId: string | null;
  resolution: string | null;
  feedbackRating: number | null;
  feedbackNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SupportNoteRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  ticketId: string;
  kind: 'internal' | 'response_draft' | 'customer_feedback';
  body: string;
  author: string;
  createdAt: string;
}

export interface HiringPlanRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  departmentId: string | null;
  roleTitle: string;
  headcount: number;
  status: 'planned' | 'open' | 'on_hold' | 'closed';
  targetDate: string | null;
  responsibilities: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CandidateRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  hiringPlanId: string;
  name: string;
  email: string | null;
  stage: CandidateStage;
  notes: string;
  consentBasis: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OnboardingChecklistRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  departmentId: string | null;
  roleId: string | null;
  name: string;
  steps: string[];
  status: 'draft' | 'active' | 'completed' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface TrainingRecordRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  roleId: string | null;
  title: string;
  status: 'planned' | 'in_progress' | 'completed' | 'cancelled';
  completedAt: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface PerformanceReviewRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  roleId: string | null;
  period: string;
  template: Record<string, unknown>;
  status: 'draft' | 'scheduled' | 'completed';
  createdAt: string;
  updatedAt: string;
}

export interface KpiDefinitionRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  departmentId: string | null;
  name: string;
  metricKey: KpiMetricKey;
  source: string;
  calculation: string;
  period: KpiPeriod;
  unit: string;
  targetValue: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface KpiSnapshotRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  kpiId: string;
  periodStart: string;
  periodEnd: string;
  value: number | null;
  available: boolean;
  detail: string;
  createdAt: string;
}

export interface KpiResult {
  definition: KpiDefinitionRecord;
  periodStart: string;
  periodEnd: string;
  available: boolean;
  value: number | null;
  unit: string;
  detail: string;
}

export interface OperationalReportRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  reportType: OperationalReportType;
  periodStart: string;
  periodEnd: string;
  markdown: string;
  data: Record<string, unknown>;
  createdAt: string;
}

export interface ApprovalReferenceRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  entityType: ApprovalEntityType;
  entityId: string;
  action: string;
  planId: string;
  taskId: string;
  approvalId: string;
  createdAt: string;
}

export interface BusinessOperationsStatus {
  storage: { state: 'ready' | 'error'; detail: string };
  organisations: number;
  departments: number;
  projects: number;
  openSupportTickets: number;
  pendingApprovals: number;
  detail: string;
}

export interface BusinessOperationsOverview {
  organisation: BusinessOrganisationRecord | null;
  organisations: BusinessOrganisationRecord[];
  departments: BusinessDepartmentRecord[];
  teams: BusinessTeamRecord[];
  roles: BusinessRoleRecord[];
  responsibilities: BusinessResponsibilityRecord[];
  projects: ProjectView[];
  workflows: BusinessWorkflowRecord[];
  sops: BusinessSopRecord[];
  contacts: CrmContactRecord[];
  interactions: CrmInteractionRecord[];
  opportunities: SalesOpportunityRecord[];
  budgets: BusinessBudgetRecord[];
  budgetSummaries: BudgetSummary[];
  financialEntries: FinancialEntryRecord[];
  supportTickets: SupportTicketRecord[];
  supportNotes: SupportNoteRecord[];
  hiringPlans: HiringPlanRecord[];
  candidates: CandidateRecord[];
  onboarding: OnboardingChecklistRecord[];
  training: TrainingRecordRecord[];
  performanceReviews: PerformanceReviewRecord[];
  kpis: KpiDefinitionRecord[];
  kpiResults: KpiResult[];
  reports: OperationalReportRecord[];
  approvals: ApprovalReferenceRecord[];
  status: BusinessOperationsStatus;
}

export interface CreateOrganisationInput {
  name: string;
  legalName?: string | null;
  industry?: string | null;
  country?: string | null;
  currency?: string;
  timezone?: string;
  stage?: OrganisationStage;
  description?: string;
  objectives?: string[];
}

export interface UpdateOrganisationInput {
  name?: string;
  legalName?: string | null;
  industry?: string | null;
  country?: string | null;
  currency?: string;
  timezone?: string;
  stage?: OrganisationStage;
  description?: string;
  objectives?: string[];
  status?: OperationalStatus;
}

export interface CreateDepartmentInput {
  name: string;
  kind: DepartmentKind;
  purpose?: string;
  objectives?: string[];
}

export interface UpdateDepartmentInput {
  name?: string;
  purpose?: string;
  objectives?: string[];
  status?: 'active' | 'paused' | 'archived';
  defaultRoleId?: string | null;
}

export interface CreateRoleInput {
  departmentId?: string | null;
  name: string;
  purpose?: string;
  permissions: OperationPermission[];
}

export interface CreateTeamInput {
  departmentId: string;
  name: string;
  purpose?: string;
}

export interface CreateResponsibilityInput {
  departmentId: string;
  roleId?: string | null;
  title: string;
  description?: string;
}

export interface CreateProjectInput {
  departmentId?: string | null;
  name: string;
  objective: string;
  dueAt?: string | null;
  tasks: Array<{
    title: string;
    description?: string;
    dueAt?: string | null;
    roleId?: string | null;
    approvalRequired?: boolean;
  }>;
}

export interface UpdateProjectInput {
  name?: string;
  objective?: string;
  status?: ProjectStatus;
  dueAt?: string | null;
}

export interface UpdateProjectTaskInput {
  status?: 'pending' | 'ready' | 'running' | 'blocked' | 'completed' | 'cancelled';
  roleId?: string | null;
  dueAt?: string | null;
}

export interface CreateWorkflowInput {
  departmentId: string;
  name: string;
  objective?: string;
  steps: WorkflowStep[];
  sopId?: string | null;
  approvalRequired?: boolean;
}

export interface UpdateWorkflowInput {
  name?: string;
  objective?: string;
  status?: WorkflowStatus;
  steps?: WorkflowStep[];
  sopId?: string | null;
  approvalRequired?: boolean;
}

export interface CreateSopInput {
  departmentId?: string | null;
  kind: 'policy' | 'procedure';
  title: string;
  purpose?: string;
  steps: SopStep[];
  responsibilities?: string[];
  approvalRequired?: boolean;
  reviewDueAt?: string | null;
}

export interface UpdateSopInput {
  title?: string;
  purpose?: string;
  status?: SopStatus;
  steps?: SopStep[];
  responsibilities?: string[];
  approvalRequired?: boolean;
  reviewDueAt?: string | null;
  changeNote?: string;
}

export interface CreateContactInput {
  departmentId?: string | null;
  kind: CrmContactKind;
  name: string;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  source?: string | null;
  notes?: string;
}

export interface UpdateContactInput {
  kind?: CrmContactKind;
  name?: string;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  source?: string | null;
  notes?: string;
  status?: OperationalStatus;
}

export interface CreateInteractionInput {
  kind: 'note' | 'call' | 'meeting' | 'email_draft' | 'follow_up';
  summary: string;
  occurredAt?: string;
  dueAt?: string | null;
}

export interface CreateSalesOpportunityInput {
  contactId?: string | null;
  name: string;
  stage?: SalesStage;
  valueMinor?: number | null;
  currency?: string;
  probability?: number;
  expectedCloseAt?: string | null;
  notes?: string;
}

export interface UpdateSalesOpportunityInput {
  name?: string;
  stage?: SalesStage;
  valueMinor?: number | null;
  currency?: string;
  probability?: number;
  expectedCloseAt?: string | null;
  notes?: string;
}

export interface CreateBudgetInput {
  departmentId?: string | null;
  projectId?: string | null;
  campaignId?: string | null;
  scope?: BudgetScope;
  name: string;
  periodStart: string;
  periodEnd: string;
  currency?: string;
  lines: BudgetLine[];
  approvalRequired?: boolean;
  thresholdPercent?: number;
}

export interface CreateFinancialEntryInput {
  departmentId?: string | null;
  budgetId?: string | null;
  kind: 'revenue' | 'expense';
  entryType?: FinancialEntryType;
  provenance?: Exclude<FinancialProvenance, 'verified'>;
  category: string;
  vendor?: string | null;
  customerId?: string | null;
  campaignId?: string | null;
  costCentre?: string | null;
  amountMinor: number;
  currency?: string;
  exchangeRate?: number | null;
  exchangeRateSource?: string | null;
  occurredOn: string;
  dueOn?: string | null;
  settledOn?: string | null;
  description?: string;
  evidenceRef?: string | null;
  sourceRef?: string | null;
  reversesEntryId?: string | null;
  idempotencyKey?: string | null;
}

export interface CreateSupportTicketInput {
  departmentId?: string | null;
  contactId?: string | null;
  subject: string;
  description?: string;
  category?: string;
  priority?: SupportPriority;
  assigneeRoleId?: string | null;
}

export interface UpdateSupportTicketInput {
  status?: SupportStatus;
  priority?: SupportPriority;
  assigneeRoleId?: string | null;
  resolution?: string | null;
  feedbackRating?: number | null;
  feedbackNote?: string | null;
}

export interface CreateSupportNoteInput {
  kind: 'internal' | 'response_draft' | 'customer_feedback';
  body: string;
  author?: string;
}

export interface CreateHiringPlanInput {
  departmentId?: string | null;
  roleTitle: string;
  headcount?: number;
  status?: 'planned' | 'open' | 'on_hold' | 'closed';
  targetDate?: string | null;
  responsibilities?: string[];
}

export interface CreateCandidateInput {
  name: string;
  email?: string | null;
  stage?: CandidateStage;
  notes?: string;
  consentBasis?: string | null;
}

export interface UpdateCandidateInput {
  stage?: CandidateStage;
  notes?: string;
  consentBasis?: string | null;
}

export interface CreateOnboardingInput {
  departmentId?: string | null;
  roleId?: string | null;
  name: string;
  steps: string[];
}

export interface CreateTrainingInput {
  roleId?: string | null;
  title: string;
  status?: 'planned' | 'in_progress' | 'completed' | 'cancelled';
  notes?: string;
}

export interface CreatePerformanceReviewInput {
  roleId?: string | null;
  period: string;
  template?: Record<string, unknown>;
}

export interface CreateKpiInput {
  departmentId?: string | null;
  name: string;
  metricKey: KpiMetricKey;
  period: KpiPeriod;
  unit?: string;
  targetValue?: number | null;
}

export interface CreateOperationalReportInput {
  reportType: OperationalReportType;
  periodStart?: string;
  periodEnd?: string;
}

export interface BusinessOperationsRepository {
  describe(ownerId: string): Promise<BusinessOperationsStatus>;
  listOrganisations(ownerId: string): Promise<BusinessOrganisationRecord[]>;
  getOrganisation(ownerId: string, id: string): Promise<BusinessOrganisationRecord | null>;
  createOrganisation(
    ownerId: string,
    record: BusinessOrganisationRecord,
  ): Promise<BusinessOrganisationRecord>;
  updateOrganisation(
    ownerId: string,
    id: string,
    patch: Partial<BusinessOrganisationRecord>,
  ): Promise<BusinessOrganisationRecord | null>;

  listDepartments(ownerId: string, organisationId: string): Promise<BusinessDepartmentRecord[]>;
  getDepartment(ownerId: string, id: string): Promise<BusinessDepartmentRecord | null>;
  createDepartment(
    ownerId: string,
    record: BusinessDepartmentRecord,
  ): Promise<BusinessDepartmentRecord>;
  updateDepartment(
    ownerId: string,
    id: string,
    patch: Partial<BusinessDepartmentRecord>,
  ): Promise<BusinessDepartmentRecord | null>;

  listTeams(ownerId: string, organisationId: string): Promise<BusinessTeamRecord[]>;
  createTeam(ownerId: string, record: BusinessTeamRecord): Promise<BusinessTeamRecord>;
  listRoles(ownerId: string, organisationId: string): Promise<BusinessRoleRecord[]>;
  getRole(ownerId: string, id: string): Promise<BusinessRoleRecord | null>;
  createRole(ownerId: string, record: BusinessRoleRecord): Promise<BusinessRoleRecord>;
  listResponsibilities(
    ownerId: string,
    organisationId: string,
  ): Promise<BusinessResponsibilityRecord[]>;
  createResponsibility(
    ownerId: string,
    record: BusinessResponsibilityRecord,
  ): Promise<BusinessResponsibilityRecord>;

  listProjects(ownerId: string, organisationId: string): Promise<BusinessProjectRecord[]>;
  getProject(ownerId: string, id: string): Promise<BusinessProjectRecord | null>;
  createProject(ownerId: string, record: BusinessProjectRecord): Promise<BusinessProjectRecord>;
  updateProject(
    ownerId: string,
    id: string,
    patch: Partial<BusinessProjectRecord>,
  ): Promise<BusinessProjectRecord | null>;
  listTaskAssignments(ownerId: string, projectId: string): Promise<BusinessTaskAssignmentRecord[]>;
  upsertTaskAssignment(
    ownerId: string,
    record: BusinessTaskAssignmentRecord,
  ): Promise<BusinessTaskAssignmentRecord>;

  listWorkflows(ownerId: string, organisationId: string): Promise<BusinessWorkflowRecord[]>;
  getWorkflow(ownerId: string, id: string): Promise<BusinessWorkflowRecord | null>;
  createWorkflow(ownerId: string, record: BusinessWorkflowRecord): Promise<BusinessWorkflowRecord>;
  updateWorkflow(
    ownerId: string,
    id: string,
    patch: Partial<BusinessWorkflowRecord>,
  ): Promise<BusinessWorkflowRecord | null>;

  listSops(ownerId: string, organisationId: string): Promise<BusinessSopRecord[]>;
  getSop(ownerId: string, id: string): Promise<BusinessSopRecord | null>;
  createSop(ownerId: string, record: BusinessSopRecord): Promise<BusinessSopRecord>;
  updateSop(
    ownerId: string,
    id: string,
    patch: Partial<BusinessSopRecord>,
  ): Promise<BusinessSopRecord | null>;
  createSopVersion(ownerId: string, record: SopVersionRecord): Promise<SopVersionRecord>;
  listSopVersions(ownerId: string, sopId: string): Promise<SopVersionRecord[]>;

  listContacts(ownerId: string, organisationId: string): Promise<CrmContactRecord[]>;
  getContact(ownerId: string, id: string): Promise<CrmContactRecord | null>;
  createContact(ownerId: string, record: CrmContactRecord): Promise<CrmContactRecord>;
  updateContact(
    ownerId: string,
    id: string,
    patch: Partial<CrmContactRecord>,
  ): Promise<CrmContactRecord | null>;
  listInteractions(ownerId: string, organisationId: string): Promise<CrmInteractionRecord[]>;
  createInteraction(ownerId: string, record: CrmInteractionRecord): Promise<CrmInteractionRecord>;
  listOpportunities(ownerId: string, organisationId: string): Promise<SalesOpportunityRecord[]>;
  getOpportunity(ownerId: string, id: string): Promise<SalesOpportunityRecord | null>;
  createOpportunity(
    ownerId: string,
    record: SalesOpportunityRecord,
  ): Promise<SalesOpportunityRecord>;
  updateOpportunity(
    ownerId: string,
    id: string,
    patch: Partial<SalesOpportunityRecord>,
  ): Promise<SalesOpportunityRecord | null>;

  listBudgets(ownerId: string, organisationId: string): Promise<BusinessBudgetRecord[]>;
  getBudget(ownerId: string, id: string): Promise<BusinessBudgetRecord | null>;
  createBudget(ownerId: string, record: BusinessBudgetRecord): Promise<BusinessBudgetRecord>;
  updateBudget(
    ownerId: string,
    id: string,
    patch: Partial<BusinessBudgetRecord>,
  ): Promise<BusinessBudgetRecord | null>;
  listFinancialEntries(ownerId: string, organisationId: string): Promise<FinancialEntryRecord[]>;
  getFinancialEntry(ownerId: string, id: string): Promise<FinancialEntryRecord | null>;
  findFinancialEntryByIdempotency(
    ownerId: string,
    organisationId: string,
    idempotencyKey: string,
  ): Promise<FinancialEntryRecord | null>;
  createFinancialEntry(
    ownerId: string,
    record: FinancialEntryRecord,
  ): Promise<FinancialEntryRecord>;
  updateFinancialEntryVerification(
    ownerId: string,
    id: string,
    verification: FinancialEntryRecord['verification'],
    provenance: FinancialEntryRecord['provenance'],
    updatedBy: string,
  ): Promise<FinancialEntryRecord | null>;

  listInvoices(ownerId: string, organisationId: string): Promise<FinanceInvoiceRecord[]>;
  getInvoice(ownerId: string, id: string): Promise<FinanceInvoiceRecord | null>;
  findInvoiceByIdempotency(
    ownerId: string,
    organisationId: string,
    idempotencyKey: string,
  ): Promise<FinanceInvoiceRecord | null>;
  createInvoice(
    ownerId: string,
    invoice: FinanceInvoiceRecord,
    lines: FinanceInvoiceLineRecord[],
  ): Promise<FinanceInvoiceRecord>;
  updateInvoice(
    ownerId: string,
    id: string,
    patch: Partial<FinanceInvoiceRecord>,
  ): Promise<FinanceInvoiceRecord | null>;
  listInvoicePayments(ownerId: string, invoiceId: string): Promise<FinanceInvoicePaymentRecord[]>;
  findInvoicePaymentByIdempotency(
    ownerId: string,
    invoiceId: string,
    idempotencyKey: string,
  ): Promise<FinanceInvoicePaymentRecord | null>;
  recordInvoicePayment(
    ownerId: string,
    payment: FinanceInvoicePaymentRecord,
    invoicePatch: Partial<FinanceInvoiceRecord>,
  ): Promise<FinanceInvoiceRecord | null>;

  listCreditNotes(ownerId: string, organisationId: string): Promise<FinanceCreditNoteRecord[]>;
  getCreditNote(ownerId: string, id: string): Promise<FinanceCreditNoteRecord | null>;
  createCreditNote(
    ownerId: string,
    record: FinanceCreditNoteRecord,
  ): Promise<FinanceCreditNoteRecord>;
  applyCreditNote(
    ownerId: string,
    id: string,
    executionId: string,
    invoicePatch: Partial<FinanceInvoiceRecord>,
  ): Promise<FinanceCreditNoteRecord | null>;

  listRecurringCosts(
    ownerId: string,
    organisationId: string,
  ): Promise<FinanceRecurringCostRecord[]>;
  getRecurringCost(ownerId: string, id: string): Promise<FinanceRecurringCostRecord | null>;
  createRecurringCost(
    ownerId: string,
    record: FinanceRecurringCostRecord,
  ): Promise<FinanceRecurringCostRecord>;
  updateRecurringCost(
    ownerId: string,
    id: string,
    patch: Partial<FinanceRecurringCostRecord>,
  ): Promise<FinanceRecurringCostRecord | null>;
  matchRecurringCost(
    ownerId: string,
    id: string,
    entryId: string,
    matchedOn: string,
  ): Promise<FinanceRecurringCostRecord | null>;

  listBudgetRevisions(
    ownerId: string,
    organisationId: string,
  ): Promise<BusinessBudgetRevisionRecord[]>;
  getBudgetRevision(ownerId: string, id: string): Promise<BusinessBudgetRevisionRecord | null>;
  createBudgetRevision(
    ownerId: string,
    record: BusinessBudgetRevisionRecord,
  ): Promise<BusinessBudgetRevisionRecord>;
  applyBudgetRevision(
    ownerId: string,
    revisionId: string,
    executionId: string,
    budgetPatch: Partial<BusinessBudgetRecord>,
  ): Promise<BusinessBudgetRevisionRecord | null>;

  createFinanceForecast(
    ownerId: string,
    record: FinanceForecastRecord,
  ): Promise<FinanceForecastRecord>;
  listFinanceForecasts(ownerId: string, organisationId: string): Promise<FinanceForecastRecord[]>;
  createFinanceAudit(ownerId: string, record: FinanceAuditRecord): Promise<FinanceAuditRecord>;
  listFinanceAudit(ownerId: string, organisationId: string): Promise<FinanceAuditRecord[]>;

  listSupportTickets(ownerId: string, organisationId: string): Promise<SupportTicketRecord[]>;
  getSupportTicket(ownerId: string, id: string): Promise<SupportTicketRecord | null>;
  createSupportTicket(ownerId: string, record: SupportTicketRecord): Promise<SupportTicketRecord>;
  updateSupportTicket(
    ownerId: string,
    id: string,
    patch: Partial<SupportTicketRecord>,
  ): Promise<SupportTicketRecord | null>;
  listSupportNotes(ownerId: string, organisationId: string): Promise<SupportNoteRecord[]>;
  createSupportNote(ownerId: string, record: SupportNoteRecord): Promise<SupportNoteRecord>;

  listHiringPlans(ownerId: string, organisationId: string): Promise<HiringPlanRecord[]>;
  getHiringPlan(ownerId: string, id: string): Promise<HiringPlanRecord | null>;
  createHiringPlan(ownerId: string, record: HiringPlanRecord): Promise<HiringPlanRecord>;
  listCandidates(ownerId: string, organisationId: string): Promise<CandidateRecord[]>;
  getCandidate(ownerId: string, id: string): Promise<CandidateRecord | null>;
  createCandidate(ownerId: string, record: CandidateRecord): Promise<CandidateRecord>;
  updateCandidate(
    ownerId: string,
    id: string,
    patch: Partial<CandidateRecord>,
  ): Promise<CandidateRecord | null>;
  listOnboarding(ownerId: string, organisationId: string): Promise<OnboardingChecklistRecord[]>;
  createOnboarding(
    ownerId: string,
    record: OnboardingChecklistRecord,
  ): Promise<OnboardingChecklistRecord>;
  listTraining(ownerId: string, organisationId: string): Promise<TrainingRecordRecord[]>;
  createTraining(ownerId: string, record: TrainingRecordRecord): Promise<TrainingRecordRecord>;
  listPerformanceReviews(
    ownerId: string,
    organisationId: string,
  ): Promise<PerformanceReviewRecord[]>;
  createPerformanceReview(
    ownerId: string,
    record: PerformanceReviewRecord,
  ): Promise<PerformanceReviewRecord>;

  listKpis(ownerId: string, organisationId: string): Promise<KpiDefinitionRecord[]>;
  getKpi(ownerId: string, id: string): Promise<KpiDefinitionRecord | null>;
  createKpi(ownerId: string, record: KpiDefinitionRecord): Promise<KpiDefinitionRecord>;
  createKpiSnapshot(ownerId: string, record: KpiSnapshotRecord): Promise<KpiSnapshotRecord>;
  listReports(ownerId: string, organisationId: string): Promise<OperationalReportRecord[]>;
  createReport(ownerId: string, record: OperationalReportRecord): Promise<OperationalReportRecord>;

  listApprovals(ownerId: string, organisationId: string): Promise<ApprovalReferenceRecord[]>;
  createApprovalReference(
    ownerId: string,
    record: ApprovalReferenceRecord,
  ): Promise<ApprovalReferenceRecord>;
  getApprovalReference(
    ownerId: string,
    planId: string,
    approvalId: string,
  ): Promise<ApprovalReferenceRecord | null>;
}

export const INVOICE_DOCUMENT_TYPES = ['invoice', 'quote'] as const;
export type InvoiceDocumentType = (typeof INVOICE_DOCUMENT_TYPES)[number];

export const INVOICE_STATUSES = [
  'draft',
  'approved_for_dispatch',
  'sent',
  'partially_paid',
  'paid',
  'overdue',
  'void',
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const CREDIT_NOTE_STATUSES = ['draft', 'applied', 'void'] as const;
export type CreditNoteStatus = (typeof CREDIT_NOTE_STATUSES)[number];

export const RECURRING_FREQUENCIES = ['weekly', 'monthly', 'quarterly', 'annual'] as const;
export type RecurringFrequency = (typeof RECURRING_FREQUENCIES)[number];

export const RECURRING_COST_STATUSES = ['active', 'paused', 'cancelled'] as const;
export type RecurringCostStatus = (typeof RECURRING_COST_STATUSES)[number];

export const BUDGET_REVISION_STATUSES = ['proposed', 'approved', 'rejected'] as const;
export type BudgetRevisionStatus = (typeof BUDGET_REVISION_STATUSES)[number];

export const FINANCE_REPORT_KINDS = [
  'profit_and_loss',
  'revenue_expense',
  'budget_vs_actual',
  'receivables_ageing',
  'cash_flow',
  'recurring_costs',
  'department',
  'project',
] as const;
export type FinanceReportKind = (typeof FINANCE_REPORT_KINDS)[number];

export const FINANCE_FORECAST_CONFIDENCE = ['low', 'medium', 'high'] as const;
export type FinanceForecastConfidence = (typeof FINANCE_FORECAST_CONFIDENCE)[number];

export interface FinanceInvoiceLineRecord {
  id: string;
  invoiceId: string;
  description: string;
  quantity: number;
  unitAmountMinor: number;
  taxRateBps: number;
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
  sortOrder: number;
}

export interface FinanceInvoicePaymentRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  invoiceId: string;
  amountMinor: number;
  currency: string;
  paidOn: string;
  method: string;
  reference: string | null;
  verification: 'unverified' | 'verified';
  idempotencyKey: string;
  recordedBy: string;
  createdAt: string;
}

export interface FinanceInvoiceRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  customerId: string | null;
  campaignId: string | null;
  documentType: InvoiceDocumentType;
  number: string;
  status: InvoiceStatus;
  issueOn: string;
  dueOn: string;
  currency: string;
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
  paidMinor: number;
  creditedMinor: number;
  balanceMinor: number;
  notes: string;
  paymentTerms: string;
  recipient: string | null;
  version: number;
  payloadHash: string;
  approvedExecutionId: string | null;
  approvedAt: string | null;
  sentAt: string | null;
  voidedAt: string | null;
  idempotencyKey: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  lines: FinanceInvoiceLineRecord[];
}

export interface FinanceCreditNoteRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  invoiceId: string;
  number: string;
  amountMinor: number;
  currency: string;
  reason: string;
  status: CreditNoteStatus;
  version: number;
  payloadHash: string;
  approvedExecutionId: string | null;
  appliedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceRecurringCostRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  departmentId: string | null;
  budgetId: string | null;
  vendor: string;
  category: string;
  costCentre: string | null;
  description: string;
  expectedAmountMinor: number;
  currency: string;
  frequency: RecurringFrequency;
  nextDueOn: string;
  status: RecurringCostStatus;
  scheduleId: string | null;
  lastMatchedEntryId: string | null;
  lastMatchedOn: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceRecurringCostSummary {
  recurringCost: FinanceRecurringCostRecord;
  expectedAmountMinor: number;
  actualAmountMinor: number | null;
  varianceMinor: number | null;
  matchedEntryId: string | null;
  matchedOn: string | null;
  dueState: 'upcoming' | 'due' | 'overdue' | 'paused' | 'cancelled';
  detail: string;
}

export interface BusinessBudgetRevisionRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  budgetId: string;
  version: number;
  reason: string;
  previousLines: BudgetLine[];
  proposedLines: BudgetLine[];
  proposedThresholdPercent: number;
  status: BudgetRevisionStatus;
  payloadHash: string;
  approvedExecutionId: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BudgetThresholdState {
  state: 'ok' | 'warning' | 'overspent';
  percentUsed: number | null;
  thresholdPercent: number;
  detail: string;
}

export interface FinanceCashFlowReport {
  organisationId: string;
  periodStart: string;
  periodEnd: string;
  currency: string;
  openingBalanceMinor: number | null;
  openingBalanceEvidence: string | null;
  recordedInflowsMinor: number;
  recordedOutflowsMinor: number;
  netRecordedMovementMinor: number;
  closingBalanceMinor: number | null;
  outstandingReceivablesMinor: number;
  upcomingExpectedExpensesMinor: number;
  knownObligationsMinor: number;
  projectedClosingBalanceMinor: number | null;
  previous: {
    periodStart: string;
    periodEnd: string;
    recordedInflowsMinor: number;
    recordedOutflowsMinor: number;
    netRecordedMovementMinor: number;
  };
  provenance: {
    entryCount: number;
    invoiceCount: number;
    recurringCostCount: number;
    earliestEntryOn: string | null;
    latestEntryOn: string | null;
  };
  limitations: string[];
  generatedAt: string;
}

export interface FinanceRevenueIntelligence {
  organisationId: string;
  periodStart: string;
  periodEnd: string;
  currency: string;
  recordedRevenueMinor: number;
  recordedExpenseMinor: number;
  grossMarginMinor: number | null;
  grossMarginPercent: number | null;
  operatingExpenseMinor: number;
  netRecordedMinor: number;
  outstandingReceivablesMinor: number;
  byCustomer: Array<{ customerId: string | null; name: string; revenueMinor: number }>;
  byCategory: Array<{ category: string; revenueMinor: number; expenseMinor: number }>;
  byCampaign: Array<{ campaignId: string | null; revenueMinor: number; attribution: string }>;
  campaignAttributedRevenueMinor: number | null;
  customerAcquisitionCostMinor: number | null;
  recurringCostTrend: Array<{ month: string; expectedMinor: number; matchedMinor: number }>;
  provenance: {
    entryCount: number;
    customerCount: number;
    campaignEntryCount: number;
    marketingEntryCount: number;
    newCustomerCount: number | null;
  };
  limitations: string[];
  generatedAt: string;
}

export interface FinanceForecastScenario {
  name: 'conservative' | 'base' | 'optimistic';
  revenueMinor: number;
  expenseMinor: number;
  netMinor: number;
}

export interface FinanceForecastRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  horizonMonths: number;
  currency: string;
  method: string;
  confidence: FinanceForecastConfidence;
  assumptions: string[];
  warnings: string[];
  historical: Array<{ month: string; revenueMinor: number; expenseMinor: number }>;
  scenarios: FinanceForecastScenario[];
  inputEntryCount: number;
  dataStart: string;
  dataEnd: string;
  generatedAt: string;
}

export interface FinanceReportRecord extends OperationalReportRecord {
  kind: FinanceReportKind;
  rows: Array<Record<string, string | number | null>>;
  limitations: string[];
  csvHash: string;
}

export interface FinanceAuditRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  entityType: string;
  entityId: string;
  action: string;
  detail: Record<string, unknown>;
  createdBy: string;
  createdAt: string;
}

export interface FinanceOverview {
  organisationId: string;
  currency: string;
  generatedAt: string;
  entries: FinancialEntryRecord[];
  invoices: FinanceInvoiceRecord[];
  creditNotes: FinanceCreditNoteRecord[];
  recurringCosts: FinanceRecurringCostSummary[];
  budgets: Array<BudgetSummary & { threshold: BudgetThresholdState }>;
  budgetRevisions: BusinessBudgetRevisionRecord[];
  cashFlow: FinanceCashFlowReport;
  revenue: FinanceRevenueIntelligence;
  forecasts: FinanceForecastRecord[];
  reports: FinanceReportRecord[];
  audit: FinanceAuditRecord[];
  limitations: string[];
}

export interface CreateInvoiceLineInput {
  description: string;
  quantity: number;
  unitAmountMinor: number;
  taxRateBps?: number;
}

export interface CreateInvoiceInput {
  customerId?: string | null;
  campaignId?: string | null;
  documentType?: InvoiceDocumentType;
  issueOn: string;
  dueOn: string;
  currency?: string;
  notes?: string;
  paymentTerms?: string;
  recipient?: string | null;
  lines: CreateInvoiceLineInput[];
  idempotencyKey?: string | null;
}

export interface RecordInvoicePaymentInput {
  amountMinor: number;
  paidOn: string;
  method?: string;
  reference?: string | null;
  idempotencyKey: string;
}

export interface CreateCreditNoteInput {
  amountMinor: number;
  reason: string;
}

export interface CreateRecurringCostInput {
  departmentId?: string | null;
  budgetId?: string | null;
  vendor: string;
  category: string;
  costCentre?: string | null;
  description?: string;
  expectedAmountMinor: number;
  currency?: string;
  frequency: RecurringFrequency;
  nextDueOn: string;
}

export interface ReviseBudgetInput {
  reason: string;
  lines: BudgetLine[];
  thresholdPercent?: number;
}

export interface FinancePeriodQuery {
  periodStart: string;
  periodEnd: string;
  openingBalanceMinor?: number | null;
  openingBalanceEvidence?: string | null;
}
